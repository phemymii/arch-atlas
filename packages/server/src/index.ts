import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import chokidar, { type FSWatcher } from 'chokidar';
import open from 'open';
import {
  scanProject,
  getFileDetail,
  getPackageDetail,
  getDependencyTree,
  getImpactTree,
  loadIgnoreMatcher,
  type ArchitectureGraph,
  type FileAnalysis,
  type ScanProgress,
} from '@arch-atlas/core';
import { openInEditor } from './open-editor.js';

export interface ServerOptions {
  projectRoot: string;
  port?: number;
  pull?: string;
  openBrowser?: boolean;
  watch?: boolean;
  webDistPath?: string;
  onScanProgress?: (progress: ScanProgress) => void;
}

export interface ServerInstance {
  url: string;
  port: number;
  graph: ArchitectureGraph | null;
  close: () => Promise<void>;
  rescan: () => Promise<ArchitectureGraph>;
  /** Resolves when the initial background scan completes */
  whenReady: () => Promise<ArchitectureGraph>;
}

const DEFAULT_PORT = 4578;

export async function startServer(options: ServerOptions): Promise<ServerInstance> {
  const {
    projectRoot,
    port = DEFAULT_PORT,
    pull,
    openBrowser = true,
    watch = true,
    webDistPath,
    onScanProgress,
  } = options;

  const app = Fastify({ logger: false });
  let graph: ArchitectureGraph | null = null;
  let scanPromise: Promise<ArchitectureGraph> | null = null;
  const fileCache = new Map<string, FileAnalysis>();
  const wsClients = new Set<{ send: (data: string) => void }>();
  const ignore = loadIgnoreMatcher(projectRoot);

  await app.register(cors, { origin: true });
  await app.register(websocket);

  const webPath = webDistPath ?? path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    'web',
  );

  if (webDistPath || pathExists(webPath)) {
    await app.register(fastifyStatic, {
      root: webPath,
      prefix: '/',
      wildcard: false,
    });
  }

  async function doScan(incremental = false, changedFiles?: string[]): Promise<ArchitectureGraph> {
    broadcast({ type: 'scanning' });
    const result = await scanProject(
      {
        root: projectRoot,
        pull,
        incremental,
        changedFiles,
        cache: fileCache,
      },
      onScanProgress,
    );
    graph = result;
    broadcast({ type: 'graph-update', data: result });
    return result;
  }

  function ensureScan(): Promise<ArchitectureGraph> {
    if (graph) return Promise.resolve(graph);
    if (!scanPromise) {
      scanPromise = doScan().catch((err) => {
        scanPromise = null;
        throw err;
      });
    }
    return scanPromise;
  }

  app.get('/api/health', async () => ({ status: 'ok', project: projectRoot }));

  app.get('/api/graph', async () => {
    await ensureScan();
    return graph;
  });

  app.get('/api/file/*', async (req) => {
    await ensureScan();
    const wildcard = (req.params as Record<string, string>)['*'] ?? '';
    const fileId = decodeURIComponent(wildcard);
    const detail = getFileDetail(graph!, `file:${fileId}`);
    if (!detail) {
      const altDetail = getFileDetail(graph!, fileId.startsWith('file:') ? fileId : `file:${fileId}`);
      return altDetail ?? { error: 'File not found' };
    }
    return detail;
  });

  app.get<{ Params: { name: string } }>('/api/package/:name', async (req) => {
    await ensureScan();
    return getPackageDetail(graph!, req.params.name) ?? { error: 'Package not found' };
  });

  app.get('/api/dependencies/*', async (req) => {
    await ensureScan();
    const wildcard = (req.params as Record<string, string>)['*'] ?? '';
    const fileId = decodeURIComponent(wildcard);
    const depth = parseInt((req.query as { depth?: string }).depth ?? '3', 10);
    const id = fileId.startsWith('file:') ? fileId : `file:${fileId}`;
    return getDependencyTree(graph!, id, depth);
  });

  app.get('/api/impact/*', async (req) => {
    await ensureScan();
    const wildcard = (req.params as Record<string, string>)['*'] ?? '';
    const fileId = decodeURIComponent(wildcard);
    const depth = parseInt((req.query as { depth?: string }).depth ?? '3', 10);
    const id = fileId.startsWith('file:') ? fileId : `file:${fileId}`;
    return getImpactTree(graph!, id, depth) ?? { error: 'File not found' };
  });

  app.get('/api/boundaries', async () => {
    await ensureScan();
    return graph!.packageBoundaries;
  });

  app.get('/api/search', async (req) => {
    await ensureScan();
    const q = ((req.query as { q?: string }).q ?? '').toLowerCase();
    if (!q) return graph!.searchIndex.slice(0, 50);
    return graph!.searchIndex
      .filter((entry) =>
        entry.keywords.some((k) => k.toLowerCase().includes(q)) ||
        entry.label.toLowerCase().includes(q),
      )
      .slice(0, 50);
  });

  app.get('/api/dead-code', async () => {
    await ensureScan();
    return graph!.deadCode;
  });

  app.get('/api/circular', async () => {
    await ensureScan();
    return graph!.circularDependencies;
  });

  app.post('/api/rescan', async () => {
    const result = await doScan();
    broadcast({ type: 'graph-update', data: result });
    return { ok: true, stats: result.stats };
  });

  app.post<{ Body: { path?: string } }>('/api/open', async (req) => {
    const filePath = req.body?.path;
    if (!filePath || typeof filePath !== 'string') {
      return { ok: false, error: 'Missing path' };
    }

    await ensureScan();
    const appRoot = graph!.config.root;
    // Prefer the absolute path already stored on the graph (avoids broken
    // relative joins for pull/subdirectory scans).
    const fromGraph = graph!.files.find(
      (f) =>
        f.relativePath === filePath ||
        f.path === filePath ||
        f.id === filePath ||
        f.id === `file:${filePath}`,
    );
    const absolute = fromGraph?.path
      ?? (path.isAbsolute(filePath) ? path.resolve(filePath) : path.resolve(appRoot, filePath));

    return openInEditor(absolute, appRoot);
  });

  app.get('/ws', { websocket: true }, (socket) => {
    wsClients.add(socket);
    if (graph) {
      socket.send(JSON.stringify({ type: 'graph-update', data: graph }));
    } else {
      socket.send(JSON.stringify({ type: 'scanning' }));
    }

    socket.on('close', () => wsClients.delete(socket));
  });

  function broadcast(message: unknown): void {
    const data = JSON.stringify(message);
    for (const client of wsClients) {
      try {
        client.send(data);
      } catch {
        wsClients.delete(client);
      }
    }
  }

  let watcher: FSWatcher | null = null;
  if (watch) {
    watcher = chokidar.watch(projectRoot, {
      ignored: (p: string) => {
        if (/(node_modules|\.git|dist|build|\.expo|android|ios)/.test(p)) return true;
        const relative = path.relative(projectRoot, p).replace(/\\/g, '/');
        if (!relative || relative.startsWith('..')) return false;
        try {
          if (fs.existsSync(p) && fs.statSync(p).isDirectory()) {
            return ignore.ignoresDirectory(relative);
          }
        } catch {
          // ignore
        }
        return ignore.ignores(relative);
      },
      persistent: true,
      ignoreInitial: true,
    });

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const pendingChanges = new Set<string>();

    const handleChange = (filePath: string) => {
      pendingChanges.add(filePath);
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(async () => {
        const changed = [...pendingChanges];
        pendingChanges.clear();
        broadcast({ type: 'scanning', changed });
        scanPromise = doScan(true, changed).finally(() => {
          scanPromise = null;
        });
        await scanPromise;
      }, 500);
    };

    watcher.on('change', handleChange);
    watcher.on('add', handleChange);
    watcher.on('unlink', handleChange);
  }

  app.setNotFoundHandler(async (req, reply) => {
    if (req.url.startsWith('/api/') || req.url.startsWith('/ws')) {
      return reply.status(404).send({ error: 'Not found' });
    }
    if (pathExists(path.join(webPath, 'index.html'))) {
      return reply.sendFile('index.html');
    }
    return reply.status(404).send({ error: 'Web UI not built. Run npm run build.' });
  });

  await app.listen({ port, host: '127.0.0.1' });
  const url = `http://localhost:${port}`;

  // Start scan in background — browser can open immediately
  const readyPromise = ensureScan();

  if (openBrowser) {
    void open(url);
  }

  return {
    url,
    port,
    graph,
    whenReady: () => readyPromise,
    close: async () => {
      if (watcher) await watcher.close();
      await app.close();
    },
    rescan: async () => {
      scanPromise = null;
      graph = null;
      return doScan();
    },
  };
}

function pathExists(p: string): boolean {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
}

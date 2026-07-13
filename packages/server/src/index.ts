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
} from '@arch-atlas/core';
import { openInEditor } from './open-editor.js';

export interface ServerOptions {
  projectRoot: string;
  port?: number;
  pull?: string;
  openBrowser?: boolean;
  watch?: boolean;
  webDistPath?: string;
}

export interface ServerInstance {
  url: string;
  port: number;
  graph: ArchitectureGraph;
  close: () => Promise<void>;
  rescan: () => Promise<ArchitectureGraph>;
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
  } = options;

  const app = Fastify({ logger: false });
  let graph: ArchitectureGraph | null = null;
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
    graph = await scanProject({
      root: projectRoot,
      pull,
      incremental,
      changedFiles,
      cache: fileCache,
    });
    return graph;
  }

  app.get('/api/health', async () => ({ status: 'ok', project: projectRoot }));

  app.get('/api/graph', async () => {
    if (!graph) await doScan();
    return graph;
  });

  app.get('/api/file/*', async (req) => {
    if (!graph) await doScan();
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
    if (!graph) await doScan();
    return getPackageDetail(graph!, req.params.name) ?? { error: 'Package not found' };
  });

  app.get('/api/dependencies/*', async (req) => {
    if (!graph) await doScan();
    const wildcard = (req.params as Record<string, string>)['*'] ?? '';
    const fileId = decodeURIComponent(wildcard);
    const depth = parseInt((req.query as { depth?: string }).depth ?? '3', 10);
    const id = fileId.startsWith('file:') ? fileId : `file:${fileId}`;
    return getDependencyTree(graph!, id, depth);
  });

  app.get('/api/impact/*', async (req) => {
    if (!graph) await doScan();
    const wildcard = (req.params as Record<string, string>)['*'] ?? '';
    const fileId = decodeURIComponent(wildcard);
    const depth = parseInt((req.query as { depth?: string }).depth ?? '3', 10);
    const id = fileId.startsWith('file:') ? fileId : `file:${fileId}`;
    return getImpactTree(graph!, id, depth) ?? { error: 'File not found' };
  });

  app.get('/api/boundaries', async () => {
    if (!graph) await doScan();
    return graph!.packageBoundaries;
  });

  app.get('/api/search', async (req) => {
    if (!graph) await doScan();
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
    if (!graph) await doScan();
    return graph!.deadCode;
  });

  app.get('/api/circular', async () => {
    if (!graph) await doScan();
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

    const absolute = path.isAbsolute(filePath)
      ? filePath
      : path.join(projectRoot, filePath);

    return openInEditor(absolute, projectRoot);
  });

  app.get('/ws', { websocket: true }, (socket) => {
    wsClients.add(socket);
    if (graph) {
      socket.send(JSON.stringify({ type: 'graph-update', data: graph }));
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
        const result = await doScan(true, changed);
        broadcast({ type: 'graph-update', data: result });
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

  const initialGraph = await doScan();

  await app.listen({ port, host: '127.0.0.1' });
  const url = `http://localhost:${port}`;

  if (openBrowser) {
    await open(url);
  }

  return {
    url,
    port,
    graph: initialGraph,
    close: async () => {
      if (watcher) await watcher.close();
      await app.close();
    },
    rescan: () => doScan(),
  };
}

function pathExists(p: string): boolean {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
}

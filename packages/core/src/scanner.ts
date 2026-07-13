import fs from 'node:fs';
import path from 'node:path';
import type {
  ArchitectureGraph,
  FileAnalysis,
  ScanOptions,
  ScanProgress,
} from './types.js';
import { discoverProject, collectSourceFiles, collectAssets, RN_EXTENSIONS } from './discovery.js';
import { FileParser } from './parser.js';
import { analyzeNavigation } from './analyzers/navigation.js';
import { buildGraph } from './graph.js';

export type ProgressCallback = (progress: ScanProgress) => void;

export async function scanProject(
  options: ScanOptions,
  onProgress?: ProgressCallback,
): Promise<ArchitectureGraph> {
  const start = Date.now();
  const { root, pull, incremental, changedFiles, cache } = options;

  onProgress?.({ phase: 'discover', current: 0, total: 1, message: 'Discovering project...' });
  const config = discoverProject(root);

  onProgress?.({
    phase: 'parse',
    current: 0,
    total: 1,
    message: pull ? `Collecting pulled files from "${pull}"...` : 'Collecting source files...',
  });

  const parser = new FileParser(config);
  const files: FileAnalysis[] = [];
  const fileCache = cache ?? new Map<string, FileAnalysis>();
  const sourceFiles = pull
    ? collectPullSourceFiles(config.root, pull)
    : (incremental && changedFiles?.length
      ? changedFiles
      : collectSourceFiles(config.root, config.workspaces));

  onProgress?.({ phase: 'parse', current: 0, total: sourceFiles.length, message: 'Parsing files...' });

  for (let i = 0; i < sourceFiles.length; i++) {
    const filePath = sourceFiles[i];

    if (incremental && fileCache.has(filePath)) {
      files.push(fileCache.get(filePath)!);
    } else {
      const analysis = parser.parseFile(filePath);
      if (analysis) {
        files.push(analysis);
        fileCache.set(filePath, analysis);
      }
    }

    if (i % 50 === 0 || i === sourceFiles.length - 1) {
      onProgress?.({
        phase: 'parse',
        current: i + 1,
        total: sourceFiles.length,
        message: `Parsing ${i + 1}/${sourceFiles.length} files...`,
      });
    }
  }

  if (pull) {
    const focusedFiles = collectFocusedDependencyFiles(parser, sourceFiles, fileCache);
    files.length = 0;
    files.push(...focusedFiles);
  }

  const assetPaths = pull ? collectAssetsFromFocusedFiles(files) : collectAssets(config.root);

  onProgress?.({ phase: 'analyze', current: 0, total: 1, message: 'Analyzing navigation...' });
  const routes = analyzeNavigation(config, files);

  onProgress?.({ phase: 'graph', current: 0, total: 1, message: 'Building architecture graph...' });
  const graph = buildGraph(config, files, routes, assetPaths);
  graph.stats.scanDurationMs = Date.now() - start;

  onProgress?.({ phase: 'complete', current: 1, total: 1, message: 'Scan complete' });
  return graph;
}

function collectPullSourceFiles(root: string, pull: string): string[] {
  const normalizedPull = normalizePath(pull.trim());
  if (!normalizedPull) {
    throw new Error('The --pull option requires a non-empty path.');
  }

  const absoluteTarget = path.resolve(root, normalizedPull);
  if (fs.existsSync(absoluteTarget)) {
    const stats = fs.statSync(absoluteTarget);
    if (stats.isFile()) {
      return [absoluteTarget];
    }
    if (stats.isDirectory()) {
      const files: string[] = [];
      walkDirectory(absoluteTarget, (filePath) => {
        if (RN_EXTENSIONS.includes(path.extname(filePath))) {
          files.push(filePath);
        }
      });
      if (files.length === 0) {
        throw new Error(`No source files found inside pull directory: ${pull}`);
      }
      return files;
    }
  }

  const allFiles = collectSourceFiles(root);
  const exactRelativeMatches = allFiles.filter((filePath) => {
    const rel = normalizePath(path.relative(root, filePath));
    return rel === normalizedPull;
  });
  if (exactRelativeMatches.length > 0) return exactRelativeMatches;

  const suffixMatches = allFiles.filter((filePath) => {
    const rel = normalizePath(path.relative(root, filePath));
    return rel.endsWith(`/${normalizedPull}`) || rel.endsWith(normalizedPull);
  });
  if (suffixMatches.length > 0) return suffixMatches;

  const containsMatches = allFiles.filter((filePath) => {
    const rel = normalizePath(path.relative(root, filePath));
    return rel.includes(normalizedPull);
  });
  if (containsMatches.length > 0) return containsMatches;

  throw new Error(`Unable to resolve --pull target: ${pull}`);
}

function collectFocusedDependencyFiles(
  parser: FileParser,
  startFiles: string[],
  fileCache: Map<string, FileAnalysis>,
): FileAnalysis[] {
  const queue = [...startFiles];
  const visited = new Set<string>();
  const focused: FileAnalysis[] = [];

  while (queue.length > 0) {
    const filePath = queue.shift();
    if (!filePath || visited.has(filePath)) continue;
    visited.add(filePath);

    const cached = fileCache.get(filePath);
    const analysis = cached ?? parser.parseFile(filePath);
    if (!analysis) continue;

    if (!cached) {
      fileCache.set(filePath, analysis);
    }
    focused.push(analysis);

    for (const imp of analysis.imports) {
      if (!imp.resolvedPath || visited.has(imp.resolvedPath)) continue;
      if (!RN_EXTENSIONS.includes(path.extname(imp.resolvedPath))) continue;
      queue.push(imp.resolvedPath);
    }
  }

  return focused;
}

function collectAssetsFromFocusedFiles(files: FileAnalysis[]): string[] {
  const assetPaths = new Set<string>();
  const assetExtensions = new Set([
    '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ttf', '.otf', '.woff', '.woff2', '.mp4', '.mp3', '.wav', '.json', '.lottie',
  ]);

  for (const file of files) {
    for (const imp of file.imports) {
      if (!imp.resolvedPath) continue;
      const ext = path.extname(imp.resolvedPath).toLowerCase();
      if (assetExtensions.has(ext)) {
        assetPaths.add(imp.resolvedPath);
      }
    }
  }

  return [...assetPaths];
}

function walkDirectory(dir: string, onFile: (filePath: string) => void): void {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkDirectory(fullPath, onFile);
    } else if (entry.isFile()) {
      onFile(fullPath);
    }
  }
}

function normalizePath(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\.\//, '').trim();
}

export function getFileDetail(graph: ArchitectureGraph, fileId: string) {
  const normalized = fileId.startsWith('file:') ? fileId : `file:${fileId}`;

  let file = graph.files.find((f) => f.id === normalized || f.id === fileId);
  if (!file) {
    const pathQuery = fileId.replace(/^file:/, '');
    file = graph.files.find(
      (f) =>
        f.relativePath === pathQuery ||
        f.path === pathQuery ||
        f.path.endsWith(`/${pathQuery}`),
    );
  }
  if (!file) return null;

  const resolvedId = file.id;

  const importedBy = graph.files
    .filter((f) => f.imports.some((imp) => imp.resolvedPath === file.path))
    .map((f) => ({ id: f.id, label: f.components[0] ?? f.relativePath, path: f.relativePath }));

  const imports = file.imports.map((imp) => ({
    source: imp.source,
    specifiers: imp.specifiers,
    resolvedPath: imp.resolvedPath,
    isPackage: imp.isPackage,
  }));

  const outgoing = graph.edges.filter((e) => e.source === resolvedId);
  const incoming = graph.edges.filter((e) => e.target === resolvedId);

  return {
    file,
    importedBy,
    imports,
    outgoing,
    incoming,
    hooks: file.hooks,
    contexts: file.contexts,
    packages: file.imports.filter((i) => i.isPackage).map((i) => i.source),
  };
}

export function getPackageDetail(graph: ArchitectureGraph, packageName: string) {
  const pkg = graph.packages.find((p) => p.name === packageName);
  if (!pkg) return null;

  const consumers = graph.files
    .filter((f) => f.imports.some((i) => i.source.startsWith(packageName)))
    .map((f) => ({
      id: f.id,
      label: f.components[0] ?? f.relativePath,
      path: f.relativePath,
      symbols: f.imports
        .filter((i) => i.source.startsWith(packageName))
        .flatMap((i) => i.specifiers),
    }));

  return { ...pkg, consumers };
}

export function getDependencyTree(graph: ArchitectureGraph, fileId: string, depth = 3) {
  const visited = new Set<string>();

  function buildTree(id: string, currentDepth: number): { id: string; label: string; path?: string; children: unknown[] } | null {
    if (currentDepth > depth || visited.has(id)) return null;
    visited.add(id);

    const node = graph.nodes.find((n) => n.id === id);
    if (!node) return null;

    const children = graph.edges
      .filter((e) => e.source === id && (e.kind === 'import' || e.kind === 'dynamic'))
      .map((e) => buildTree(e.target, currentDepth + 1))
      .filter(Boolean);

    return { id, label: node.label, path: node.path, children };
  }

  return buildTree(fileId, 0);
}

/** Reverse dependency tree — who would break if this file changes/is deleted. */
export function getImpactTree(graph: ArchitectureGraph, fileId: string, depth = 3) {
  const normalized = fileId.startsWith('file:') ? fileId : `file:${fileId}`;
  const start =
    graph.nodes.find((n) => n.id === normalized || n.id === fileId)?.id ??
    graph.files.find(
      (f) =>
        f.id === normalized ||
        f.relativePath === fileId.replace(/^file:/, '') ||
        f.path.endsWith(fileId.replace(/^file:/, '')),
    )?.id;

  if (!start) return null;

  const visited = new Set<string>();

  function buildTree(
    id: string,
    currentDepth: number,
  ): { id: string; label: string; path?: string; children: unknown[] } | null {
    if (currentDepth > depth || visited.has(id)) return null;
    visited.add(id);

    const node = graph.nodes.find((n) => n.id === id);
    if (!node) return null;

    const children = graph.edges
      .filter((e) => e.target === id && (e.kind === 'import' || e.kind === 'dynamic'))
      .map((e) => buildTree(e.source, currentDepth + 1))
      .filter(Boolean);

    return { id, label: node.label, path: node.path, children };
  }

  const tree = buildTree(start, 0);
  return {
    rootId: start,
    depth,
    totalDependents: Math.max(0, visited.size - 1),
    tree,
  };
}


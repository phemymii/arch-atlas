import type {
  ArchitectureGraph,
  FileAnalysis,
  ScanOptions,
  ScanProgress,
} from './types.js';
import { discoverProject, collectSourceFiles, collectAssets } from './discovery.js';
import { FileParser } from './parser.js';
import { analyzeNavigation } from './analyzers/navigation.js';
import { buildGraph } from './graph.js';

export type ProgressCallback = (progress: ScanProgress) => void;

export async function scanProject(
  options: ScanOptions,
  onProgress?: ProgressCallback,
): Promise<ArchitectureGraph> {
  const start = Date.now();
  const { root, incremental, changedFiles, cache } = options;

  onProgress?.({ phase: 'discover', current: 0, total: 1, message: 'Discovering project...' });
  const config = discoverProject(root);

  onProgress?.({ phase: 'parse', current: 0, total: 1, message: 'Collecting source files...' });
  const sourceFiles = incremental && changedFiles?.length
    ? changedFiles
    : collectSourceFiles(config.root, config.workspaces);

  const assetPaths = collectAssets(config.root);
  const parser = new FileParser(config);
  const files: FileAnalysis[] = [];
  const fileCache = cache ?? new Map<string, FileAnalysis>();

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

  onProgress?.({ phase: 'analyze', current: 0, total: 1, message: 'Analyzing navigation...' });
  const routes = analyzeNavigation(config, files);

  onProgress?.({ phase: 'graph', current: 0, total: 1, message: 'Building architecture graph...' });
  const graph = buildGraph(config, files, routes, assetPaths);
  graph.stats.scanDurationMs = Date.now() - start;

  onProgress?.({ phase: 'complete', current: 1, total: 1, message: 'Scan complete' });
  return graph;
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

  function buildTree(id: string, currentDepth: number): { id: string; label: string; children: unknown[] } | null {
    if (currentDepth > depth || visited.has(id)) return null;
    visited.add(id);

    const node = graph.nodes.find((n) => n.id === id);
    if (!node) return null;

    const children = graph.edges
      .filter((e) => e.source === id && e.kind === 'import')
      .map((e) => buildTree(e.target, currentDepth + 1))
      .filter(Boolean);

    return { id, label: node.label, children };
  }

  return buildTree(fileId, 0);
}

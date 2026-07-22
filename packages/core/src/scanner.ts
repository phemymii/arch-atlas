import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import type {
  ArchitectureGraph,
  FileAnalysis,
  ProjectConfig,
  ScanOptions,
  ScanProgress,
} from './types.js';
import { discoverProject, collectSourceFiles, findProjectRoot, RN_EXTENSIONS } from './discovery.js';
import { FileParser } from './parser.js';
import { findReferencedTargets } from './import-sources.js';
import { loadIgnoreMatcher, createIgnoreMatcher, type IgnoreMatcher } from './ignore.js';
import { analyzeNavigation } from './analyzers/navigation.js';
import { buildGraph } from './graph.js';

export type ProgressCallback = (progress: ScanProgress) => void;

const WORKER_SCRIPT = fileURLToPath(new URL('./parse-worker.js', import.meta.url));
const WORKER_THRESHOLD = 48;

export async function scanProject(
  options: ScanOptions,
  onProgress?: ProgressCallback,
): Promise<ArchitectureGraph> {
  const start = Date.now();
  const { pull, incremental, changedFiles, cache } = options;
  // Absolute --pull paths often run from an unrelated cwd; discover from the pull target.
  const root = resolveEffectiveProjectRoot(options.root, pull);

  onProgress?.({ phase: 'discover', current: 0, total: 1, message: 'Discovering project...' });
  const config = discoverProject(root);

  onProgress?.({
    phase: 'parse',
    current: 0,
    total: 1,
    message: pull ? `Collecting pulled files from "${pull}"...` : 'Collecting source files...',
  });

  const fileCache = cache ?? new Map<string, FileAnalysis>();
  let sourceFiles: string[];

  // Collect from the path the user pointed at (may be a subdirectory of config.root)
  const collectRoot = config.scanRoot;
  const isPartialScan = path.resolve(collectRoot) !== path.resolve(config.root);

  if (pull) {
    sourceFiles = collectPullSourceFiles(config.root, pull, config.ignorePatterns);
  } else if (incremental && changedFiles?.length) {
    sourceFiles = changedFiles;
  } else if (isPartialScan) {
    // --project ./components → only that tree; still resolve aliases from app root
    sourceFiles = collectSourceFiles(collectRoot, []);
  } else {
    sourceFiles = collectSourceFiles(config.root, config.workspaces);
  }

  onProgress?.({ phase: 'parse', current: 0, total: sourceFiles.length, message: 'Parsing files...' });

  let files: FileAnalysis[];

  if (incremental && changedFiles?.length && !pull) {
    await parseFileList(config, sourceFiles, fileCache, onProgress, { forceReparse: true });
    files = [...fileCache.values()];
  } else {
    files = await parseFileList(config, sourceFiles, fileCache, onProgress, {
      forceReparse: false,
      useWorkers: !incremental,
    });
  }

  const pullSeeds = pull ? [...sourceFiles] : [];

  if (pull) {
    const parser = new FileParser(config);
    files = collectFocusedDependencyFiles(parser, sourceFiles, fileCache, {
      root: config.root,
      ignorePatterns: config.ignorePatterns,
    });
  }

  // Assets from imports only — skip secrets and a full-repo asset walk
  const ignore = resolveIgnore(config.root, config.ignorePatterns);
  const assetPaths = collectAssetsFromImports(files, config.root, ignore);

  onProgress?.({ phase: 'analyze', current: 0, total: 1, message: 'Analyzing navigation...' });
  const routes = analyzeNavigation(config, files);

  // Partial folder / pull scans often omit real app entries. Treat pull seeds and
  // files imported from outside the scan as reachability roots so dead-code
  // matches a full-project scan for the same files.
  const extraEntryPoints = resolveExtraDeadCodeEntries(
    config,
    files,
    { isPartialScan, pullSeeds },
    onProgress,
  );

  onProgress?.({ phase: 'graph', current: 0, total: 1, message: 'Building architecture graph...' });
  const graph = buildGraph(config, files, routes, assetPaths, { extraEntryPoints });
  graph.stats.scanDurationMs = Date.now() - start;

  onProgress?.({ phase: 'complete', current: 1, total: 1, message: 'Scan complete' });
  return graph;
}

async function parseFileList(
  config: ProjectConfig,
  filePaths: string[],
  fileCache: Map<string, FileAnalysis>,
  onProgress?: ProgressCallback,
  options: { forceReparse?: boolean; useWorkers?: boolean } = {},
): Promise<FileAnalysis[]> {
  const { forceReparse = false, useWorkers = true } = options;
  const toParse = forceReparse
    ? filePaths
    : filePaths.filter((fp) => !fileCache.has(fp));

  if (toParse.length === 0) {
    return filePaths
      .map((fp) => fileCache.get(fp))
      .filter((f): f is FileAnalysis => !!f);
  }

  const workerCount = Math.min(8, Math.max(2, os.cpus().length || 4));
  let parsed: FileAnalysis[];

  if (useWorkers && toParse.length >= WORKER_THRESHOLD && workerCount > 1) {
    parsed = await parseWithWorkers(config, toParse, onProgress);
  } else {
    parsed = parseSequentially(config, toParse, onProgress);
  }

  for (const analysis of parsed) {
    fileCache.set(analysis.path, analysis);
  }

  return filePaths
    .map((fp) => fileCache.get(fp))
    .filter((f): f is FileAnalysis => !!f);
}

function parseSequentially(
  config: ProjectConfig,
  filePaths: string[],
  onProgress?: ProgressCallback,
): FileAnalysis[] {
  const parser = new FileParser(config);
  const files: FileAnalysis[] = [];

  for (let i = 0; i < filePaths.length; i++) {
    const analysis = parser.parseFile(filePaths[i]);
    if (analysis) files.push(analysis);

    if (i % 50 === 0 || i === filePaths.length - 1) {
      onProgress?.({
        phase: 'parse',
        current: i + 1,
        total: filePaths.length,
        message: `Parsing ${i + 1}/${filePaths.length} files...`,
      });
    }
  }

  return files;
}

async function parseWithWorkers(
  config: ProjectConfig,
  filePaths: string[],
  onProgress?: ProgressCallback,
): Promise<FileAnalysis[]> {
  const workerCount = Math.min(8, Math.max(2, os.cpus().length || 4));
  const chunkSize = Math.ceil(filePaths.length / workerCount);
  const chunks: string[][] = [];

  for (let i = 0; i < filePaths.length; i += chunkSize) {
    chunks.push(filePaths.slice(i, i + chunkSize));
  }

  onProgress?.({
    phase: 'parse',
    current: 0,
    total: filePaths.length,
    message: `Parsing ${filePaths.length} files (${chunks.length} workers)...`,
  });

  const results = await Promise.all(
    chunks.map(
      (chunk) =>
        new Promise<FileAnalysis[]>((resolve, reject) => {
          let settled = false;
          const worker = new Worker(WORKER_SCRIPT, {
            workerData: { config, filePaths: chunk },
          });
          worker.once('message', (msg) => {
            settled = true;
            resolve(msg);
          });
          worker.once('error', (err) => {
            if (!settled) reject(err);
          });
          worker.once('exit', (code) => {
            if (!settled && code !== 0) {
              reject(new Error(`Parse worker exited with code ${code}`));
            }
          });
        }),
    ),
  );

  onProgress?.({
    phase: 'parse',
    current: filePaths.length,
    total: filePaths.length,
    message: `Parsed ${filePaths.length} files`,
  });

  return results.flat();
}

/**
 * When `--pull` points at a file/folder outside the given `--project` (often cwd),
 * retarget discovery to that file's app root so relative paths stay in-project.
 */
function resolveEffectiveProjectRoot(rootOption: string, pull?: string): string {
  const root = path.resolve(rootOption);
  if (!pull?.trim()) return root;

  const pullInput = pull.trim();
  const absolutePull = path.isAbsolute(pullInput)
    ? path.resolve(pullInput)
    : path.resolve(root, pullInput);

  if (!fs.existsSync(absolutePull)) return root;

  let resolvedPull: string;
  let resolvedRoot: string;
  try {
    resolvedPull = fs.realpathSync(absolutePull);
    resolvedRoot = fs.realpathSync(root);
  } catch {
    resolvedPull = absolutePull;
    resolvedRoot = root;
  }

  const rootPrefix = resolvedRoot.endsWith(path.sep) ? resolvedRoot : resolvedRoot + path.sep;
  if (resolvedPull === resolvedRoot || resolvedPull.startsWith(rootPrefix)) {
    return root;
  }

  const pullDir = fs.statSync(absolutePull).isDirectory()
    ? absolutePull
    : path.dirname(absolutePull);
  return findProjectRoot(pullDir);
}

function collectPullSourceFiles(
  root: string,
  pull: string,
  ignorePatterns?: string[],
): string[] {
  const normalizedPull = normalizePath(pull.trim());
  if (!normalizedPull) {
    throw new Error('The --pull option requires a non-empty path.');
  }

  const ignore = resolveIgnore(root, ignorePatterns);

  // Absolute pull paths must not be joined onto root (path.resolve handles this).
  const absoluteTarget = path.isAbsolute(pull.trim())
    ? path.resolve(pull.trim())
    : path.resolve(root, normalizedPull);
  if (fs.existsSync(absoluteTarget)) {
    const stats = fs.statSync(absoluteTarget);
    if (stats.isFile()) {
      const rel = normalizePath(path.relative(root, absoluteTarget));
      if (isIgnoredPath(ignore, root, absoluteTarget)) {
        throw new Error(
          `Refusing to pull secret or ignored file: ${rel || path.basename(absoluteTarget)}`,
        );
      }
      return [absoluteTarget];
    }
    if (stats.isDirectory()) {
      const files: string[] = [];
      walkDirectory(absoluteTarget, (filePath) => {
        if (!RN_EXTENSIONS.includes(path.extname(filePath))) return;
        if (isIgnoredPath(ignore, root, filePath)) return;
        files.push(filePath);
      });
      if (files.length === 0) {
        throw new Error(`No source files found inside pull directory: ${pull}`);
      }
      return files;
    }
  }

  const allFiles = collectSourceFiles(root).filter(
    (filePath) => !isIgnoredPath(ignore, root, filePath),
  );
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
  options?: { root: string; ignorePatterns?: string[] },
): FileAnalysis[] {
  const queue = [...startFiles];
  const visited = new Set<string>();
  const focused: FileAnalysis[] = [];
  const ignore = options ? resolveIgnore(options.root, options.ignorePatterns) : null;

  while (queue.length > 0) {
    const filePath = queue.shift();
    if (!filePath || visited.has(filePath)) continue;
    visited.add(filePath);

    if (ignore && options && isIgnoredPath(ignore, options.root, filePath)) continue;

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
      if (ignore && options && isIgnoredPath(ignore, options.root, imp.resolvedPath)) continue;
      queue.push(imp.resolvedPath);
    }
  }

  return focused;
}

function resolveExtraDeadCodeEntries(
  config: ProjectConfig,
  files: FileAnalysis[],
  options: { isPartialScan: boolean; pullSeeds: string[] },
  onProgress?: ProgressCallback,
): string[] {
  const extra = new Set<string>(options.pullSeeds);

  if (!options.isPartialScan || options.pullSeeds.length > 0) {
    return [...extra];
  }

  onProgress?.({
    phase: 'analyze',
    current: 0,
    total: 1,
    message: 'Checking references from outside the scanned folder...',
  });

  const scannedPaths = new Set(files.map((f) => f.path));
  const allProjectFiles = collectSourceFiles(config.root, config.workspaces);
  const outsideFiles = allProjectFiles.filter((fp) => !scannedPaths.has(fp));
  for (const ref of findReferencedTargets(outsideFiles, scannedPaths, config)) {
    extra.add(ref);
  }

  return [...extra];
}

function collectAssetsFromImports(
  files: FileAnalysis[],
  root: string,
  ignore: IgnoreMatcher,
): string[] {
  const assetPaths = new Set<string>();
  const assetExtensions = new Set([
    '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ttf', '.otf', '.woff', '.woff2', '.mp4', '.mp3', '.wav', '.json', '.lottie',
  ]);

  for (const file of files) {
    for (const imp of file.imports) {
      if (!imp.resolvedPath) continue;
      if (isIgnoredPath(ignore, root, imp.resolvedPath)) continue;
      const ext = path.extname(imp.resolvedPath).toLowerCase();
      if (assetExtensions.has(ext)) {
        assetPaths.add(imp.resolvedPath);
      }
    }
  }

  return [...assetPaths];
}

function resolveIgnore(root: string, ignorePatterns?: string[]): IgnoreMatcher {
  if (ignorePatterns?.length) return createIgnoreMatcher(ignorePatterns);
  return loadIgnoreMatcher(root);
}

function isIgnoredPath(ignore: IgnoreMatcher, root: string, filePath: string): boolean {
  const rel = normalizePath(path.relative(root, filePath));
  if (rel && !rel.startsWith('..') && ignore.ignores(rel)) return true;
  return ignore.ignores(path.basename(filePath));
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

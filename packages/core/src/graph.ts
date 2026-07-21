import path from 'node:path';
import type {
  ArchitectureGraph,
  FileAnalysis,
  FolderStats,
  GraphEdge,
  GraphNode,
  ProjectConfig,
  RouteInfo,
} from './types.js';
import { toFileId, getPackageName } from './parser.js';
import {
  analyzePackages,
  buildSearchIndex,
  computeImportHeat,
  detectCircularDependencies,
  detectDeadCode,
} from './analyzers/dead-code.js';
import { analyzeAssets } from './analyzers/assets.js';
import { analyzePackageBoundaries } from './analyzers/boundaries.js';

const LAYER_COLORS: Record<string, string> = {
  presentation: '#8B5CF6',
  business: '#3B82F6',
  state: '#10B981',
  networking: '#F59E0B',
  storage: '#EF4444',
  utilities: '#6B7280',
  assets: '#EC4899',
  navigation: '#06B6D4',
  unknown: '#374151',
};

export function buildGraph(
  config: ProjectConfig,
  files: FileAnalysis[],
  routes: RouteInfo[],
  assetPaths: string[],
  options?: { extraEntryPoints?: string[] },
): ArchitectureGraph {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const heat = computeImportHeat(files);

  // Layer group nodes
  const layers = new Set(files.map((f) => f.layer));
  for (const layer of layers) {
    nodes.push({
      id: `layer:${layer}`,
      label: capitalize(layer),
      kind: 'layer',
      layer,
      meta: { color: LAYER_COLORS[layer] ?? LAYER_COLORS.unknown },
      collapsed: false,
    });
  }

  // File nodes
  for (const file of files) {
    const maxHeat = Math.max(...heat.values(), 1);
    const fileHeat = heat.get(file.id) ?? 0;

    let kind: GraphNode['kind'] = 'file';
    if (file.isScreen) kind = 'screen';
    else if (file.isHook) kind = 'hook';
    else if (file.isProvider) kind = 'provider';
    else if (file.components.length) kind = 'component';
    else if (file.isNavigator) kind = 'navigator';

    const label = file.components[0] ?? path.basename(file.path, path.extname(file.path));

    nodes.push({
      id: file.id,
      label,
      kind,
      path: file.relativePath,
      layer: file.layer,
      groupId: `layer:${file.layer}`,
      heat: fileHeat / maxHeat,
      meta: {
        exports: file.exports,
        hooks: file.hooks.map((h) => h.name),
        contexts: file.contexts.map((c) => c.name),
        lineCount: file.lineCount,
        isScreen: file.isScreen,
        isProvider: file.isProvider,
        stateLibraries: file.stateLibraries,
      },
    });

    // Import edges (skip type-only — they don't affect runtime graph)
    for (const imp of file.imports) {
      if (imp.isTypeOnly) continue;
      if (imp.resolvedPath) {
        const targetId = toFileId(imp.resolvedPath);
        edges.push({
          id: `edge:${file.id}->${targetId}`,
          source: file.id,
          target: targetId,
          kind: imp.isDynamic ? 'dynamic' : 'import',
          label: imp.specifiers.join(', ') || undefined,
        });
      } else if (imp.isPackage) {
        const pkgName = getPackageName(imp.source, config.aliases);
        if (!pkgName) continue;
        const pkgId = `pkg:${pkgName}`;
        if (!nodes.find((n) => n.id === pkgId)) {
          nodes.push({
            id: pkgId,
            label: pkgName,
            kind: 'package',
            meta: { package: imp.source },
          });
        }
        edges.push({
          id: `edge:${file.id}->${pkgId}`,
          source: file.id,
          target: pkgId,
          kind: 'import',
          label: imp.specifiers.join(', ') || undefined,
        });
      }
    }
  }

  // Route nodes
  for (const route of routes) {
    nodes.push({
      id: route.id,
      label: route.name,
      kind: 'route',
      path: route.path,
      layer: 'navigation',
      meta: { routeType: route.type, file: route.file },
    });

    const fileId = toFileId(route.file);
    if (files.find((f) => f.id === fileId)) {
      edges.push({
        id: `edge:route:${route.id}->${fileId}`,
        source: route.id,
        target: fileId,
        kind: 'navigation',
      });
    }
  }

  const assets = analyzeAssets(assetPaths, files);
  for (const asset of assets) {
    nodes.push({
      id: asset.id,
      label: path.basename(asset.path),
      kind: 'asset',
      path: asset.path,
      layer: 'assets',
      meta: { assetType: asset.type, usedBy: asset.usedBy },
      heat: asset.usedBy.length > 0 ? 0.5 : 0,
    });
  }

  const circularDeps = detectCircularDependencies(files, edges);
  const circularEdgeIds = new Set<string>();
  for (const cycle of circularDeps) {
    for (let i = 0; i < cycle.cycle.length - 1; i++) {
      circularEdgeIds.add(`edge:${cycle.cycle[i]}->${cycle.cycle[i + 1]}`);
    }
  }
  for (const edge of edges) {
    if (circularEdgeIds.has(edge.id)) edge.isCircular = true;
  }

  const packages = analyzePackages(files);
  const entryPoints = [
    ...config.entryPoints,
    ...(options?.extraEntryPoints ?? []),
  ];
  const deadCode = detectDeadCode(files, entryPoints, config.type);
  const folders = computeFolderStats(files);
  const searchIndex = buildSearchIndex(nodes, files);
  const packageBoundaries = analyzePackageBoundaries(files);

  // Update incoming counts
  for (const file of files) {
    file.incomingCount = edges.filter((e) => e.target === file.id).length;
  }

  return {
    nodes,
    edges,
    files,
    routes,
    packages,
    assets,
    deadCode,
    circularDependencies: circularDeps,
    packageBoundaries,
    folders,
    searchIndex,
    config,
    stats: {
      totalFiles: files.length,
      totalComponents: files.filter((f) => f.components.length > 0).length,
      totalScreens: files.filter((f) => f.isScreen).length,
      totalHooks: files.filter((f) => f.isHook).length,
      totalPackages: packages.length,
      totalAssets: assets.length,
      scanDurationMs: 0,
    },
  };
}

function computeFolderStats(files: FileAnalysis[]): FolderStats[] {
  const folderMap = new Map<string, FolderStats>();

  for (const file of files) {
    const dir = path.dirname(file.relativePath);
    if (!folderMap.has(dir)) {
      folderMap.set(dir, { path: dir, fileCount: 0, complexity: 0, dependencyCount: 0, coupling: 0 });
    }
    const stats = folderMap.get(dir)!;
    stats.fileCount++;
    stats.complexity += file.lineCount;
    stats.dependencyCount += file.outgoingCount;
    stats.coupling += file.incomingCount;
  }

  return [...folderMap.values()].sort((a, b) => b.fileCount - a.fileCount);
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export { LAYER_COLORS };

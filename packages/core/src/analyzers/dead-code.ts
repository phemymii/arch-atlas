import path from 'node:path';
import type {
  CircularDependency,
  DeadCodeItem,
  FileAnalysis,
  GraphEdge,
  GraphNode,
  PackageUsage,
  ProjectType,
  SearchIndexEntry,
} from '../types.js';
import { toFileId, getPackageName } from '../parser.js';
import { isFrameworkRoute } from './framework-routes.js';
import { findPlatformSiblings } from '../platform-files.js';

export function detectDeadCode(
  files: FileAnalysis[],
  entryPoints: string[],
  projectType?: ProjectType,
): DeadCodeItem[] {
  const importedBy = new Map<string, Set<string>>();
  const entryIds = new Set(entryPoints.map(toFileId));
  const reachable = new Set<string>();
  const knownPaths = files.map((f) => f.path);
  const pathById = new Map(files.map((f) => [f.id, f.path]));

  // Framework routes are entry points even when never imported
  for (const file of files) {
    if (isFrameworkRoute(file.relativePath, projectType)) {
      entryIds.add(file.id);
    }
  }

  for (const file of files) {
    if (!importedBy.has(file.id)) importedBy.set(file.id, new Set());
    for (const imp of file.imports) {
      if (imp.isTypeOnly || !imp.resolvedPath) continue;
      const targetId = toFileId(imp.resolvedPath);
      if (!importedBy.has(targetId)) importedBy.set(targetId, new Set());
      importedBy.get(targetId)!.add(file.id);
    }
  }

  const fileById = new Map(files.map((f) => [f.id, f]));

  function dfs(startId: string): void {
    const stack = [startId];
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (reachable.has(id)) continue;
      reachable.add(id);

      const file = fileById.get(id);
      if (!file) continue;

      for (const imp of file.imports) {
        if (imp.isTypeOnly || !imp.resolvedPath) continue;
        const targetId = toFileId(imp.resolvedPath);
        if (!reachable.has(targetId)) stack.push(targetId);
      }

      // Metro/Expo: importing Foo also loads Foo.ios / Foo.web / Foo.android / …
      const filePath = pathById.get(id);
      if (filePath) {
        for (const sibling of findPlatformSiblings(filePath, knownPaths)) {
          const siblingId = toFileId(sibling);
          if (fileById.has(siblingId) && !reachable.has(siblingId)) {
            stack.push(siblingId);
          }
        }
      }
    }
  }

  for (const entry of entryIds) dfs(entry);

  // Prefer reachability when we have any local roots (app entries, pull seeds,
  // or files referenced from outside a partial folder scan).
  const localEntryCount = [...entryIds].filter((id) => fileById.has(id)).length;
  const useReachability = localEntryCount > 0;

  const dead: DeadCodeItem[] = [];

  for (const file of files) {
    if (isConfigFile(file.relativePath)) continue;

    const importers = importedBy.get(file.id);
    const importerCount = importers?.size ?? 0;
    const isFrameworkEntry = isFrameworkRoute(file.relativePath, projectType);
    const isEntry = entryIds.has(file.id);
    const isReachable = reachable.has(file.id);

    // Full / partial-with-roots: unused if unreachable.
    // Fallback (no roots at all): unused only if nothing in the scan imports it.
    const isUnused = useReachability
      ? !isEntry && !isReachable && !isFrameworkEntry
      : !isEntry && !isFrameworkEntry && importerCount === 0;

    if (isUnused) {
      let kind: DeadCodeItem['kind'] = 'file';
      if (file.isScreen) kind = 'screen';
      else if (file.isHook) kind = 'hook';
      else if (file.isProvider) kind = 'provider';
      else if (file.components.length) kind = 'component';

      const importerPaths = [...(importers ?? [])]
        .map((id) => fileById.get(id)?.relativePath)
        .filter((p): p is string => !!p)
        .slice(0, 8);

      const filePath = pathById.get(file.id)!;
      const siblings = findPlatformSiblings(filePath, knownPaths);
      const liveSibling = siblings.find((s) => reachable.has(toFileId(s)));

      const checks: DeadCodeItem['explanation']['checks'] = [
        {
          id: 'entry',
          label: 'Entry point',
          ok: false,
          detail: 'Not listed as an app entry (index, App, middleware, …)',
        },
        {
          id: 'framework-route',
          label: 'Framework route',
          ok: false,
          detail: isFrameworkEntry
            ? 'Loaded by framework convention'
            : 'Not a Next.js / Expo Router convention file',
        },
        {
          id: 'reachable',
          label: useReachability ? 'Reachable from entries' : 'Used within scan',
          ok: false,
          detail: useReachability
            ? 'No import path from any entry point reaches this file'
            : 'No scanned entry points in this folder — marked unused only if nothing imports it',
        },
        {
          id: 'importers',
          label: 'Direct importers',
          ok: false,
          detail: importerPaths.length
            ? `Imported by ${importerPaths.length} unreachable file(s): ${importerPaths.join(', ')}`
            : 'No other scanned files import this module',
        },
        {
          id: 'platform-sibling',
          label: 'Platform sibling of a live file',
          ok: false,
          detail: liveSibling
            ? `Unexpected: sibling ${path.basename(liveSibling)} is live`
            : siblings.length
              ? `Platform variants exist (${siblings.map((s) => path.basename(s)).join(', ')}) but none are reachable`
              : 'No .ios / .android / .web / .native siblings',
        },
      ];

      const reason =
        useReachability && importerPaths.length
          ? 'Only imported by unreachable modules'
          : 'Never imported';

      dead.push({
        id: file.id,
        path: file.relativePath,
        kind,
        reason,
        explanation: {
          summary: reason,
          checks,
          importerPaths,
        },
      });
    }
  }

  return dead;
}

/** babel/metro/app/next/*.config.* and `.config/` — tooling, not app modules */
function isConfigFile(relativePath: string): boolean {
  const normalized = relativePath.replace(/\\/g, '/');
  const base = path.basename(normalized);
  if (base.startsWith('.config')) return true;
  if (/\.config\.[^.]+$/i.test(base)) return true;
  if (normalized.includes('/.config/') || normalized.startsWith('.config/')) return true;
  return false;
}

export function detectCircularDependencies(
  files: FileAnalysis[],
  edges: GraphEdge[],
): CircularDependency[] {
  const cycles: CircularDependency[] = [];
  const adjacency = new Map<string, string[]>();

  for (const file of files) {
    adjacency.set(file.id, []);
  }
  for (const edge of edges) {
    if (edge.kind !== 'import') continue;
    adjacency.get(edge.source)?.push(edge.target);
  }

  const visited = new Set<string>();
  const stack = new Set<string>();
  const path: string[] = [];

  function findCycles(node: string): void {
    if (stack.has(node)) {
      const cycleStart = path.indexOf(node);
      if (cycleStart >= 0) {
        const cycle = path.slice(cycleStart).concat(node);
        cycles.push({
          cycle,
          files: cycle.map((id) => id.replace('file:', '')),
        });
      }
      return;
    }
    if (visited.has(node)) return;

    visited.add(node);
    stack.add(node);
    path.push(node);

    for (const target of adjacency.get(node) ?? []) {
      findCycles(target);
    }

    path.pop();
    stack.delete(node);
  }

  for (const file of files) {
    if (!visited.has(file.id)) {
      findCycles(file.id);
    }
  }

  const seen = new Set<string>();
  return cycles.filter((c) => {
    const key = [...c.cycle].sort().join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function analyzePackages(files: FileAnalysis[]): PackageUsage[] {
  const packages = new Map<string, PackageUsage>();

  for (const file of files) {
    for (const imp of file.imports) {
      if (!imp.isPackage) continue;

      const pkgName = getPackageName(imp.source);
      if (!pkgName) continue;
      if (!packages.has(pkgName)) {
        packages.set(pkgName, {
          name: pkgName,
          files: [],
          symbols: [],
          consumers: [],
        });
      }

      const pkg = packages.get(pkgName)!;
      if (!pkg.files.includes(file.relativePath)) pkg.files.push(file.relativePath);
      for (const spec of imp.specifiers) {
        if (!pkg.symbols.includes(spec)) pkg.symbols.push(spec);
      }
      const consumer = file.components[0] ?? path.basename(file.path, path.extname(file.path));
      if (!pkg.consumers.includes(consumer)) pkg.consumers.push(consumer);
    }
  }

  return [...packages.values()].sort((a, b) => b.files.length - a.files.length);
}

export function buildSearchIndex(nodes: GraphNode[], files: FileAnalysis[]): SearchIndexEntry[] {
  const index: SearchIndexEntry[] = [];

  for (const node of nodes) {
    index.push({
      id: node.id,
      label: node.label,
      kind: node.kind,
      path: node.path,
      keywords: [node.label, node.kind, node.path ?? '', node.layer ?? ''].filter(Boolean),
    });
  }

  for (const file of files) {
    for (const hook of file.hooks.filter((h) => h.isCustom)) {
      index.push({
        id: `${file.id}:hook:${hook.name}`,
        label: hook.name,
        kind: 'hook',
        path: file.relativePath,
        keywords: [hook.name, 'hook', file.relativePath],
      });
    }
  }

  return index;
}

export function computeImportHeat(files: FileAnalysis[]): Map<string, number> {
  const heat = new Map<string, number>();

  for (const file of files) {
    heat.set(file.id, 0);
  }

  for (const file of files) {
    for (const imp of file.imports) {
      if (imp.isTypeOnly) continue;
      if (imp.resolvedPath) {
        const targetId = toFileId(imp.resolvedPath);
        heat.set(targetId, (heat.get(targetId) ?? 0) + 1);
      }
    }
  }

  return heat;
}

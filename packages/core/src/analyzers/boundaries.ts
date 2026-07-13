import path from 'node:path';
import type {
  FileAnalysis,
  PackageBoundaryEdge,
  PackageBoundaryReport,
} from '../types.js';

export type { PackageBoundaryEdge, PackageBoundaryReport };

/**
 * Detect cross-package imports in a monorepo using file path prefixes
 * (apps/*, packages/*, …) and surface deep imports past package roots.
 */
export function analyzePackageBoundaries(files: FileAnalysis[]): PackageBoundaryReport {
  const packageRoots = inferPackageRoots(files);
  const edges: PackageBoundaryEdge[] = [];
  const dependents: Record<string, Set<string>> = {};
  const dependencies: Record<string, Set<string>> = {};

  for (const name of packageRoots.keys()) {
    dependents[name] = new Set();
    dependencies[name] = new Set();
  }

  const byPath = new Map(files.map((f) => [f.path, f]));

  for (const file of files) {
    const fromPkg = packageForFile(file, packageRoots);
    if (!fromPkg) continue;

    for (const imp of file.imports) {
      if (imp.isTypeOnly || !imp.resolvedPath) continue;
      const target = byPath.get(imp.resolvedPath);
      if (!target) continue;

      const toPkg = packageForFile(target, packageRoots);
      if (!toPkg || toPkg === fromPkg) continue;

      const isDeepImport = isDeepCrossImport(imp.source, toPkg, target.relativePath);
      const edge: PackageBoundaryEdge = {
        fromPackage: fromPkg,
        toPackage: toPkg,
        fromFile: file.relativePath,
        toFile: target.relativePath,
        isDeepImport,
      };
      edges.push(edge);
      dependents[toPkg]?.add(fromPkg);
      dependencies[fromPkg]?.add(toPkg);
    }
  }

  return {
    packages: [...packageRoots.keys()].sort(),
    edges,
    deepImports: edges.filter((e) => e.isDeepImport),
    dependents: Object.fromEntries(
      Object.entries(dependents).map(([k, v]) => [k, [...v].sort()]),
    ),
    dependencies: Object.fromEntries(
      Object.entries(dependencies).map(([k, v]) => [k, [...v].sort()]),
    ),
  };
}

function inferPackageRoots(files: FileAnalysis[]): Map<string, string> {
  const roots = new Map<string, string>();
  const prefixes = ['packages/', 'apps/', 'modules/', 'libs/', 'services/'];

  for (const file of files) {
    const rel = file.relativePath.replace(/\\/g, '/');
    for (const prefix of prefixes) {
      if (!rel.startsWith(prefix)) continue;
      const rest = rel.slice(prefix.length);
      const name = rest.split('/')[0];
      if (!name) continue;
      const key = `${prefix}${name}`;
      if (!roots.has(key)) roots.set(key, prefix + name);
    }
  }

  return roots;
}

function packageForFile(file: FileAnalysis, roots: Map<string, string>): string | null {
  const rel = file.relativePath.replace(/\\/g, '/');
  let best: string | null = null;
  for (const root of roots.values()) {
    if (rel === root || rel.startsWith(root + '/')) {
      if (!best || root.length > best.length) best = root;
    }
  }
  return best;
}

function isDeepCrossImport(source: string, toPkg: string, targetRelative: string): boolean {
  const pkgName = toPkg.split('/').pop() ?? toPkg;
  if (source.includes(`${pkgName}/src/`) || source.includes(`${pkgName}/lib/`)) return true;
  if (source.includes('/src/') && targetRelative.includes('/src/')) {
    const base = path.basename(targetRelative, path.extname(targetRelative));
    if (base === 'index') return false;
    return true;
  }
  return false;
}

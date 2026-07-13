import type { ArchitectureGraph } from '@arch-atlas/core';

export function formatScanSummary(graph: ArchitectureGraph): string[] {
  const lines: string[] = [];
  const { stats, deadCode, circularDependencies, packages, config } = graph;

  lines.push(`  Project:    ${config.name} (${config.type})`);
  lines.push(`  Files:      ${stats.totalFiles}`);
  lines.push(`  Components: ${stats.totalComponents}`);
  lines.push(`  Screens:    ${stats.totalScreens}`);
  lines.push(`  Hooks:      ${stats.totalHooks}`);
  lines.push(`  Packages:   ${stats.totalPackages}`);
  lines.push(`  Dead code:  ${deadCode.length}`);
  lines.push(`  Circular:   ${circularDependencies.length}`);
  lines.push(`  Scan time:  ${stats.scanDurationMs}ms`);

  if (deadCode.length > 0) {
    const byDir = new Map<string, number>();
    for (const item of deadCode) {
      const parts = item.path.split('/');
      const dir = parts.length > 1 ? parts.slice(0, -1).join('/') : '.';
      byDir.set(dir, (byDir.get(dir) ?? 0) + 1);
    }
    const top = [...byDir.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    lines.push('');
    lines.push('  Top unused folders:');
    for (const [dir, count] of top) {
      lines.push(`    ${count.toString().padStart(3)}  ${dir}`);
    }
  }

  if (circularDependencies.length > 0) {
    lines.push('');
    lines.push('  Circular dependencies:');
    for (const cycle of circularDependencies.slice(0, 3)) {
      const short = cycle.files.map((f) => f.split('/').pop()).join(' → ');
      lines.push(`    ${short}`);
    }
    if (circularDependencies.length > 3) {
      lines.push(`    …and ${circularDependencies.length - 3} more`);
    }
  }

  if (packages.length > 0) {
    lines.push('');
    lines.push('  Heaviest packages:');
    for (const pkg of packages.slice(0, 5)) {
      lines.push(`    ${pkg.files.length.toString().padStart(3)} files  ${pkg.name}`);
    }
  }

  return lines;
}

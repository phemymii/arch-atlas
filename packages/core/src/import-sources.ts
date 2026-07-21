import fs from 'node:fs';
import { resolveImport } from './parser.js';
import type { ProjectConfig } from './types.js';

/**
 * Fast import-source extraction (no AST). Used to find inbound refs from
 * outside a partial scan without fully parsing the rest of the project.
 */
const IMPORT_SOURCE_RE =
  /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\sfrom\s+)?['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|require\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

export function extractImportSources(code: string): Array<{ source: string; isTypeOnly: boolean }> {
  const sources: Array<{ source: string; isTypeOnly: boolean }> = [];
  IMPORT_SOURCE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = IMPORT_SOURCE_RE.exec(code)) !== null) {
    const source = match[1] ?? match[2] ?? match[3];
    if (!source) continue;
    const lineStart = code.lastIndexOf('\n', match.index) + 1;
    const prefix = code.slice(lineStart, match.index);
    const isTypeOnly = /\bimport\s+type\b/.test(prefix) || /\bexport\s+type\b/.test(prefix);
    sources.push({ source, isTypeOnly });
  }
  return sources;
}

/** Absolute paths inside `targets` that are imported by any file in `fromFiles`. */
export function findReferencedTargets(
  fromFiles: string[],
  targets: Set<string>,
  config: ProjectConfig,
): string[] {
  const referenced = new Set<string>();

  for (const filePath of fromFiles) {
    let code: string;
    try {
      code = fs.readFileSync(filePath, 'utf-8');
    } catch {
      continue;
    }

    for (const { source, isTypeOnly } of extractImportSources(code)) {
      if (isTypeOnly) continue;
      const resolved = resolveImport(source, filePath, config);
      if (resolved && targets.has(resolved)) {
        referenced.add(resolved);
      }
    }
  }

  return [...referenced];
}

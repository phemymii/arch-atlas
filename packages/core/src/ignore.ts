import fs from 'node:fs';
import path from 'node:path';

/** Built-in patterns — reduce false positives without a config file. */
export const DEFAULT_IGNORE_PATTERNS = [
  '**/*.test.ts',
  '**/*.test.tsx',
  '**/*.test.js',
  '**/*.test.jsx',
  '**/*.spec.ts',
  '**/*.spec.tsx',
  '**/*.spec.js',
  '**/*.spec.jsx',
  '**/*.stories.ts',
  '**/*.stories.tsx',
  '**/*.stories.js',
  '**/*.stories.jsx',
  '**/__tests__/**',
  '**/__mocks__/**',
  '**/__snapshots__/**',
  '**/*.d.ts',
  '**/.storybook/**',
  '**/coverage/**',
  '**/cypress/**',
  '**/e2e/**',
  '**/playwright/**',
  '**/detox/**',
  '**/maestro/**',
  // Tooling / framework config — loaded by convention, not imports
  '**/*.config.*',
  '**/.config/**',
  // Secrets & credentials — never pull/scan into the graph
  '**/.env',
  '**/.env.*',
  '!**/.env.example',
  '!**/.env.sample',
  '!**/.env.template',
  '!**/.env.placeholder',
  '**/*.pem',
  '**/*.p12',
  '**/*.pfx',
  '**/id_rsa',
  '**/id_rsa.*',
  '**/id_ed25519',
  '**/id_ed25519.*',
  '**/*credentials*.json',
  '**/*service-account*.json',
  '**/secrets/**',
  '**/.aws/credentials',
  '**/.npmrc',
  '**/.netrc',
];

export interface IgnoreMatcher {
  /** Relative path from project root, posix-style */
  ignores(relativePath: string): boolean;
  /** Directory name / relative dir — skip walking when possible */
  ignoresDirectory(relativeDir: string): boolean;
  patterns: string[];
}

interface CompiledRule {
  negate: boolean;
  dirOnly: boolean;
  regex: RegExp;
  raw: string;
}

/**
 * Load `.arch-atlasignore` from the project root and merge with defaults.
 * Gitignore-style: `#` comments, `!` negation, trailing `/` for directories, `*` / `**`.
 */
export function loadIgnoreMatcher(root: string): IgnoreMatcher {
  const patterns = [...DEFAULT_IGNORE_PATTERNS];
  const ignoreFile = path.join(root, '.arch-atlasignore');

  if (fs.existsSync(ignoreFile)) {
    try {
      const parsed = parseIgnoreFile(fs.readFileSync(ignoreFile, 'utf-8'));
      patterns.push(...parsed);
    } catch {
      // ignore unreadable file
    }
  }

  return createIgnoreMatcher(patterns);
}

export function parseIgnoreFile(content: string): string[] {
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
}

export function createIgnoreMatcher(patterns: string[]): IgnoreMatcher {
  const rules = patterns
    .map(compilePattern)
    .filter((r): r is CompiledRule => r !== null);

  function match(relativePath: string, asDirectory: boolean): boolean {
    const normalized = normalizeRel(relativePath);
    if (!normalized || normalized === '.') return false;

    let ignored = false;
    for (const rule of rules) {
      if (rule.dirOnly && !asDirectory) {
        // dir-only rules still match if any path segment matches the pattern as a prefix
        const asDir = normalized.endsWith('/') ? normalized : `${normalized}/`;
        if (rule.regex.test(asDir) || rule.regex.test(normalized)) {
          ignored = !rule.negate;
        }
        continue;
      }

      if (rule.regex.test(normalized)) {
        ignored = !rule.negate;
      }
    }
    return ignored;
  }

  return {
    patterns,
    ignores(relativePath: string) {
      return match(relativePath, false);
    },
    ignoresDirectory(relativeDir: string) {
      return match(relativeDir, true);
    },
  };
}

function normalizeRel(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+/g, '/');
}

function compilePattern(pattern: string): CompiledRule | null {
  let raw = pattern.trim();
  if (!raw || raw.startsWith('#')) return null;

  let negate = false;
  if (raw.startsWith('!')) {
    negate = true;
    raw = raw.slice(1);
  }

  let dirOnly = false;
  if (raw.endsWith('/')) {
    dirOnly = true;
    raw = raw.slice(0, -1);
  }

  // Anchored to root if starts with /
  let anchored = false;
  if (raw.startsWith('/')) {
    anchored = true;
    raw = raw.slice(1);
  }

  const regex = globToRegExp(raw, anchored);
  return { negate, dirOnly, regex, raw: pattern };
}

function globToRegExp(glob: string, anchored: boolean): RegExp {
  let i = 0;
  let out = anchored ? '^' : '(^|/)';

  while (i < glob.length) {
    const c = glob[i];

    if (c === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') {
        out += '(?:.*/)?';
        i += 3;
      } else {
        out += '.*';
        i += 2;
      }
      continue;
    }

    if (c === '*') {
      out += '[^/]*';
      i += 1;
      continue;
    }

    if (c === '?') {
      out += '[^/]';
      i += 1;
      continue;
    }

    if ('+|(){}.^$'.includes(c)) {
      out += `\\${c}`;
      i += 1;
      continue;
    }

    if (c === '\\') {
      out += `\\${glob[i + 1] ?? '\\'}`;
      i += 2;
      continue;
    }

    out += c;
    i += 1;
  }

  out += '(?:/.*)?$';
  return new RegExp(out);
}

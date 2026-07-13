import path from 'node:path';
import fs from 'node:fs';

/** Metro / Expo platform file suffixes (e.g. Button.ios.tsx, Button.web.ts) */
export const PLATFORM_SUFFIXES = [
  'ios',
  'android',
  'native',
  'web',
  'windows',
  'macos',
  'tv',
  'visionos',
] as const;

export const SOURCE_EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js'] as const;

/**
 * Strip `.tsx`/`.ts`/… then optional `.ios`/`.web`/… to get the shared module stem.
 * `/src/app-tabs.web.tsx` → `/src/app-tabs`
 * `/src/app-tabs.tsx` → `/src/app-tabs`
 */
export function getModuleBasePath(filePath: string): string {
  const dir = path.dirname(filePath);
  let name = path.basename(filePath);

  for (const ext of SOURCE_EXTENSIONS) {
    if (name.endsWith(ext)) {
      name = name.slice(0, -ext.length);
      break;
    }
  }

  name = stripPlatformSuffix(name);
  return path.join(dir, name);
}

export function stripPlatformSuffix(fileStem: string): string {
  for (const platform of PLATFORM_SUFFIXES) {
    const suffix = `.${platform}`;
    if (fileStem.endsWith(suffix)) {
      return fileStem.slice(0, -suffix.length);
    }
  }
  return fileStem;
}

export function isPlatformSpecificFile(filePath: string): boolean {
  const stem = path.basename(filePath, path.extname(filePath));
  return PLATFORM_SUFFIXES.some((p) => stem.endsWith(`.${p}`));
}

/** All known scanned files that share a module base with `filePath`. */
export function findPlatformSiblings(
  filePath: string,
  knownFiles: Iterable<string>,
): string[] {
  const base = getModuleBasePath(filePath);
  const siblings: string[] = [];
  for (const candidate of knownFiles) {
    if (candidate !== filePath && getModuleBasePath(candidate) === base) {
      siblings.push(candidate);
    }
  }
  return siblings;
}

/**
 * Resolve a bare import path that may only exist as platform-specific files
 * (e.g. `./app-tabs` → `app-tabs.web.tsx` when no `app-tabs.tsx` exists).
 */
export function tryResolveWithPlatforms(base: string): string | undefined {
  const extensions = ['', ...SOURCE_EXTENSIONS, '/index.tsx', '/index.ts', '/index.jsx', '/index.js'];
  for (const ext of extensions) {
    const candidate = base + ext;
    if (isExistingFile(candidate)) return candidate;
  }

  for (const platform of PLATFORM_SUFFIXES) {
    for (const ext of SOURCE_EXTENSIONS) {
      const candidate = `${base}.${platform}${ext}`;
      if (isExistingFile(candidate)) return candidate;
    }
  }

  // Directory with only platform index files: foo/index.web.tsx
  for (const platform of PLATFORM_SUFFIXES) {
    for (const ext of SOURCE_EXTENSIONS) {
      const candidate = path.join(base, `index.${platform}${ext}`);
      if (isExistingFile(candidate)) return candidate;
    }
  }

  return undefined;
}

/** Expand a resolved import to every platform variant present on disk in that folder. */
export function expandPlatformVariantsOnDisk(resolvedPath: string): string[] {
  const base = getModuleBasePath(resolvedPath);
  const dir = path.dirname(resolvedPath);
  const moduleName = path.basename(base);
  const variants = new Set<string>([resolvedPath]);

  if (!fs.existsSync(dir)) return [...variants];

  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    try {
      if (!fs.statSync(full).isFile()) continue;
    } catch {
      continue;
    }
    if (getModuleBasePath(full) === base) {
      variants.add(full);
    }
  }

  // Also cover foo/index.*.ext when resolved to a directory index
  if (moduleName === 'index' || path.basename(resolvedPath).startsWith('index.')) {
    // already covered by same-dir scan
  }

  return [...variants];
}

function isExistingFile(candidate: string): boolean {
  try {
    return fs.existsSync(candidate) && fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
}

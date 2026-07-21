import fs from 'node:fs';
import path from 'node:path';
import fg from 'fast-glob';
import type { ProjectConfig, ProjectType } from './types.js';
import { isFrameworkRoute } from './analyzers/framework-routes.js';
import { loadIgnoreMatcher, DEFAULT_IGNORE_PATTERNS, type IgnoreMatcher } from './ignore.js';

const RN_EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js'];
const SOURCE_GLOB = '**/*.{ts,tsx,js,jsx}';

/** fast-glob ignores — skip heavy dirs before pattern matching */
const FAST_GLOB_IGNORE = [
  '**/node_modules/**',
  '**/.git/**',
  '**/dist/**',
  '**/build/**',
  '**/.expo/**',
  '**/.next/**',
  '**/android/**',
  '**/ios/**',
  '**/coverage/**',
  '**/.turbo/**',
  '**/.cache/**',
  '**/Pods/**',
  '**/.gradle/**',
  '**/DerivedData/**',
  ...DEFAULT_IGNORE_PATTERNS,
];
const IGNORE_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.expo',
  'android',
  'ios',
  'coverage',
  '.next',
  '__tests__',
  '__mocks__',
  '.venv',
  '.venv-fil',
  '.idea',
  '.turbo',
  '.cache',
  'vendor',
  'Pods',
  '.gradle',
  'DerivedData',
]);

export function discoverProject(root: string): ProjectConfig {
  const scanRoot = path.resolve(root);
  const projectRoot = findProjectRoot(scanRoot);
  const pkgPath = findPackageJson(projectRoot);
  const pkg = readJson(pkgPath);
  const name = (pkg?.name as string) ?? path.basename(projectRoot);

  const type = detectProjectType(projectRoot, pkg);
  const packageManager = detectPackageManager(projectRoot);
  const { isMonorepo, workspaces } = detectMonorepo(projectRoot, pkg);
  const aliases = resolveAliases(projectRoot, pkg);
  const ignore = loadIgnoreMatcher(projectRoot);
  // Entries from the real app root — used when those files are in the scan set
  const entryPoints = findEntryPoints(projectRoot, type, ignore);

  return {
    root: projectRoot,
    scanRoot,
    name,
    type,
    packageManager,
    isMonorepo,
    workspaces,
    aliases,
    entryPoints,
    ignorePatterns: ignore.patterns,
  };
}

/**
 * Resolve the app/package root used for aliases, entries, and relative paths.
 * If the scan path is already a package (has package.json), use it.
 * Otherwise walk up — e.g. `--project ./components` → app root with tsconfig `@/*`.
 */
export function findProjectRoot(scanRoot: string): string {
  if (fs.existsSync(path.join(scanRoot, 'package.json'))) {
    return scanRoot;
  }

  let current = path.dirname(scanRoot);
  let foundPkg: string | null = null;

  while (current !== path.dirname(current)) {
    const hasTs =
      fs.existsSync(path.join(current, 'tsconfig.json')) ||
      fs.existsSync(path.join(current, 'jsconfig.json'));
    const hasPkg = fs.existsSync(path.join(current, 'package.json'));
    if (hasPkg) foundPkg = current;
    // Prefer a directory that owns path aliases (tsconfig) when present
    if (hasTs && hasPkg) return current;
    if (hasPkg) return current;
    if (hasTs) return current;
    current = path.dirname(current);
  }

  return foundPkg ?? scanRoot;
}

function findPackageJson(root: string): string {
  let current = root;
  while (current !== path.dirname(current)) {
    const candidate = path.join(current, 'package.json');
    if (fs.existsSync(candidate)) return candidate;
    current = path.dirname(current);
  }
  return path.join(root, 'package.json');
}

function readJson(filePath: string): Record<string, unknown> | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function detectProjectType(root: string, pkg: Record<string, unknown> | null): ProjectType {
  const deps = { ...((pkg?.dependencies as Record<string, string>) ?? {}), ...((pkg?.devDependencies as Record<string, string>) ?? {}) };

  if (deps.next) {
    return 'nextjs';
  }
  if (deps['expo-router'] || (deps.expo && fs.existsSync(path.join(root, 'app')))) {
    return 'expo-router';
  }
  if (deps.expo || fs.existsSync(path.join(root, 'app.json')) || fs.existsSync(path.join(root, 'app.config.js'))) {
    return 'expo';
  }
  if (deps['react-native'] || fs.existsSync(path.join(root, 'metro.config.js'))) {
    return 'react-native-cli';
  }
  return 'unknown';
}

function detectPackageManager(root: string): ProjectConfig['packageManager'] {
  if (fs.existsSync(path.join(root, 'pnpm-lock.yaml'))) return 'pnpm';
  if (fs.existsSync(path.join(root, 'yarn.lock'))) return 'yarn';
  if (fs.existsSync(path.join(root, 'package-lock.json'))) return 'npm';
  return 'unknown';
}

function detectMonorepo(root: string, pkg: Record<string, unknown> | null): { isMonorepo: boolean; workspaces: string[] } {
  const workspaces: string[] = [];

  if (pkg?.workspaces) {
    const ws = pkg.workspaces;
    if (Array.isArray(ws)) workspaces.push(...ws.map(String));
    else if (typeof ws === 'object' && ws !== null && 'packages' in ws) {
      workspaces.push(...((ws as { packages: string[] }).packages ?? []).map(String));
    }
  }

  if (fs.existsSync(path.join(root, 'nx.json'))) workspaces.push('**/*');
  if (fs.existsSync(path.join(root, 'turbo.json'))) workspaces.push('**/*');

  return { isMonorepo: workspaces.length > 0, workspaces };
}

function resolveAliases(projectRoot: string, pkg: Record<string, unknown> | null): Record<string, string> {
  const aliases: Record<string, string> = {};

  const tsconfigPaths = [
    path.join(projectRoot, 'tsconfig.json'),
    path.join(projectRoot, 'jsconfig.json'),
  ];

  for (const configPath of tsconfigPaths) {
    const config = readJson(configPath);
    const compilerOptions = config?.compilerOptions as Record<string, unknown> | undefined;
    const paths = compilerOptions?.paths as Record<string, string[]> | undefined;
    const baseUrl = (compilerOptions?.baseUrl as string) ?? '.';

    if (paths) {
      for (const [alias, targets] of Object.entries(paths)) {
        const key = alias.replace(/\/\*$/, '');
        const target = targets[0]?.replace(/\/\*$/, '') ?? '';
        aliases[key] = path.resolve(projectRoot, baseUrl, target);
      }
    }
  }

  if (pkg?.name) {
    // Common Vite/Next-style alias when not already in tsconfig paths
    if (!aliases['@'] && !aliases['@/']) {
      aliases['@/'] = path.join(projectRoot, 'src');
    }
  }

  return aliases;
}

function findEntryPoints(root: string, type: ProjectType, ignore?: IgnoreMatcher): string[] {
  const candidates = [
    'index.js',
    'index.ts',
    'index.tsx',
    'App.tsx',
    'App.js',
    'App.jsx',
    'src/index.tsx',
    'src/index.ts',
    'src/index.js',
    'src/App.tsx',
    'src/App.js',
    'app/_layout.tsx',
    'app/_layout.js',
    'app/index.tsx',
    'app/index.js',
    'pages/_app.tsx',
    'pages/_app.ts',
    'pages/_app.jsx',
    'pages/_app.js',
    'pages/_document.tsx',
    'src/pages/_app.tsx',
    'src/app/layout.tsx',
    'src/app/layout.js',
    'middleware.ts',
    'middleware.js',
    'src/middleware.ts',
    'src/middleware.js',
    'instrumentation.ts',
    'instrumentation.js',
  ];

  const found: string[] = [];
  for (const candidate of candidates) {
    const full = path.join(root, candidate);
    if (fs.existsSync(full) && !ignore?.ignores(candidate)) found.push(full);
  }

  // package.json "main" / "react-native" / "expo"."entryPoint"
  const pkg = readJson(path.join(root, 'package.json'));
  if (pkg) {
    for (const field of ['main', 'react-native', 'module'] as const) {
      const value = pkg[field];
      if (typeof value === 'string') {
        const full = path.resolve(root, value);
        const relative = path.relative(root, full).replace(/\\/g, '/');
        if (fs.existsSync(full) && !ignore?.ignores(relative)) found.push(full);
      }
    }
    const expo = pkg.expo as Record<string, unknown> | undefined;
    if (typeof expo?.entryPoint === 'string') {
      const full = path.resolve(root, expo.entryPoint);
      const relative = path.relative(root, full).replace(/\\/g, '/');
      if (fs.existsSync(full) && !ignore?.ignores(relative)) found.push(full);
    }
  }

  // app.config.js / app.config.ts — Expo config plugins often register entries
  for (const configName of ['app.config.ts', 'app.config.js', 'app.config.mjs']) {
    const full = path.join(root, configName);
    if (fs.existsSync(full) && !ignore?.ignores(configName)) found.push(full);
  }

  if (type === 'expo-router' && fs.existsSync(path.join(root, 'app'))) {
    const appDir = path.join(root, 'app');
    walkDir(appDir, root, ignore, (file) => {
      const relative = path.relative(root, file);
      if (isFrameworkRoute(relative, type)) {
        found.push(file);
      }
    });
  }

  if (type === 'nextjs') {
    const routeDirs = ['pages', 'app', 'src/pages', 'src/app'];
    for (const dirName of routeDirs) {
      const dir = path.join(root, dirName);
      if (!fs.existsSync(dir)) continue;
      walkDir(dir, root, ignore, (file) => {
        const relative = path.relative(root, file);
        if (isFrameworkRoute(relative, type)) {
          found.push(file);
        }
      });
    }
    for (const rootFile of [
      'middleware.ts',
      'middleware.js',
      'instrumentation.ts',
      'instrumentation.js',
      'src/middleware.ts',
      'src/middleware.js',
    ]) {
      const full = path.join(root, rootFile);
      if (fs.existsSync(full) && !ignore?.ignores(rootFile)) found.push(full);
    }
  }

  return [...new Set(found)];
}

export function collectSourceFiles(root: string, workspaces: string[] = []): string[] {
  const ignore = loadIgnoreMatcher(root);
  const dirsToScan = resolveWorkspaceDirs(root, workspaces);

  const seen = new Set<string>();
  const files: string[] = [];

  for (const dir of dirsToScan) {
    const found = fg.sync(SOURCE_GLOB, {
      cwd: dir,
      absolute: true,
      onlyFiles: true,
      ignore: FAST_GLOB_IGNORE,
      followSymbolicLinks: false,
    });

    for (const filePath of found) {
      if (seen.has(filePath)) continue;
      const relative = path.relative(root, filePath).replace(/\\/g, '/');
      if (ignore.ignores(relative)) continue;
      seen.add(filePath);
      files.push(filePath);
    }
  }

  return files;
}

function resolveWorkspaceDirs(root: string, workspaces: string[]): string[] {
  if (workspaces.length === 0) return [root];

  const dirs = workspaces.flatMap((ws) => {
    const pattern = ws.replace('**/*', '').replace('/*', '');
    const dir = path.join(root, pattern);
    return fs.existsSync(dir) ? [dir] : [];
  });

  return dirs.length > 0 ? [...new Set(dirs)] : [root];
}

function walkDir(
  dir: string,
  root: string,
  ignore: IgnoreMatcher | undefined,
  onFile: (file: string) => void,
): void {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const relative = path.relative(root, full).replace(/\\/g, '/');

    if (entry.isDirectory()) {
      if (ignore?.ignoresDirectory(relative)) continue;
      walkDir(full, root, ignore, onFile);
    } else if (entry.isFile()) {
      if (ignore?.ignores(relative)) continue;
      onFile(full);
    }
  }
}

export function collectAssets(root: string): string[] {
  const assetExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ttf', '.otf', '.woff', '.woff2', '.mp4', '.mp3', '.wav', '.json', '.lottie'];
  const assets: string[] = [];
  const ignore = loadIgnoreMatcher(root);

  walkDir(root, root, ignore, (file) => {
    const ext = path.extname(file).toLowerCase();
    if (assetExts.includes(ext) && !file.includes('node_modules')) {
      assets.push(file);
    }
  });

  return assets;
}

export { RN_EXTENSIONS, IGNORE_DIRS };

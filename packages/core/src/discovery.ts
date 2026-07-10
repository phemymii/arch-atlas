import fs from 'node:fs';
import path from 'node:path';
import type { ProjectConfig, ProjectType } from './types.js';
import { isFrameworkRoute } from './analyzers/framework-routes.js';

const RN_EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js'];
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
  const resolved = path.resolve(root);
  const pkgPath = findPackageJson(resolved);
  const pkg = readJson(pkgPath);
  const name = (pkg?.name as string) ?? path.basename(resolved);

  const type = detectProjectType(resolved, pkg);
  const packageManager = detectPackageManager(resolved);
  const { isMonorepo, workspaces } = detectMonorepo(resolved, pkg);
  const aliases = resolveAliases(resolved, pkg);
  const entryPoints = findEntryPoints(resolved, type);

  return {
    root: resolved,
    name,
    type,
    packageManager,
    isMonorepo,
    workspaces,
    aliases,
    entryPoints,
  };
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

function resolveAliases(root: string, pkg: Record<string, unknown> | null): Record<string, string> {
  const aliases: Record<string, string> = {};

  const tsconfigPaths = [
    path.join(root, 'tsconfig.json'),
    path.join(root, 'jsconfig.json'),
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
        aliases[key] = path.resolve(root, baseUrl, target);
      }
    }
  }

  if (pkg?.name) {
    aliases['@/'] = path.join(root, 'src');
  }

  return aliases;
}

function findEntryPoints(root: string, type: ProjectType): string[] {
  const candidates = [
    'index.js',
    'index.ts',
    'index.tsx',
    'App.tsx',
    'App.js',
    'src/index.tsx',
    'src/App.tsx',
    'app/_layout.tsx',
    'app/index.tsx',
    'pages/_app.tsx',
    'pages/_app.ts',
    'pages/_app.jsx',
    'pages/_app.js',
    'pages/_document.tsx',
    'src/pages/_app.tsx',
    'middleware.ts',
    'src/middleware.ts',
  ];

  const found: string[] = [];
  for (const candidate of candidates) {
    const full = path.join(root, candidate);
    if (fs.existsSync(full)) found.push(full);
  }

  if (type === 'expo-router' && fs.existsSync(path.join(root, 'app'))) {
    const appDir = path.join(root, 'app');
    walkDir(appDir, (file) => {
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
      walkDir(dir, (file) => {
        const relative = path.relative(root, file);
        if (isFrameworkRoute(relative, type)) {
          found.push(file);
        }
      });
    }
    for (const rootFile of ['middleware.ts', 'middleware.js', 'instrumentation.ts', 'instrumentation.js']) {
      const full = path.join(root, rootFile);
      if (fs.existsSync(full)) found.push(full);
    }
  }

  return [...new Set(found)];
}

export function collectSourceFiles(root: string, workspaces: string[] = []): string[] {
  const files: string[] = [];
  const dirsToScan = workspaces.length > 0
    ? workspaces.flatMap((ws) => {
        const pattern = ws.replace('**/*', '').replace('/*', '');
        const dir = path.join(root, pattern);
        return fs.existsSync(dir) ? [dir] : [root];
      })
    : [root];

  const seen = new Set<string>();
  for (const dir of [...new Set(dirsToScan)]) {
    walkDir(dir, (file) => {
      const ext = path.extname(file);
      if (!RN_EXTENSIONS.includes(ext)) return;
      if (seen.has(file)) return;
      seen.add(file);
      files.push(file);
    });
  }

  return files;
}

function walkDir(dir: string, onFile: (file: string) => void): void {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkDir(full, onFile);
    } else if (entry.isFile()) {
      onFile(full);
    }
  }
}

export function collectAssets(root: string): string[] {
  const assetExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ttf', '.otf', '.woff', '.woff2', '.mp4', '.mp3', '.wav', '.json', '.lottie'];
  const assets: string[] = [];

  walkDir(root, (file) => {
    const ext = path.extname(file).toLowerCase();
    if (assetExts.includes(ext) && !file.includes('node_modules')) {
      assets.push(file);
    }
  });

  return assets;
}

export { RN_EXTENSIONS, IGNORE_DIRS };

import path from 'node:path';
import fs from 'node:fs';
import type { FileAnalysis, ProjectConfig, RouteInfo } from '../types.js';

export function analyzeNavigation(config: ProjectConfig, files: FileAnalysis[]): RouteInfo[] {
  if (config.type === 'expo-router') {
    return analyzeExpoRouter(config, files);
  }
  return analyzeReactNavigation(files);
}

function analyzeExpoRouter(config: ProjectConfig, files: FileAnalysis[]): RouteInfo[] {
  const appDir = path.join(config.root, 'app');
  if (!fs.existsSync(appDir)) return [];

  const routes: RouteInfo[] = [];

  function walk(dir: string, routePath: string, parent?: RouteInfo): void {
    const entries = fs.readdirSync(dir, { withFileTypes: true });

    // Establish layout parent for this directory without re-walking
    let layoutParent = parent;
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name);
      if (!['.tsx', '.ts', '.jsx', '.js'].includes(ext)) continue;
      if (entry.name.replace(ext, '') !== '_layout') continue;

      const full = path.join(dir, entry.name);
      const layoutRoute: RouteInfo = {
        id: `route:${full}`,
        name: path.basename(dir) || 'root',
        path: routePath || '/',
        file: full,
        type: 'expo-router',
        children: [],
      };
      routes.push(layoutRoute);
      layoutParent = layoutRoute;
      break;
    }

    for (const entry of entries) {
      if (entry.name.startsWith('_') && entry.name !== '_layout.tsx' && entry.name !== '_layout.ts') continue;
      if (entry.name.startsWith('.')) continue;

      const full = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        const segment = entry.name.startsWith('(') ? '' : entry.name;
        const newPath = segment ? `${routePath}/${segment}` : routePath;
        walk(full, newPath, layoutParent);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name);
        if (!['.tsx', '.ts', '.jsx', '.js'].includes(ext)) continue;

        const baseName = entry.name.replace(ext, '');
        if (baseName === '_layout') continue;

        if (!baseName.startsWith('_')) {
          const segment = baseName === 'index' ? '' : `/${baseName}`;
          const route: RouteInfo = {
            id: `route:${full}`,
            name: baseName === 'index' ? path.basename(dir) || 'index' : baseName,
            path: `${routePath}${segment}` || '/',
            file: full,
            type: 'screen',
          };
          if (layoutParent?.children) layoutParent.children.push(route);
          else routes.push(route);
        }
      }
    }
  }

  walk(appDir, '');
  return routes;
}

function analyzeReactNavigation(files: FileAnalysis[]): RouteInfo[] {
  const routes: RouteInfo[] = [];

  for (const file of files) {
    if (!file.isNavigator && !file.isScreen) continue;

    const navType = detectNavigatorType(file);
    routes.push({
      id: `route:${file.path}`,
      name: path.basename(file.path, path.extname(file.path)),
      path: file.relativePath,
      file: file.path,
      type: navType,
    });
  }

  return routes;
}

function detectNavigatorType(file: FileAnalysis): RouteInfo['type'] {
  const name = path.basename(file.path);
  if (/Stack/i.test(name)) return 'stack';
  if (/Tab/i.test(name)) return 'tab';
  if (/Drawer/i.test(name)) return 'drawer';
  if (file.isScreen) return 'screen';
  return 'react-navigation';
}

export function buildNavigationTree(routes: RouteInfo[]): RouteInfo[] {
  const sorted = [...routes].sort((a, b) => a.path.localeCompare(b.path));
  return sorted;
}

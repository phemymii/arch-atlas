import path from 'node:path';
import type { ProjectType } from '../types.js';
import { stripPlatformSuffix } from '../platform-files.js';

const SOURCE_EXTS = new Set(['.tsx', '.ts', '.jsx', '.js']);

/** Next.js App Router convention filenames */
const APP_ROUTER_SEGMENTS = new Set([
  'page',
  'layout',
  'route',
  'loading',
  'error',
  'template',
  'default',
  'not-found',
  'global-error',
  'opengraph-image',
  'icon',
  'apple-icon',
  'sitemap',
  'robots',
]);

/** Expo Router route files */
const EXPO_ROUTER_PRIVATE = /^_/;

function normalizePath(relativePath: string): string {
  return relativePath.replace(/\\/g, '/');
}

function hasSegment(normalized: string, segment: string): boolean {
  return new RegExp(`(^|/)${segment}/`).test(normalized);
}

/** Basename without extension and Metro platform suffix (page.web → page). */
function fileSegmentName(normalized: string): string {
  const stem = path.basename(normalized, path.extname(normalized));
  return stripPlatformSuffix(stem);
}

export function isNextJsPagesRoute(relativePath: string): boolean {
  const normalized = normalizePath(relativePath);
  if (!hasSegment(normalized, 'pages')) return false;

  const ext = path.extname(normalized);
  if (!SOURCE_EXTS.has(ext)) return false;

  // pages/api/hello.ts — API routes are framework entry points
  // pages/_app.tsx, pages/_document.tsx — special entry files
  return true;
}

export function isNextJsAppRouterFile(relativePath: string): boolean {
  const normalized = normalizePath(relativePath);
  if (!hasSegment(normalized, 'app')) return false;

  const ext = path.extname(normalized);
  if (!SOURCE_EXTS.has(ext)) return false;

  return APP_ROUTER_SEGMENTS.has(fileSegmentName(normalized));
}

export function isNextJsRootEntry(relativePath: string): boolean {
  const base = path.basename(normalizePath(relativePath));
  return [
    'middleware.ts', 'middleware.js',
    'instrumentation.ts', 'instrumentation.js',
  ].includes(base);
}

export function isExpoRouterRoute(relativePath: string): boolean {
  const normalized = normalizePath(relativePath);
  if (!hasSegment(normalized, 'app')) return false;

  const ext = path.extname(normalized);
  if (!SOURCE_EXTS.has(ext)) return false;

  const name = fileSegmentName(normalized);
  // Route files and layouts; skip +not-found private groups handled by name
  if (name === 'index' || name === '_layout') return true;
  if (EXPO_ROUTER_PRIVATE.test(name)) return name === '_layout';

  // app/home.tsx, app/settings/profile.tsx
  return !EXPO_ROUTER_PRIVATE.test(name);
}

export function isReactNavigationScreen(relativePath: string): boolean {
  const normalized = normalizePath(relativePath);
  return /(^|\/)screens\//.test(normalized) || /Screen\.(tsx|ts|jsx|js)$/.test(normalized);
}

/**
 * Files that frameworks load by convention — never imported directly.
 */
export function isFrameworkRoute(relativePath: string, projectType?: ProjectType): boolean {
  if (isNextJsPagesRoute(relativePath)) return true;
  if (isNextJsAppRouterFile(relativePath)) return true;
  if (isNextJsRootEntry(relativePath)) return true;

  if (projectType === 'expo-router' || projectType === 'expo') {
    if (isExpoRouterRoute(relativePath)) return true;
  }

  return false;
}

export function getFrameworkRouteReason(relativePath: string): string {
  if (isNextJsPagesRoute(relativePath)) return 'Next.js pages route';
  if (isNextJsAppRouterFile(relativePath)) return 'Next.js app route';
  if (isNextJsRootEntry(relativePath)) return 'Next.js framework entry';
  if (isExpoRouterRoute(relativePath)) return 'Expo Router route';
  return 'Framework route';
}

export function collectFrameworkRoutePaths(
  files: Array<{ path: string; relativePath: string }>,
  projectType?: ProjectType,
): string[] {
  return files
    .filter((f) => isFrameworkRoute(f.relativePath, projectType))
    .map((f) => f.path);
}

export type NodeKind =
  | 'file'
  | 'component'
  | 'screen'
  | 'hook'
  | 'provider'
  | 'context'
  | 'package'
  | 'asset'
  | 'route'
  | 'navigator'
  | 'folder'
  | 'layer';

export type ProjectType = 'expo' | 'expo-router' | 'react-native-cli' | 'nextjs' | 'unknown';

export type StateLibrary =
  | 'context'
  | 'redux'
  | 'zustand'
  | 'jotai'
  | 'mobx'
  | 'recoil'
  | 'react-query'
  | 'tanstack-query';

export type AssetType = 'image' | 'font' | 'video' | 'audio' | 'svg' | 'lottie' | 'animation' | 'other';

export type ArchitectureLayer =
  | 'presentation'
  | 'business'
  | 'state'
  | 'networking'
  | 'storage'
  | 'utilities'
  | 'assets'
  | 'navigation'
  | 'unknown';

export interface Position {
  x: number;
  y: number;
}

export interface GraphNode {
  id: string;
  label: string;
  kind: NodeKind;
  path?: string;
  layer?: ArchitectureLayer;
  meta?: Record<string, unknown>;
  position?: Position;
  pinned?: boolean;
  collapsed?: boolean;
  groupId?: string;
  heat?: number;
  size?: number;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: 'import' | 'export' | 'render' | 'provider' | 'navigation' | 'hook-call' | 'context' | 'asset' | 'dynamic';
  label?: string;
  isCircular?: boolean;
}

export interface HookInfo {
  name: string;
  isCustom: boolean;
  calls: string[];
  line?: number;
}

export interface ContextInfo {
  name: string;
  providerName?: string;
  consumers: string[];
}

export interface RouteInfo {
  id: string;
  name: string;
  path: string;
  file: string;
  type: 'expo-router' | 'react-navigation' | 'stack' | 'tab' | 'drawer' | 'screen';
  children?: RouteInfo[];
}

export interface PackageUsage {
  name: string;
  version?: string;
  files: string[];
  symbols: string[];
  consumers: string[];
}

export interface AssetInfo {
  id: string;
  path: string;
  type: AssetType;
  usedBy: string[];
}

export interface FileAnalysis {
  id: string;
  path: string;
  relativePath: string;
  exports: string[];
  imports: ImportInfo[];
  hooks: HookInfo[];
  contexts: ContextInfo[];
  components: string[];
  isScreen: boolean;
  isProvider: boolean;
  isHook: boolean;
  isNavigator: boolean;
  stateLibraries: StateLibrary[];
  layer: ArchitectureLayer;
  lineCount: number;
  incomingCount: number;
  outgoingCount: number;
}

export interface ImportInfo {
  source: string;
  specifiers: string[];
  isDefault: boolean;
  isDynamic: boolean;
  /** `import type` / `export type` — not a runtime dependency */
  isTypeOnly: boolean;
  resolvedPath?: string;
  isPackage: boolean;
}

export interface DeadCodeCheck {
  id: 'entry' | 'framework-route' | 'reachable' | 'importers' | 'platform-sibling';
  label: string;
  ok: boolean;
  detail?: string;
}

export interface DeadCodeExplanation {
  summary: string;
  checks: DeadCodeCheck[];
  importerPaths: string[];
}

export interface DeadCodeItem {
  id: string;
  path: string;
  kind: NodeKind;
  reason: string;
  explanation: DeadCodeExplanation;
}

export interface CircularDependency {
  cycle: string[];
  files: string[];
}

export interface ProjectConfig {
  root: string;
  /**
   * Directory the user asked to scan. May be a subdirectory of `root`
   * (e.g. `--project ./components` while the app root has tsconfig/aliases).
   */
  scanRoot: string;
  name: string;
  type: ProjectType;
  packageManager: 'npm' | 'yarn' | 'pnpm' | 'unknown';
  isMonorepo: boolean;
  workspaces: string[];
  aliases: Record<string, string>;
  entryPoints: string[];
  /** Effective ignore patterns (defaults + .arch-atlasignore) */
  ignorePatterns?: string[];
}

export interface FolderStats {
  path: string;
  fileCount: number;
  complexity: number;
  dependencyCount: number;
  coupling: number;
}

export interface SearchIndexEntry {
  id: string;
  label: string;
  kind: NodeKind;
  path?: string;
  keywords: string[];
}

export interface PackageBoundaryEdge {
  fromPackage: string;
  toPackage: string;
  fromFile: string;
  toFile: string;
  isDeepImport: boolean;
}

export interface PackageBoundaryReport {
  packages: string[];
  edges: PackageBoundaryEdge[];
  deepImports: PackageBoundaryEdge[];
  dependents: Record<string, string[]>;
  dependencies: Record<string, string[]>;
}

export interface ArchitectureGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  files: FileAnalysis[];
  routes: RouteInfo[];
  packages: PackageUsage[];
  assets: AssetInfo[];
  deadCode: DeadCodeItem[];
  circularDependencies: CircularDependency[];
  packageBoundaries: PackageBoundaryReport;
  folders: FolderStats[];
  searchIndex: SearchIndexEntry[];
  config: ProjectConfig;
  stats: {
    totalFiles: number;
    totalComponents: number;
    totalScreens: number;
    totalHooks: number;
    totalPackages: number;
    totalAssets: number;
    scanDurationMs: number;
  };
}

export interface ScanOptions {
  root: string;
  pull?: string;
  incremental?: boolean;
  changedFiles?: string[];
  cache?: Map<string, FileAnalysis>;
}

export interface ScanProgress {
  phase: 'discover' | 'parse' | 'analyze' | 'graph' | 'complete';
  current: number;
  total: number;
  message: string;
}

export * from './types.js';
export { discoverProject, collectSourceFiles, collectAssets, findProjectRoot } from './discovery.js';
export { FileParser, resolveImport, resolveImportWithPlatforms, toFileId, getPackageName, isNpmPackageImport, matchesPathAlias } from './parser.js';
export { scanProject, getFileDetail, getPackageDetail, getDependencyTree, getImpactTree } from './scanner.js';
export { buildGraph, LAYER_COLORS } from './graph.js';
export { analyzeNavigation } from './analyzers/navigation.js';
export { analyzeAssets } from './analyzers/assets.js';
export {
  detectDeadCode,
  detectCircularDependencies,
  analyzePackages,
  buildSearchIndex,
  computeImportHeat,
} from './analyzers/dead-code.js';
export {
  analyzePackageBoundaries,
} from './analyzers/boundaries.js';
export {
  isFrameworkRoute,
  isNextJsPagesRoute,
  isNextJsAppRouterFile,
  collectFrameworkRoutePaths,
} from './analyzers/framework-routes.js';
export {
  PLATFORM_SUFFIXES,
  getModuleBasePath,
  findPlatformSiblings,
  expandPlatformVariantsOnDisk,
} from './platform-files.js';
export {
  loadIgnoreMatcher,
  createIgnoreMatcher,
  parseIgnoreFile,
  DEFAULT_IGNORE_PATTERNS,
} from './ignore.js';

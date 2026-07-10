export * from './types.js';
export { discoverProject, collectSourceFiles, collectAssets } from './discovery.js';
export { FileParser, resolveImport, toFileId } from './parser.js';
export { scanProject, getFileDetail, getPackageDetail, getDependencyTree } from './scanner.js';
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
  isFrameworkRoute,
  isNextJsPagesRoute,
  isNextJsAppRouterFile,
  collectFrameworkRoutePaths,
} from './analyzers/framework-routes.js';

import path from 'node:path';
import { Project, SyntaxKind, Node, type SourceFile } from 'ts-morph';
import type {
  ArchitectureLayer,
  ContextInfo,
  FileAnalysis,
  HookInfo,
  ImportInfo,
  ProjectConfig,
  StateLibrary,
} from './types.js';
import { isFrameworkRoute, isNextJsPagesRoute, isNextJsAppRouterFile } from './analyzers/framework-routes.js';
import { expandPlatformVariantsOnDisk, tryResolveWithPlatforms } from './platform-files.js';

const REACT_HOOKS = new Set([
  'useState', 'useEffect', 'useContext', 'useReducer', 'useCallback',
  'useMemo', 'useRef', 'useImperativeHandle', 'useLayoutEffect',
  'useDebugValue', 'useDeferredValue', 'useTransition', 'useId',
  'useSyncExternalStore', 'useInsertionEffect',
]);

const SCREEN_PATTERNS = [/Screen$/i, /screen/i, /^app\//];
const PROVIDER_PATTERNS = [/Provider$/];
const NAVIGATOR_PATTERNS = [/Navigator$/i, /Stack$/, /Drawer$/, /Tabs?$/];

const STATE_LIB_IMPORTS: Record<string, StateLibrary> = {
  'react-redux': 'redux',
  '@reduxjs/toolkit': 'redux',
  zustand: 'zustand',
  jotai: 'jotai',
  mobx: 'mobx',
  'mobx-react-lite': 'mobx',
  recoil: 'recoil',
  '@tanstack/react-query': 'tanstack-query',
  'react-query': 'react-query',
};

export class FileParser {
  private project: Project;
  private config: ProjectConfig;

  constructor(config: ProjectConfig) {
    this.config = config;
    this.project = new Project({
      skipAddingFilesFromTsConfig: true,
      compilerOptions: {
        allowJs: true,
        jsx: 4, // ReactJSX
        target: 99, // ESNext
        module: 99, // ESNext
      },
    });
  }

  parseFile(filePath: string): FileAnalysis | null {
    let sourceFile: SourceFile | undefined;
    try {
      sourceFile = this.project.getSourceFile(filePath);
      if (!sourceFile) {
        sourceFile = this.project.addSourceFileAtPath(filePath);
      }

      const relativePath = path.relative(this.config.root, filePath);
      const id = toFileId(filePath);

      const imports = this.extractImports(sourceFile, filePath);
      const exports = this.extractExports(sourceFile);
      const hooks = this.extractHooks(sourceFile);
      const contexts = this.extractContexts(sourceFile);
      const components = this.extractComponents(sourceFile);
      const stateLibraries = this.detectStateLibraries(imports);
      const fileName = path.basename(filePath, path.extname(filePath));

      const isHook = /^use[A-Z]/.test(fileName) || hooks.some((h) => h.isCustom && h.name === fileName);
      const isFrameworkPage = isFrameworkRoute(relativePath, this.config.type);
      const isScreen =
        isFrameworkPage ||
        isNextJsPagesRoute(relativePath) ||
        isNextJsAppRouterFile(relativePath) ||
        SCREEN_PATTERNS.some((p) => p.test(relativePath)) ||
        relativePath.includes('/screens/');
      const isProvider = PROVIDER_PATTERNS.some((p) => p.test(fileName)) || contexts.length > 0;
      const isNavigator = NAVIGATOR_PATTERNS.some((p) => p.test(fileName));

      return {
        id,
        path: filePath,
        relativePath,
        exports,
        imports,
        hooks,
        contexts,
        components,
        isScreen,
        isProvider,
        isHook,
        isNavigator,
        stateLibraries,
        layer: inferLayer(relativePath, isScreen, isProvider, isHook, stateLibraries),
        lineCount: sourceFile.getEndLineNumber(),
        incomingCount: 0,
        outgoingCount: imports.length,
      };
    } catch {
      return null;
    } finally {
      if (sourceFile) {
        this.project.removeSourceFile(sourceFile);
      }
    }
  }

  private extractImports(sourceFile: SourceFile, filePath: string): ImportInfo[] {
    const imports: ImportInfo[] = [];

    const pushResolved = (
      source: string,
      specifiers: string[],
      options: { isDefault: boolean; isDynamic: boolean; isTypeOnly: boolean },
    ) => {
      const isPackage = isNpmPackageImport(source, this.config.aliases);
      const variants = isPackage
        ? (() => {
            const primary = resolveImport(source, filePath, this.config);
            return primary ? [primary] : [];
          })()
        : resolveImportWithPlatforms(source, filePath, this.config);

      if (variants.length === 0) {
        imports.push({
          source,
          specifiers,
          isDefault: options.isDefault,
          isDynamic: options.isDynamic,
          isTypeOnly: options.isTypeOnly,
          resolvedPath: undefined,
          isPackage,
        });
        return;
      }

      for (const resolvedPath of variants) {
        imports.push({
          source,
          specifiers,
          isDefault: options.isDefault,
          isDynamic: options.isDynamic,
          isTypeOnly: options.isTypeOnly,
          resolvedPath,
          isPackage,
        });
      }
    };

    for (const decl of sourceFile.getImportDeclarations()) {
      const source = decl.getModuleSpecifierValue();
      const specifiers = decl.getNamedImports().map((n) => n.getName());
      const defaultImport = decl.getDefaultImport()?.getText();
      if (defaultImport) specifiers.unshift(defaultImport);
      const isTypeOnly = decl.isTypeOnly();

      pushResolved(source, specifiers, {
        isDefault: !!defaultImport,
        isDynamic: false,
        isTypeOnly,
      });
    }

    // Barrel re-exports: `export { X } from './X'` and `export * from './X'`
    for (const decl of sourceFile.getExportDeclarations()) {
      const source = decl.getModuleSpecifierValue();
      if (!source) continue;

      const named = decl.getNamedExports().map((n) => n.getName());
      const specifiers = named.length > 0 ? named : ['*'];

      pushResolved(source, specifiers, {
        isDefault: named.some((n) => n === 'default'),
        isDynamic: false,
        isTypeOnly: decl.isTypeOnly(),
      });
    }

    // Dynamic imports, require(), and React.lazy(() => import('...'))
    sourceFile.forEachDescendant((node) => {
      if (node.getKind() !== SyntaxKind.CallExpression) return;
      const call = node.asKind(SyntaxKind.CallExpression);
      if (!call) return;

      const callee = call.getExpression().getText();

      // import('x') / require('x')
      if (callee === 'import' || callee === 'require') {
        const arg = call.getArguments()[0];
        if (arg && Node.isStringLiteral(arg)) {
          pushResolved(arg.getLiteralValue(), [], {
            isDefault: callee === 'require',
            isDynamic: callee === 'import',
            isTypeOnly: false,
          });
        }
        return;
      }

      // require.context('./dir', true, /\.tsx?$/) — treat directory as a soft edge to matching files later via static string only
      if (callee === 'require.context') {
        const arg = call.getArguments()[0];
        if (arg && Node.isStringLiteral(arg)) {
          pushResolved(arg.getLiteralValue(), ['*'], {
            isDefault: false,
            isDynamic: true,
            isTypeOnly: false,
          });
        }
        return;
      }

      // React.lazy(() => import('./X'))
      if (callee === 'lazy' || callee.endsWith('.lazy')) {
        const arg = call.getArguments()[0];
        if (!arg) return;
        arg.forEachDescendant((inner) => {
          if (inner.getKind() !== SyntaxKind.CallExpression) return;
          const innerCall = inner.asKind(SyntaxKind.CallExpression);
          if (innerCall?.getExpression().getText() !== 'import') return;
          const importArg = innerCall.getArguments()[0];
          if (importArg && Node.isStringLiteral(importArg)) {
            pushResolved(importArg.getLiteralValue(), [], {
              isDefault: false,
              isDynamic: true,
              isTypeOnly: false,
            });
          }
        });
      }
    });

    return imports;
  }

  private extractExports(sourceFile: SourceFile): string[] {
    const exports: string[] = [];

    for (const [name] of sourceFile.getExportedDeclarations()) {
      exports.push(name || 'default');
    }

    const defaultExport = sourceFile.getDefaultExportSymbol();
    if (defaultExport) exports.push('default');

    return [...new Set(exports.filter(Boolean))];
  }

  private extractHooks(sourceFile: SourceFile): HookInfo[] {
    const hooks: HookInfo[] = [];
    const seen = new Set<string>();

    sourceFile.forEachDescendant((node) => {
      if (node.getKind() === SyntaxKind.CallExpression) {
        const call = node.asKind(SyntaxKind.CallExpression);
        const expr = call?.getExpression();
        if (!expr) return;

        const name = expr.getText();
        if (!name.startsWith('use')) return;
        if (seen.has(name)) return;
        seen.add(name);

        hooks.push({
          name,
          isCustom: !REACT_HOOKS.has(name),
          calls: [],
          line: node.getStartLineNumber(),
        });
      }
    });

    return hooks;
  }

  private extractContexts(sourceFile: SourceFile): ContextInfo[] {
    const contexts: ContextInfo[] = [];

    sourceFile.forEachDescendant((node) => {
      if (node.getKind() === SyntaxKind.VariableDeclaration) {
        const decl = node.asKind(SyntaxKind.VariableDeclaration);
        const init = decl?.getInitializer();
        if (init?.getText().includes('createContext')) {
          const name = decl!.getName();
          contexts.push({ name, consumers: [] });
        }
      }
    });

    // JSX Provider usage
    sourceFile.forEachDescendant((node) => {
      if (node.getKind() === SyntaxKind.JsxOpeningElement || node.getKind() === SyntaxKind.JsxSelfClosingElement) {
        const tag = node.getFirstChildByKind(SyntaxKind.Identifier)?.getText() ?? '';
        if (tag.endsWith('Provider')) {
          const existing = contexts.find((c) => tag.includes(c.name.replace('Context', '')));
          if (!existing) {
            contexts.push({ name: tag, providerName: tag, consumers: [] });
          }
        }
      }
    });

    return contexts;
  }

  private extractComponents(sourceFile: SourceFile): string[] {
    const components: string[] = [];

    // Function components
    for (const fn of sourceFile.getFunctions()) {
      const name = fn.getName();
      if (name && /^[A-Z]/.test(name)) components.push(name);
    }

    // Arrow function components
    for (const stmt of sourceFile.getVariableStatements()) {
      for (const decl of stmt.getDeclarations()) {
        const name = decl.getName();
        if (/^[A-Z]/.test(name)) {
          const init = decl.getInitializer();
          if (init && (init.getKind() === SyntaxKind.ArrowFunction || init.getKind() === SyntaxKind.FunctionExpression)) {
            components.push(name);
          }
        }
      }
    }

    return components;
  }

  private detectStateLibraries(imports: ImportInfo[]): StateLibrary[] {
    const libs = new Set<StateLibrary>();
    for (const imp of imports) {
      const lib = STATE_LIB_IMPORTS[imp.source];
      if (lib) libs.add(lib);
      if (imp.source.includes('react-query') || imp.source.includes('@tanstack')) {
        libs.add('tanstack-query');
      }
    }
    return [...libs];
  }
}

export function resolveImport(source: string, fromFile: string, config: ProjectConfig): string | undefined {
  if (!source.startsWith('.') && !source.startsWith('/')) {
    // Check path aliases before treating as bare npm import
    for (const [alias, target] of Object.entries(config.aliases)) {
      if (!matchesPathAlias(source, alias)) continue;
      const rest = source === alias
        ? ''
        : source.slice(alias.endsWith('/') ? alias.length : alias.length + 1);
      return tryResolve(path.join(target, rest), config.root);
    }
    return undefined;
  }

  const base = path.resolve(path.dirname(fromFile), source);
  return tryResolve(base, config.root);
}

/** True for `@/…`, `@app/…` aliases — not real npm packages. */
export function matchesPathAlias(source: string, alias: string): boolean {
  if (!alias) return false;
  if (source === alias) return true;
  if (alias.endsWith('/')) return source.startsWith(alias);
  return source.startsWith(`${alias}/`);
}

export function isNpmPackageImport(
  source: string,
  aliases: Record<string, string> = {},
): boolean {
  if (!source || source.startsWith('.') || source.startsWith('/')) return false;
  for (const alias of Object.keys(aliases)) {
    if (matchesPathAlias(source, alias)) return false;
  }
  // Bare `@/` without configured alias is still a path-style import
  if (source === '@' || source.startsWith('@/')) return false;
  return true;
}

/**
 * npm package name from an import specifier.
 * Scoped: `@scope/name`. Unscoped: first segment. Aliases → null.
 */
export function getPackageName(
  source: string,
  aliases: Record<string, string> = {},
): string | null {
  if (!isNpmPackageImport(source, aliases)) return null;
  if (source.startsWith('@')) {
    const parts = source.split('/');
    if (parts.length < 2 || !parts[1]) return null;
    return `${parts[0]}/${parts[1]}`;
  }
  const name = source.split('/')[0];
  return name || null;
}

/** Primary resolve target plus Metro/Expo platform siblings (*.ios, *.web, …). */
export function resolveImportWithPlatforms(
  source: string,
  fromFile: string,
  config: ProjectConfig,
): string[] {
  const primary = resolveImport(source, fromFile, config);
  if (!primary) return [];
  return expandPlatformVariantsOnDisk(primary);
}

function tryResolve(base: string, _root: string): string | undefined {
  return tryResolveWithPlatforms(base);
}

export function toFileId(filePath: string): string {
  return `file:${filePath}`;
}

function inferLayer(
  relativePath: string,
  isScreen: boolean,
  isProvider: boolean,
  isHook: boolean,
  stateLibraries: StateLibrary[],
): ArchitectureLayer {
  const lower = relativePath.toLowerCase();

  if (lower.includes('/assets/') || lower.includes('/images/') || lower.includes('/fonts/')) return 'assets';
  if (lower.includes('/navigation/') || lower.includes('/navigators/') || lower.includes('/routes/')) return 'navigation';
  if (isScreen || lower.includes('/screens/') || lower.includes('/components/') || lower.includes('/ui/')) return 'presentation';
  if (isProvider || stateLibraries.length > 0 || lower.includes('/store/') || lower.includes('/context/')) return 'state';
  if (lower.includes('/api/') || lower.includes('/services/') || lower.includes('/network/')) return 'networking';
  if (lower.includes('/storage/') || lower.includes('/cache/') || lower.includes('/mmkv/')) return 'storage';
  if (lower.includes('/hooks/') || isHook) return 'business';
  if (lower.includes('/utils/') || lower.includes('/helpers/') || lower.includes('/lib/')) return 'utilities';

  return 'unknown';
}

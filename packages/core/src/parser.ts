import path from 'node:path';
import fs from 'node:fs';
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
    try {
      let sourceFile = this.project.getSourceFile(filePath);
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
    }
  }

  private extractImports(sourceFile: SourceFile, filePath: string): ImportInfo[] {
    const imports: ImportInfo[] = [];

    for (const decl of sourceFile.getImportDeclarations()) {
      const source = decl.getModuleSpecifierValue();
      const specifiers = decl.getNamedImports().map((n) => n.getName());
      const defaultImport = decl.getDefaultImport()?.getText();
      if (defaultImport) specifiers.unshift(defaultImport);

      imports.push({
        source,
        specifiers,
        isDefault: !!defaultImport,
        isDynamic: false,
        resolvedPath: resolveImport(source, filePath, this.config),
        isPackage: !source.startsWith('.') && !source.startsWith('/'),
      });
    }

    // Dynamic imports
    sourceFile.forEachDescendant((node) => {
      if (node.getKind() === SyntaxKind.CallExpression) {
        const call = node.asKind(SyntaxKind.CallExpression);
        if (call?.getExpression().getText() === 'import') {
          const arg = call.getArguments()[0];
          if (arg && Node.isStringLiteral(arg)) {
            const source = arg.getLiteralValue();
            imports.push({
              source,
              specifiers: [],
              isDefault: false,
              isDynamic: true,
              resolvedPath: resolveImport(source, filePath, this.config),
              isPackage: !source.startsWith('.'),
            });
          }
        }
      }

      // require()
      if (node.getKind() === SyntaxKind.CallExpression) {
        const call = node.asKind(SyntaxKind.CallExpression);
        if (call?.getExpression().getText() === 'require') {
          const arg = call.getArguments()[0];
          if (arg && Node.isStringLiteral(arg)) {
            const source = arg.getLiteralValue();
            imports.push({
              source,
              specifiers: [],
              isDefault: true,
              isDynamic: false,
              resolvedPath: resolveImport(source, filePath, this.config),
              isPackage: !source.startsWith('.'),
            });
          }
        }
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
    // Check aliases
    for (const [alias, target] of Object.entries(config.aliases)) {
      if (source.startsWith(alias) || source.startsWith(`@${alias}`)) {
        const rest = source.replace(new RegExp(`^@?${alias.replace('/', '\\/')}`), '');
        return tryResolve(path.join(target, rest), config.root);
      }
      if (source === alias || source.startsWith(`${alias}/`)) {
        return tryResolve(path.join(target, source.slice(alias.length)), config.root);
      }
    }
    return undefined;
  }

  const base = path.resolve(path.dirname(fromFile), source);
  return tryResolve(base, config.root);
}

function tryResolve(base: string, root: string): string | undefined {
  const extensions = ['', '.tsx', '.ts', '.jsx', '.js', '/index.tsx', '/index.ts', '/index.jsx', '/index.js'];
  for (const ext of extensions) {
    const candidate = base + ext;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return undefined;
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

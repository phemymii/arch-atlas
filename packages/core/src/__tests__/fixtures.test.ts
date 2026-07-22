import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import {
  scanProject,
  getImpactTree,
  detectDeadCode,
  discoverProject,
  getPackageName,
  isNpmPackageImport,
  createIgnoreMatcher,
  DEFAULT_IGNORE_PATTERNS,
} from '../index.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../fixtures');

describe('path aliases vs packages', () => {
  it('does not treat @/ imports as npm packages', () => {
    const aliases = { '@': '/src', '@/': '/src' };
    assert.equal(isNpmPackageImport('@/components/Button', aliases), false);
    assert.equal(getPackageName('@/components/Button', aliases), null);
    assert.equal(getPackageName('@', aliases), null);

    assert.equal(isNpmPackageImport('@react-native/async-storage', aliases), true);
    assert.equal(getPackageName('@react-native/async-storage', aliases), '@react-native/async-storage');
    assert.equal(getPackageName('react-native', aliases), 'react-native');
  });
});

describe('secret ignore defaults', () => {
  it('ignores env and credential files but keeps .env.example', () => {
    const ignore = createIgnoreMatcher(DEFAULT_IGNORE_PATTERNS);
    assert.equal(ignore.ignores('.env'), true);
    assert.equal(ignore.ignores('.env.local'), true);
    assert.equal(ignore.ignores('app/.env.production'), true);
    assert.equal(ignore.ignores('secrets/token.ts'), true);
    assert.equal(ignore.ignores('google-credentials.json'), true);
    assert.equal(ignore.ignores('.env.example'), false);
    assert.equal(ignore.ignores('src/Button.tsx'), false);
  });
});

describe('expo-router fixture', () => {
  it('keeps barrel + platform siblings live and explains orphans', async () => {
    const root = path.join(fixtures, 'expo-router');
    const graph = await scanProject({ root });

    assert.equal(graph.config.type, 'expo-router');

    const orphan = graph.deadCode.find((d) => d.path.endsWith('Orphan.tsx'));
    assert.ok(orphan, 'Orphan.tsx should be dead');
    assert.ok(orphan.explanation?.checks?.length);
    assert.ok(orphan.explanation.checks.every((c) => c.ok === false));

    const buttonDead = graph.deadCode.find((d) => d.path.includes('Button'));
    assert.equal(buttonDead, undefined, 'Button / Button.ios should not be dead');

    const ios = graph.files.find((f) => f.relativePath.endsWith('Button.ios.tsx'));
    assert.ok(ios);
  });
});

describe('nextjs fixture', () => {
  it('follows React.lazy, marks middleware as entry, ignores type-only edges', async () => {
    const root = path.join(fixtures, 'nextjs');
    const graph = await scanProject({ root });

    assert.equal(graph.config.type, 'nextjs');
    assert.ok(
      graph.config.entryPoints.some((e) => e.endsWith('middleware.ts')),
      'middleware should be an entry',
    );

    const heavyDead = graph.deadCode.find((d) => d.path.endsWith('Heavy.tsx'));
    assert.equal(heavyDead, undefined, 'lazy()-imported Heavy should be reachable');

    const typesOnly = graph.deadCode.find((d) => d.path.endsWith('TypesOnly.tsx'));
    assert.ok(typesOnly, 'TypesOnly.tsx should be unused');

    const typeEdge = graph.edges.find(
      (e) =>
        e.source.includes('TypesOnly') &&
        e.target.includes('Widget') &&
        (e.kind === 'import' || e.kind === 'dynamic'),
    );
    assert.equal(typeEdge, undefined, 'type-only import must not create runtime edge');
  });
});

describe('rn-cli fixture', () => {
  it('uses package.json main and keeps platform siblings', async () => {
    const root = path.join(fixtures, 'rn-cli');
    const config = discoverProject(root);
    assert.ok(config.entryPoints.some((e) => e.endsWith('index.js')));

    const graph = await scanProject({ root });
    const sharedDead = graph.deadCode.find((d) => d.path.includes('Shared'));
    assert.equal(sharedDead, undefined);

    const shared = graph.files.find((f) => f.relativePath === 'Shared.tsx');
    assert.ok(shared);
    const impact = getImpactTree(graph, shared!.id, 3);
    assert.ok(impact);
    assert.ok((impact!.totalDependents ?? 0) >= 1);
  });
});

describe('monorepo fixture', () => {
  it('flags deep cross-package imports', async () => {
    const root = path.join(fixtures, 'monorepo');
    const graph = await scanProject({ root });

    assert.ok(graph.packageBoundaries.packages.length >= 2);
    assert.ok(
      graph.packageBoundaries.deepImports.length >= 1,
      'deep import apps/mobile → packages/ui/src/Button expected',
    );
  });
});

describe('dead-code explainability unit', () => {
  it('returns structured checks', () => {
    const items = detectDeadCode(
      [
        {
          id: 'file:/tmp/Orphan.tsx',
          path: '/tmp/Orphan.tsx',
          relativePath: 'Orphan.tsx',
          exports: ['Orphan'],
          imports: [],
          hooks: [],
          contexts: [],
          components: ['Orphan'],
          isScreen: false,
          isProvider: false,
          isHook: false,
          isNavigator: false,
          stateLibraries: [],
          layer: 'presentation',
          lineCount: 4,
          incomingCount: 0,
          outgoingCount: 0,
        },
      ],
      ['/tmp/App.tsx'],
      'unknown',
    );
    assert.equal(items.length, 1);
    assert.equal(items[0].explanation.checks.length, 5);
  });
});

#!/usr/bin/env node

import path from 'node:path';
import { Command } from 'commander';
import chalk from 'chalk';
import ora from 'ora';
import { scanProject, type ArchitectureGraph, type ScanProgress } from '@arch-atlas/core';
import { startServer } from '@arch-atlas/server';
import { formatScanSummary } from './summary.js';

const program = new Command();

program
  .name('arch-atlas')
  .description('Interactive architecture explorer for React, Next.js, and React Native codebases')
  .version('0.2.1')
  .option('-p, --project <path>', 'Project root directory', process.cwd())
  .option('--pull <target>', 'Pull a file/folder and its dependency chain into the graph')
  .option('--port <number>', 'Server port', '4578')
  .option('--no-open', 'Do not open browser automatically')
  .option('--no-watch', 'Disable filesystem watching')
  .option('--scan-only', 'Scan project and print stats without starting server')
  .option('--json', 'With --scan-only, print machine-readable JSON summary')
  .option('--fail-on-circular', 'Exit 1 if circular dependencies are found (CI)')
  .option('--max-dead-code <n>', 'Exit 1 if unused files exceed this count (CI)', parseInt)
  .action(async (options) => {
    const projectRoot = path.resolve(options.project);
    const port = parseInt(options.port, 10);
    const ciMode = Boolean(options.failOnCircular || options.maxDeadCode !== undefined);

    if (!options.json) {
      console.log('');
      console.log(chalk.bold.magenta('  Arch Atlas'), chalk.gray('— Architecture Explorer'));
      console.log(chalk.gray(`  Project: ${projectRoot}`));
      if (options.pull) {
        console.log(chalk.gray(`  Pull: ${options.pull}`));
      }
      console.log('');
    }

    if (options.scanOnly || ciMode) {
      const spinner = options.json ? null : ora('Scanning project...').start();
      try {
        const graph = await scanProject({ root: projectRoot, pull: options.pull }, (progress: ScanProgress) => {
          if (spinner) spinner.text = progress.message;
        });
        spinner?.succeed(`Scanned in ${graph.stats.scanDurationMs}ms`);

        if (options.json) {
          console.log(JSON.stringify(buildCiReport(graph, options), null, 2));
        } else {
          console.log('');
          console.log(chalk.bold('  Summary'));
          for (const line of formatScanSummary(graph)) {
            console.log(line);
          }
          console.log('');
        }

        const exitCode = evaluateCiGates(graph, options);
        if (exitCode !== 0 && !options.json) {
          printCiFailures(graph, options);
        }
        process.exit(exitCode);
      } catch (err) {
        spinner?.fail('Scan failed');
        console.error(chalk.red(err instanceof Error ? err.message : String(err)));
        process.exit(1);
      }
      return;
    }

    const spinner = ora('Starting architecture explorer...').start();

    try {
      const server = await startServer({
        projectRoot,
        port,
        pull: options.pull,
        openBrowser: options.open !== false,
        watch: options.watch !== false,
        onScanProgress: (progress: ScanProgress) => {
          spinner.text = progress.message;
        },
      });

      const graph = await server.whenReady();
      spinner.succeed(
        `Ready in ${graph.stats.scanDurationMs}ms — ${chalk.cyan.underline(server.url)}`,
      );
      console.log('');
      console.log(chalk.bold('  Summary'));
      for (const line of formatScanSummary(graph)) {
        console.log(line);
      }
      console.log('');
      console.log(chalk.gray('  Press Ctrl+C to stop'));
      console.log('');

      process.on('SIGINT', async () => {
        console.log('\n' + chalk.gray('Shutting down...'));
        await server.close();
        process.exit(0);
      });
    } catch (err) {
      spinner.fail('Failed to start');
      console.error(chalk.red(err instanceof Error ? err.message : String(err)));
      process.exit(1);
    }
  });

function buildCiReport(
  graph: ArchitectureGraph,
  options: { failOnCircular?: boolean; maxDeadCode?: number },
) {
  return {
    project: graph.config.name,
    type: graph.config.type,
    stats: graph.stats,
    deadCode: graph.deadCode.length,
    circular: graph.circularDependencies.length,
    packageBoundaries: {
      packages: graph.packageBoundaries.packages.length,
      crossPackageEdges: graph.packageBoundaries.edges.length,
      deepImports: graph.packageBoundaries.deepImports.length,
    },
    gates: {
      failOnCircular: Boolean(options.failOnCircular),
      maxDeadCode: options.maxDeadCode ?? null,
      passed: evaluateCiGates(graph, options) === 0,
    },
  };
}

function evaluateCiGates(
  graph: ArchitectureGraph,
  options: { failOnCircular?: boolean; maxDeadCode?: number },
): number {
  if (options.failOnCircular && graph.circularDependencies.length > 0) return 1;
  if (options.maxDeadCode !== undefined && graph.deadCode.length > options.maxDeadCode) return 1;
  return 0;
}

function printCiFailures(
  graph: ArchitectureGraph,
  options: { failOnCircular?: boolean; maxDeadCode?: number },
): void {
  console.error(chalk.red.bold('  CI checks failed'));
  if (options.failOnCircular && graph.circularDependencies.length > 0) {
    console.error(chalk.red(`  • Circular dependencies: ${graph.circularDependencies.length}`));
  }
  if (options.maxDeadCode !== undefined && graph.deadCode.length > options.maxDeadCode) {
    console.error(
      chalk.red(
        `  • Dead code: ${graph.deadCode.length} (max allowed ${options.maxDeadCode})`,
      ),
    );
  }
  console.error('');
}

program.parse();

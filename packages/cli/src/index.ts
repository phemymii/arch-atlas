#!/usr/bin/env node

import path from 'node:path';
import { Command } from 'commander';
import chalk from 'chalk';
import ora from 'ora';
import { scanProject, type ScanProgress } from '@arch-atlas/core';
import { startServer } from '@arch-atlas/server';

const program = new Command();

program
  .name('arch-atlas')
  .description('Interactive architecture explorer for React, Next.js, and React Native codebases')
  .version('0.1.0')
  .option('-p, --project <path>', 'Project root directory', process.cwd())
  .option('--port <number>', 'Server port', '4578')
  .option('--no-open', 'Do not open browser automatically')
  .option('--no-watch', 'Disable filesystem watching')
  .option('--scan-only', 'Scan project and print stats without starting server')
  .action(async (options) => {
    const projectRoot = path.resolve(options.project);
    const port = parseInt(options.port, 10);

    console.log('');
    console.log(chalk.bold.magenta('  Arch Atlas'), chalk.gray('— Architecture Explorer'));
    console.log(chalk.gray(`  Project: ${projectRoot}`));
    console.log('');

    if (options.scanOnly) {
      const spinner = ora('Scanning project...').start();
      try {
        const graph = await scanProject({ root: projectRoot }, (progress: ScanProgress) => {
          spinner.text = progress.message;
        });
        spinner.succeed(`Scanned in ${graph.stats.scanDurationMs}ms`);
        console.log('');
        console.log(chalk.bold('  Stats:'));
        console.log(`  ${chalk.cyan('Files:')}      ${graph.stats.totalFiles}`);
        console.log(`  ${chalk.cyan('Components:')} ${graph.stats.totalComponents}`);
        console.log(`  ${chalk.cyan('Screens:')}    ${graph.stats.totalScreens}`);
        console.log(`  ${chalk.cyan('Hooks:')}      ${graph.stats.totalHooks}`);
        console.log(`  ${chalk.cyan('Packages:')}   ${graph.stats.totalPackages}`);
        console.log(`  ${chalk.cyan('Dead code:')}  ${graph.deadCode.length}`);
        console.log(`  ${chalk.cyan('Circular:')}   ${graph.circularDependencies.length}`);
        console.log('');
      } catch (err) {
        spinner.fail('Scan failed');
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
        openBrowser: options.open !== false,
        watch: options.watch !== false,
      });

      spinner.succeed(`Explorer running at ${chalk.cyan.underline(server.url)}`);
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

program.parse();

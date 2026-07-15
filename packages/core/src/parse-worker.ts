import { parentPort, workerData } from 'node:worker_threads';
import { FileParser } from './parser.js';
import type { FileAnalysis, ProjectConfig } from './types.js';

interface WorkerPayload {
  config: ProjectConfig;
  filePaths: string[];
}

const { config, filePaths } = workerData as WorkerPayload;
const parser = new FileParser(config);
const results: FileAnalysis[] = [];

for (const filePath of filePaths) {
  const analysis = parser.parseFile(filePath);
  if (analysis) results.push(analysis);
}

parentPort?.postMessage(results);

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { isStale, parseUrlList, probeUrl } from './probe.ts';
import type { ProbeOptions } from './probe.ts';
import { formatJson, formatTable } from './report.ts';

export type CliOptions = {
  file: string;
  method: 'HEAD' | 'GET';
  timeoutMs: number;
  concurrency: number;
  json: boolean;
  failOnStale: boolean;
};

export class UsageError extends Error {}

const USAGE = [
  'usage: cacheprobe <urls.txt|-> [options]',
  '',
  '  --method HEAD|GET    request method (default: HEAD)',
  '  --timeout <ms>       per-request timeout (default: 8000)',
  '  --concurrency <n>    in-flight requests (default: 4)',
  '  --json               print json records',
  '  --fail-on-stale      exit 3 when a response is stale',
].join('\n');

function takeValue(argv: string[], index: number, flag: string): string {
  const value = argv[index];
  if (value === undefined || value.startsWith('-')) throw new UsageError(`missing value for ${flag}`);
  return value;
}

function takeNumber(argv: string[], index: number, flag: string): number {
  const value = takeValue(argv, index, flag);
  const parsed = Number.parseInt(value, 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new UsageError(`invalid value for ${flag}: ${value}`);
  return parsed;
}

export function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    file: '',
    method: 'HEAD',
    timeoutMs: 8000,
    concurrency: 4,
    json: false,
    failOnStale: false,
  };
  const positional: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--json') options.json = true;
    else if (arg === '--fail-on-stale') options.failOnStale = true;
    else if (arg === '--help' || arg === '-h') throw new UsageError(USAGE);
    else if (arg === '--method') {
      const method = takeValue(argv, ++index, '--method').toUpperCase();
      if (method !== 'HEAD' && method !== 'GET') throw new UsageError(`unsupported method: ${method}`);
      options.method = method;
    } else if (arg === '--timeout') options.timeoutMs = takeNumber(argv, ++index, '--timeout');
    else if (arg === '--concurrency') options.concurrency = takeNumber(argv, ++index, '--concurrency');
    else if (arg.startsWith('-')) throw new UsageError(`unknown flag: ${arg}`);
    else positional.push(arg);
  }
  if (positional.length !== 1) throw new UsageError(USAGE);
  options.file = positional[0];
  return options;
}

async function runPool<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const lanes = Math.min(limit, items.length);
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      while (cursor < items.length) {
        const index = cursor;
        cursor += 1;
        results[index] = await worker(items[index]);
      }
    }),
  );
  return results;
}

export async function main(argv: string[]): Promise<number> {
  let options: CliOptions;
  try {
    options = parseArgs(argv);
  } catch (error) {
    if (error instanceof UsageError) {
      process.stderr.write(`${error.message}\n`);
      return 2;
    }
    throw error;
  }

  let urls: string[];
  try {
    const text = readFileSync(options.file === '-' ? 0 : options.file, 'utf8');
    urls = parseUrlList(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`cannot read url list: ${message}\n`);
    return 2;
  }
  if (urls.length === 0) {
    process.stderr.write('url list is empty\n');
    return 2;
  }

  const probeOptions: ProbeOptions = {
    method: options.method,
    timeoutMs: options.timeoutMs,
    userAgent: 'cacheprobe/0.1 (+https://github.com/ben4d0/cacheprobe-cli)',
  };
  const records = await runPool(urls, options.concurrency, (url) => probeUrl(url, probeOptions));
  process.stdout.write(`${options.json ? formatJson(records) : formatTable(records)}\n`);
  if (records.some((record) => record.error !== null)) return 1;
  if (options.failOnStale && records.some(isStale)) return 3;
  return 0;
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  process.exitCode = await main(process.argv.slice(2));
}

import type { CacheRecord } from './probe.ts';
import { isStale } from './probe.ts';

const HEADERS = ['URL', 'STATUS', 'FRESH', 'SOURCE', 'AGE', 'VALIDATOR'] as const;

function rowFor(record: CacheRecord): string[] {
  const status = record.error === null ? String(record.status) : 'ERR';
  const freshness = record.freshness === null ? '-' : `${record.freshness}s`;
  const age = record.age === null ? '-' : `${record.age}s`;
  const validator = record.error ?? record.etag ?? record.lastModified ?? '-';
  return [record.url, status, freshness, record.freshnessSource, age, validator];
}

export function formatTable(records: CacheRecord[]): string {
  const rows = records.map(rowFor);
  const widths = HEADERS.map((header, index) =>
    rows.reduce((width, row) => Math.max(width, row[index].length), header.length),
  );
  const render = (row: readonly string[]): string =>
    row.map((value, index) => value.padEnd(widths[index])).join('  ').trimEnd();
  return [render(HEADERS), ...rows.map(render)].join('\n');
}

export function summarize(records: CacheRecord[]): { probed: number; failed: number; stale: number } {
  return {
    probed: records.length,
    failed: records.filter((record) => record.error !== null).length,
    stale: records.filter(isStale).length,
  };
}

export function formatJson(records: CacheRecord[]): string {
  return JSON.stringify({ ...summarize(records), records }, null, 2);
}

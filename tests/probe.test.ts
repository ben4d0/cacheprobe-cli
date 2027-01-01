import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import {
  computeFreshness,
  isStale,
  parseCacheControl,
  parseSeconds,
  parseUrlList,
  probeUrl,
} from '../src/probe.ts';
import type { CacheRecord } from '../src/probe.ts';
import { UsageError, parseArgs } from '../src/cli.ts';
import { formatJson, formatTable, summarize } from '../src/report.ts';

test('parseCacheControl splits directives and strips quotes', () => {
  const directives = parseCacheControl('public, max-age=600, s-maxage="120"');
  assert.equal(directives.get('public'), null);
  assert.equal(directives.get('max-age'), '600');
  assert.equal(directives.get('s-maxage'), '120');
  assert.equal(parseCacheControl(null).size, 0);
});

test('parseSeconds rejects non numeric values', () => {
  assert.equal(parseSeconds('42'), 42);
  assert.equal(parseSeconds('-1'), null);
  assert.equal(parseSeconds('12.5'), null);
  assert.equal(parseSeconds(null), null);
});

test('computeFreshness prefers s-maxage over max-age', () => {
  assert.deepEqual(computeFreshness('max-age=60, s-maxage=30', null, null), { seconds: 30, source: 's-maxage' });
});

test('computeFreshness falls back to expires against date', () => {
  const result = computeFreshness(null, 'Wed, 21 Oct 2015 07:30:00 GMT', 'Wed, 21 Oct 2015 07:28:00 GMT');
  assert.deepEqual(result, { seconds: 120, source: 'expires' });
  assert.deepEqual(computeFreshness(null, null, null), { seconds: null, source: 'none' });
});

test('parseUrlList skips comments and blank lines', () => {
  const text = '# edge assets\n\nhttps://a.test/one.js\n  https://a.test/two.css  \n';
  assert.deepEqual(parseUrlList(text), ['https://a.test/one.js', 'https://a.test/two.css']);
  assert.throws(() => parseUrlList('ftp://a.test/file'), /unsupported url/);
});

test('parseArgs normalises flags and rejects bad input', () => {
  const options = parseArgs(['urls.txt', '--method', 'get', '--concurrency', '2', '--json']);
  assert.equal(options.file, 'urls.txt');
  assert.equal(options.method, 'GET');
  assert.equal(options.concurrency, 2);
  assert.equal(options.json, true);
  assert.equal(options.failOnStale, false);
  assert.throws(() => parseArgs(['urls.txt', '--nope']), UsageError);
  assert.throws(() => parseArgs(['urls.txt', '--timeout', '0']), UsageError);
  assert.throws(() => parseArgs([]), UsageError);
});

test('probeUrl reads cache headers from a live response', async () => {
  const server = createServer((request, response) => {
    response.writeHead(200, {
      'cache-control': 'max-age=600, public',
      etag: '"a1b2c3"',
      age: '12',
      vary: 'accept-encoding',
    });
    response.end(request.method === 'HEAD' ? undefined : 'ok');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    const record = await probeUrl(`http://127.0.0.1:${port}/app.js`, {
      method: 'HEAD',
      timeoutMs: 2000,
      userAgent: 'cacheprobe-test',
    });
    assert.equal(record.status, 200);
    assert.equal(record.maxAge, 600);
    assert.equal(record.etag, '"a1b2c3"');
    assert.equal(record.age, 12);
    assert.equal(record.vary, 'accept-encoding');
    assert.equal(record.error, null);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});

test('probeUrl records failures instead of throwing', async () => {
  const record = await probeUrl('http://127.0.0.1:1/nope', {
    method: 'HEAD',
    timeoutMs: 500,
    userAgent: 'cacheprobe-test',
  });
  assert.equal(record.status, 0);
  assert.notEqual(record.error, null);
});

function sample(overrides: Partial<CacheRecord>): CacheRecord {
  return {
    url: 'https://a.test/app.js',
    status: 200,
    cacheControl: 'max-age=60',
    maxAge: 60,
    sMaxAge: null,
    age: 10,
    freshness: 60,
    freshnessSource: 'max-age',
    etag: '"x"',
    lastModified: null,
    expires: null,
    vary: null,
    location: null,
    error: null,
    ...overrides,
  };
}

test('isStale compares age against freshness', () => {
  assert.equal(isStale(sample({})), false);
  assert.equal(isStale(sample({ age: 60 })), true);
  assert.equal(isStale(sample({ age: null, freshness: null })), false);
});

test('report renders a table and a json summary', () => {
  const records = [sample({}), sample({ url: 'https://a.test/old.css', age: 90, status: 404 })];
  const table = formatTable(records);
  assert.match(table.split('\n')[0], /^URL\s+STATUS/);
  assert.equal(table.split('\n').length, 3);
  assert.deepEqual(summarize(records), { probed: 2, failed: 0, stale: 1 });
  const payload = JSON.parse(formatJson(records)) as { stale: number };
  assert.equal(payload.stale, 1);
});

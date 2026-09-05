export type CacheRecord = {
  url: string;
  status: number;
  cacheControl: string | null;
  maxAge: number | null;
  sMaxAge: number | null;
  age: number | null;
  freshness: number | null;
  freshnessSource: string;
  etag: string | null;
  lastModified: string | null;
  expires: string | null;
  vary: string | null;
  location: string | null;
  error: string | null;
};

export type ProbeOptions = {
  method: 'HEAD' | 'GET';
  timeoutMs: number;
  userAgent: string;
};

export function parseCacheControl(value: string | null): Map<string, string | null> {
  const directives = new Map<string, string | null>();
  if (value === null) return directives;
  for (const chunk of value.split(',')) {
    const part = chunk.trim();
    if (part.length === 0) continue;
    const separator = part.indexOf('=');
    if (separator === -1) {
      directives.set(part.toLowerCase(), null);
      continue;
    }
    const name = part.slice(0, separator).trim().toLowerCase();
    const raw = part.slice(separator + 1).trim().replace(/^"(.*)"$/, '$1');
    directives.set(name, raw);
  }
  return directives;
}

export function parseSeconds(value: string | null): number | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function computeFreshness(
  cacheControl: string | null,
  expires: string | null,
  date: string | null,
): { seconds: number | null; source: string } {
  const directives = parseCacheControl(cacheControl);
  const shared = parseSeconds(directives.get('s-maxage') ?? null);
  if (shared !== null) return { seconds: shared, source: 's-maxage' };
  const maxAge = parseSeconds(directives.get('max-age') ?? null);
  if (maxAge !== null) return { seconds: maxAge, source: 'max-age' };
  if (expires !== null) {
    const expiresAt = Date.parse(expires);
    const issuedAt = date === null ? Date.now() : Date.parse(date);
    if (!Number.isNaN(expiresAt) && !Number.isNaN(issuedAt)) {
      return { seconds: Math.max(0, Math.round((expiresAt - issuedAt) / 1000)), source: 'expires' };
    }
  }
  return { seconds: null, source: 'none' };
}

export function parseUrlList(text: string): string[] {
  const urls: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) continue;
    if (!/^https?:\/\//i.test(trimmed)) throw new Error(`unsupported url: ${trimmed}`);
    urls.push(trimmed);
  }
  return urls;
}

export async function probeUrl(url: string, options: ProbeOptions): Promise<CacheRecord> {
  const base: CacheRecord = {
    url,
    status: 0,
    cacheControl: null,
    maxAge: null,
    sMaxAge: null,
    age: null,
    freshness: null,
    freshnessSource: 'none',
    etag: null,
    lastModified: null,
    expires: null,
    vary: null,
    location: null,
    error: null,
  };
  try {
    const response = await fetch(url, {
      method: options.method,
      redirect: 'manual',
      signal: AbortSignal.timeout(options.timeoutMs),
      headers: { 'user-agent': options.userAgent, accept: '*/*' },
    });
    if (options.method === 'GET') await response.arrayBuffer();
    const headers = response.headers;
    const cacheControl = headers.get('cache-control');
    const directives = parseCacheControl(cacheControl);
    const freshness = computeFreshness(cacheControl, headers.get('expires'), headers.get('date'));
    return {
      ...base,
      status: response.status,
      cacheControl,
      maxAge: parseSeconds(directives.get('max-age') ?? null),
      sMaxAge: parseSeconds(directives.get('s-maxage') ?? null),
      age: parseSeconds(headers.get('age')),
      freshness: freshness.seconds,
      freshnessSource: freshness.source,
      etag: headers.get('etag'),
      lastModified: headers.get('last-modified'),
      expires: headers.get('expires'),
      vary: headers.get('vary'),
      location: headers.get('location'),
    };
  } catch (error) {
    return { ...base, error: error instanceof Error ? error.message : String(error) };
  }
}

export function isStale(record: CacheRecord): boolean {
  if (record.freshness === null) return false;
  return (record.age ?? 0) >= record.freshness;
}

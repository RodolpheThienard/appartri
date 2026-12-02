import { describe, expect, it, vi } from 'vitest';
import { cacheKey, createApi, pruneCache, retryAfterMs, type ApiSource, type CacheEntry } from '@/lib/api';

const SOURCE: ApiSource = { name: 'test', ttlDays: 1, minIntervalMs: 100 };
const DAY = 24 * 3600 * 1000;

function setup(responses: (() => Response | Promise<Response>)[], options: { online?: boolean } = {}) {
  const cache = new Map<string, CacheEntry>();
  let clock = 1_000_000;
  const waits: number[] = [];
  const fetch = vi.fn(async () => {
    const next = responses.shift();
    if (!next) throw new Error('no more responses');
    return next();
  });
  const api = createApi({
    getCached: async (key) => cache.get(key),
    setCached: async (key, entry) => void cache.set(key, entry),
    fetch: fetch as unknown as typeof globalThis.fetch,
    now: () => clock,
    sleep: async (ms) => {
      waits.push(ms);
      clock += ms;
    },
    online: () => options.online ?? true,
  });
  return { api, cache, fetch, waits, advance: (ms: number) => (clock += ms) };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => () => new Response(JSON.stringify(body), { status, headers });
const parse = (body: unknown) => (body as { n: number }).n;

describe('API layer (CORE-03)', () => {
  it('caches answers: a second ask makes no request', async () => {
    const { api, fetch } = setup([json({ n: 1 })]);
    expect(await api.get(SOURCE, 'a', 'https://x/a', parse)).toEqual({ status: 'ok', value: 1 });
    expect(await api.get(SOURCE, 'a', 'https://x/a', parse)).toEqual({ status: 'ok', value: 1 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('makes one request when many ask at once', async () => {
    const { api, fetch } = setup([json({ n: 7 })]);
    const answers = await Promise.all([1, 2, 3].map(() => api.get(SOURCE, 'k', 'https://x/k', parse)));
    expect(answers.every((answer) => answer.status === 'ok' && answer.value === 7)).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('asks again once the answer has expired', async () => {
    const { api, fetch, advance } = setup([json({ n: 1 }), json({ n: 2 })]);
    await api.get(SOURCE, 'a', 'https://x/a', parse);
    advance(DAY + 1);
    expect(await api.get(SOURCE, 'a', 'https://x/a', parse)).toEqual({ status: 'ok', value: 2 });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('caches "no data" but not failures', async () => {
    const { api, cache } = setup([json({ n: null }), json({}, 500), json({}, 500), json({}, 500)]);
    expect(await api.get(SOURCE, 'empty', 'https://x/e', parse)).toEqual({ status: 'ok', value: null });
    expect(cache.has(cacheKey(SOURCE, 'empty'))).toBe(true);
    expect(await api.get(SOURCE, 'down', 'https://x/d', parse)).toEqual({ status: 'unavailable' });
    expect(cache.has(cacheKey(SOURCE, 'down'))).toBe(false);
  });

  it('retries busy and failing servers with backoff, honoring Retry-After', async () => {
    const { api, fetch, waits } = setup([json({}, 503), json({}, 429, { 'Retry-After': '2' }), json({ n: 3 })]);
    expect(await api.get(SOURCE, 'a', 'https://x/a', parse)).toEqual({ status: 'ok', value: 3 });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(waits).toContain(1_000);
    expect(waits).toContain(2_000);
  });

  it('does not retry a request the server refuses (4xx)', async () => {
    const { api, fetch } = setup([json({}, 400)]);
    expect(await api.get(SOURCE, 'a', 'https://x/a', parse)).toEqual({ status: 'unavailable' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('retries network errors, then gives up', async () => {
    const fail = () => Promise.reject(new TypeError('NetworkError'));
    const { api, fetch } = setup([fail, fail, fail]);
    expect(await api.get(SOURCE, 'a', 'https://x/a', parse)).toEqual({ status: 'unavailable' });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('keeps an expired answer for when the service cannot be reached', async () => {
    const { api, advance } = setup([json({ n: 1 }), json({}, 500), json({}, 500), json({}, 500)]);
    await api.get(SOURCE, 'a', 'https://x/a', parse);
    advance(DAY + 1);
    expect(await api.get(SOURCE, 'a', 'https://x/a', parse)).toEqual({ status: 'ok', value: 1, stale: true });
  });

  it('makes no request offline', async () => {
    const { api, fetch } = setup([json({ n: 1 })], { online: false });
    expect(await api.get(SOURCE, 'a', 'https://x/a', parse)).toEqual({ status: 'unavailable' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('spaces the requests to a source', async () => {
    const { api, waits } = setup([json({ n: 1 }), json({ n: 2 }), json({ n: 3 })]);
    await Promise.all(['a', 'b', 'c'].map((key) => api.get(SOURCE, key, `https://x/${key}`, parse)));
    expect(waits.filter((ms) => ms > 0)).toEqual([100, 100]);
  });

  it('reads Retry-After, capped', () => {
    expect(retryAfterMs('3')).toBe(3_000);
    expect(retryAfterMs('9999')).toBe(30_000);
    expect(retryAfterMs(null)).toBeUndefined();
    expect(retryAfterMs('soon')).toBeUndefined();
  });

  it('prunes the cache: unknown sources, long-expired answers, then the oldest', () => {
    const now = 100 * DAY;
    const cache: Record<string, CacheEntry> = {
      'test|old': { at: now - 3 * DAY, value: 1 },
      'test|recent': { at: now - DAY / 2, value: 2 },
      'test|expired-but-kept': { at: now - 1.5 * DAY, value: 3 },
      'gone|x': { at: now, value: 4 },
    };
    expect(Object.keys(pruneCache(cache, [SOURCE], 10, now)).sort()).toEqual(['test|expired-but-kept', 'test|recent']);
    expect(Object.keys(pruneCache(cache, [SOURCE], 1, now))).toEqual(['test|recent']);
  });
});

/**
 * API layer (CORE-03): every online data source the badges use (energy ratings, street geocoding…)
 * goes through `createApi(...).get`, in the background script.
 *
 * - Cache per (source, key) with a per-source lifetime; what an answer means ("no data" included)
 *   is cached, a failure is not.
 * - One request per key even when many badges ask at once (in-flight requests are shared).
 * - Pace per source: at most one request every `minIntervalMs` (public services, be gentle).
 * - Retries with backoff on network errors, timeouts (10 s), 5xx and 429 (Retry-After honored, capped).
 * - Offline-safe: no network → an expired cached answer if there is one, else `unavailable`.
 *
 * Pure apart from the injected dependencies, for unit tests.
 */

export interface ApiSource {
  /** Cache namespace ("ademe-dpe"). */
  name: string;
  /** How long an answer stays valid. */
  ttlDays: number;
  /** Minimum time between two requests to this source. */
  minIntervalMs: number;
  /** Extra attempts after a failure (default 2). */
  retries?: number;
}

/** ADEME energy ratings (DATA-02): records change slowly. */
// Name changed when the records got their estimated bill (v0.29): older answers are dropped.
export const DPE_SOURCE: ApiSource = { name: 'ademe-dpe2', ttlDays: 30, minIntervalMs: 300 };
/** Géoplateforme street geocoding (GEO-02): streets do not move. */
export const STREET_SOURCE: ApiSource = { name: 'geopf-street', ttlDays: 90, minIntervalMs: 150 };
/** IGN API Carto cadastre (DATA-03): parcels do not move. */
export const PARCEL_SOURCE: ApiSource = { name: 'ign-parcels', ttlDays: 365, minIntervalMs: 200 };
/** Etalab DVF sales of a cadastral section (DATA-03): published twice a year. */
export const DVF_SOURCE: ApiSource = { name: 'etalab-dvf', ttlDays: 30, minIntervalMs: 500 };
/** Géorisques report of a position (DATA-04). */
export const RISKS_SOURCE: ApiSource = { name: 'georisques', ttlDays: 90, minIntervalMs: 300 };
export const API_SOURCES: readonly ApiSource[] = [DPE_SOURCE, STREET_SOURCE, PARCEL_SOURCE, DVF_SOURCE, RISKS_SOURCE];

export interface CacheEntry {
  /** Epoch milliseconds. */
  at: number;
  value: unknown;
}

export type ApiResult<T> =
  /** `stale`: the answer is past its lifetime, the service could not be reached. */
  | { status: 'ok'; value: T; stale?: boolean }
  /** Service unreachable or failing, nothing cached: try again later. */
  | { status: 'unavailable' };

export interface ApiDeps {
  getCached: (key: string) => Promise<CacheEntry | undefined>;
  setCached: (key: string, entry: CacheEntry) => Promise<void>;
  fetch: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  online?: () => boolean;
}

/** Status codes worth retrying (busy or failing server). */
const RETRYABLE = (status: number) => status === 429 || status >= 500;
const BACKOFF_MS = [1_000, 4_000, 10_000];
/** A request taking longer is given up (and retried): a hung server must not hold the badges. */
export const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RETRY_AFTER_MS = 30_000;
const DAY = 24 * 3600 * 1000;

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly retryAfterMs?: number,
  ) {
    super(`HTTP ${status}`);
  }
}

/** "Retry-After: 12" or an HTTP date → milliseconds (capped), undefined when absent. */
export function retryAfterMs(header: string | null, now = Date.now()): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - now;
  return Number.isFinite(ms) && ms >= 0 ? Math.min(ms, MAX_RETRY_AFTER_MS) : undefined;
}

export const cacheKey = (source: ApiSource, key: string) => `${source.name}|${key}`;

export function isEntryFresh(entry: CacheEntry, source: ApiSource, now: number): boolean {
  return now - entry.at < source.ttlDays * DAY && entry.at <= now;
}

export function createApi(deps: ApiDeps) {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const online = deps.online ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  const inFlight = new Map<string, Promise<ApiResult<unknown>>>();
  /** Per source: when the next request may start. */
  const nextSlot = new Map<string, number>();

  /** Waits for this source's turn (requests are spaced, in the order asked). */
  const pace = async (source: ApiSource) => {
    const at = Math.max(now(), nextSlot.get(source.name) ?? 0);
    nextSlot.set(source.name, at + source.minIntervalMs);
    const wait = at - now();
    if (wait > 0) await sleep(wait);
  };

  const fetchJson = async (source: ApiSource, url: string): Promise<unknown> => {
    const retries = source.retries ?? 2;
    for (let attempt = 0; ; attempt++) {
      await pace(source);
      try {
        const response = await deps.fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
        if (!response.ok) throw new HttpError(response.status, retryAfterMs(response.headers.get('Retry-After'), now()));
        return await response.json();
      } catch (error) {
        const retryable = !(error instanceof HttpError) || RETRYABLE(error.status);
        if (!retryable || attempt >= retries) throw error;
        await sleep((error instanceof HttpError ? error.retryAfterMs : undefined) ?? BACKOFF_MS[attempt] ?? BACKOFF_MS.at(-1)!);
      }
    }
  };

  /**
   * The answer of `source` for `key`: cached, or fetched from `url` and read with `parse`
   * (which turns the response into what is kept: small, and `null` / [] for "no data").
   */
  async function get<T>(source: ApiSource, key: string, url: string, parse: (json: unknown) => T): Promise<ApiResult<T>> {
    const id = cacheKey(source, key);
    const cached = await deps.getCached(id).catch(() => undefined);
    if (cached && isEntryFresh(cached, source, now())) return { status: 'ok', value: cached.value as T };
    const stale = (): ApiResult<T> => (cached ? { status: 'ok', value: cached.value as T, stale: true } : { status: 'unavailable' });
    if (!online()) return stale();
    let request = inFlight.get(id) as Promise<ApiResult<T>> | undefined;
    if (!request) {
      request = (async (): Promise<ApiResult<T>> => {
        try {
          const value = parse(await fetchJson(source, url));
          await deps.setCached(id, { at: now(), value }).catch(() => undefined);
          return { status: 'ok', value };
        } catch {
          return stale();
        }
      })().finally(() => inFlight.delete(id));
      inFlight.set(id, request);
    }
    return request;
  }

  return { get };
}

export type Api = ReturnType<typeof createApi>;

/** Keeps a cache bounded: drops expired entries (by their source's lifetime), then the oldest. */
export function pruneCache(
  cache: Record<string, CacheEntry>,
  sources: readonly ApiSource[],
  max: number,
  now = Date.now(),
): Record<string, CacheEntry> {
  const ttl = new Map(sources.map((source) => [source.name, source]));
  const kept = Object.entries(cache).filter(([key, entry]) => {
    const source = ttl.get(key.split('|')[0]!);
    // An expired answer is still worth keeping offline, for a while (twice its lifetime).
    return source ? now - entry.at < 2 * source.ttlDays * DAY : false;
  });
  kept.sort(([, a], [, b]) => b.at - a.at);
  return Object.fromEntries(kept.slice(0, max));
}

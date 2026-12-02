/**
 * Locating listings that come without coordinates (search results).
 *
 * 1. Exact position remembered from a listing page the user already opened (`listingLocations`).
 * 2. Otherwise the district center, geocoded with the Géoplateforme (IGN), first match wins:
 *    a. "district + postcode", among points of interest (IGN "quartier") and streets of that postcode;
 *    b. "district + town", same département (the portal's postcode is sometimes wrong);
 *    c. the town / arrondissement center; d. the postcode's town.
 *
 * Geocoding runs in the background script: throttled, cached for 90 days, and network errors
 * are reported as such (not as "not found") so callers can retry.
 * Pure helpers are exported for unit tests.
 */
import { isValidLngLat, type LngLat } from './geo';
import type { Listing } from './listing';
import { placedByHand, type ListingPlacement } from './placements';
import { GEOCODING_URL } from './search';

export interface DistrictQuery {
  district?: string;
  city?: string;
  postalCode?: string;
}

export interface DistrictPoint {
  lngLat: LngLat;
  /** `district` when the district itself was found, `town` for the town / arrondissement fallback. */
  level: 'district' | 'town';
}

export const GEOCODE_CACHE_DAYS = 90;
export const MAX_REMEMBERED_LISTINGS = 1000;
const MIN_SCORE = 0.3;

type Json = Record<string, unknown>;
const asRecord = (v: unknown): Json | undefined =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Json) : undefined;

const normalize = (text: string | undefined) =>
  (text ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Cache key of a district query ("75007|gros caillou"). */
export function districtKey(query: DistrictQuery): string {
  return `${query.postalCode ?? ''}|${normalize(query.district) || normalize(query.city)}`;
}

function featurePostcodes(props: Json): string[] {
  const postcode = props.postcode;
  return Array.isArray(postcode) ? postcode.map(String) : typeof postcode === 'string' ? [postcode] : [];
}

function featurePoint(feature: unknown): LngLat | undefined {
  const coordinates = asRecord(asRecord(feature)?.geometry)?.coordinates;
  return isValidLngLat(coordinates) ? [coordinates[0], coordinates[1]] : undefined;
}

/** Département of a French postcode ("75010" → "75", "97411" → "974"). */
export function departmentOf(postalCode: string | undefined): string | undefined {
  if (!postalCode || !/^\d{5}$/.test(postalCode)) return undefined;
  return postalCode.startsWith('97') || postalCode.startsWith('98') ? postalCode.slice(0, 3) : postalCode.slice(0, 2);
}

/**
 * Best district point in a Géoplateforme `index=poi,address` response, restricted to a postcode
 * (or, failing that, to a département). An IGN "quartier" wins over streets and other places.
 */
export function pickDistrictPoint(
  json: unknown,
  filter: string | { postalCode?: string; department?: string } = {},
): LngLat | undefined {
  const { postalCode, department } = typeof filter === 'string' ? { postalCode: filter, department: undefined } : filter;
  const features = asRecord(json)?.features;
  if (!Array.isArray(features)) return undefined;
  const candidates = features.filter((feature) => {
    const props = asRecord(asRecord(feature)?.properties);
    if (!props || typeof props.score !== 'number' || props.score < MIN_SCORE) return false;
    const postcodes = featurePostcodes(props);
    if (postalCode) return postcodes.includes(postalCode);
    if (department) return postcodes.some((code) => departmentOf(code) === department);
    return true;
  });
  const isQuarter = (feature: unknown) => {
    const category = asRecord(asRecord(feature)?.properties)?.category;
    return Array.isArray(category) && category.some((c) => String(c) === 'quartier');
  };
  const best = candidates.find(isQuarter) ?? candidates[0];
  return best ? featurePoint(best) : undefined;
}

/** Town / arrondissement center in a Géoplateforme `type=municipality` response. */
export function pickTownPoint(json: unknown, postalCode?: string): LngLat | undefined {
  const features = asRecord(json)?.features;
  if (!Array.isArray(features)) return undefined;
  const match = features.find((feature) => {
    const props = asRecord(asRecord(feature)?.properties);
    return props && (!postalCode || featurePostcodes(props).includes(postalCode));
  });
  return match ? featurePoint(match) : undefined;
}

async function getJson(url: URL, fetchImpl: typeof fetch): Promise<unknown> {
  const response = await fetchImpl(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url.host}`);
  return response.json();
}

function searchUrl(params: Record<string, string>): URL {
  const url = new URL(GEOCODING_URL);
  url.search = new URLSearchParams(params).toString();
  return url;
}

/** Geocodes a district (network). Null when nothing matches; throws on network errors. */
export async function geocodeDistrict(query: DistrictQuery, fetchImpl: typeof fetch = fetch): Promise<DistrictPoint | null> {
  const district = query.district?.replace(/[-–]/g, ' ').replace(/\s+/g, ' ').trim();
  const city = query.city?.trim();
  const { postalCode } = query;
  const department = departmentOf(postalCode);

  if (district) {
    // a. District within its postcode.
    if (postalCode) {
      const json = await getJson(searchUrl({ q: `${district} ${postalCode}`, index: 'poi,address', limit: '5' }), fetchImpl);
      const point = pickDistrictPoint(json, { postalCode });
      if (point) return { lngLat: point, level: 'district' };
    }
    // b. District within its town, same département (portal postcodes are sometimes wrong).
    if (city) {
      const json = await getJson(searchUrl({ q: `${district} ${city}`, index: 'poi,address', limit: '5' }), fetchImpl);
      const point = pickDistrictPoint(json, { department });
      if (point) return { lngLat: point, level: 'district' };
    }
  }
  // c. Town / arrondissement center.
  if (city) {
    const params: Record<string, string> = { q: city, index: 'address', type: 'municipality', limit: '3' };
    if (postalCode) params.postcode = postalCode;
    const point = pickTownPoint(await getJson(searchUrl(params), fetchImpl), postalCode);
    if (point) return { lngLat: point, level: 'town' };
  }
  // d. Town of the postcode.
  if (postalCode) {
    const json = await getJson(searchUrl({ q: postalCode, index: 'address', type: 'municipality', limit: '3' }), fetchImpl);
    const point = pickTownPoint(json, postalCode);
    if (point) return { lngLat: point, level: 'town' };
  }
  return null;
}

// ---- Background locator: cache + throttling -----------------------------------------

export type LocateResult = { status: 'found'; point: DistrictPoint } | { status: 'not-found' } | { status: 'error' };

export interface LocatorDeps {
  getCached: (key: string) => Promise<DistrictPoint | null | undefined>;
  setCached: (key: string, point: DistrictPoint | null) => Promise<void>;
  geocode: (query: DistrictQuery) => Promise<DistrictPoint | null>;
  /** Simultaneous geocoding requests (be gentle with the public service). */
  maxConcurrent?: number;
}

/**
 * District locator used by the background script: cached answers first, then geocoding with
 * at most `maxConcurrent` districts at a time; one request per district even when asked twice.
 * Network errors are not cached and come back as `error` so the page can retry later.
 */
export function createDistrictLocator(deps: LocatorDeps): (query: DistrictQuery) => Promise<LocateResult> {
  const maxConcurrent = deps.maxConcurrent ?? 3;
  const inFlight = new Map<string, Promise<LocateResult>>();
  const waiting: (() => void)[] = [];
  let active = 0;

  const slot = async () => {
    if (active >= maxConcurrent) await new Promise<void>((resolve) => waiting.push(resolve));
    active++;
  };
  const release = () => {
    active--;
    waiting.shift()?.();
  };

  const run = async (key: string, query: DistrictQuery): Promise<LocateResult> => {
    await slot();
    try {
      const point = await deps.geocode(query);
      await deps.setCached(key, point);
      return point ? { status: 'found', point } : { status: 'not-found' };
    } catch {
      return { status: 'error' };
    } finally {
      release();
    }
  };

  return async (query) => {
    const key = districtKey(query);
    const cached = await deps.getCached(key);
    if (cached !== undefined) return cached ? { status: 'found', point: cached } : { status: 'not-found' };
    let request = inFlight.get(key);
    if (!request) {
      request = run(key, query).finally(() => inFlight.delete(key));
      inFlight.set(key, request);
    }
    return request;
  };
}

/** Delay before retrying a district after a network error (attempt starts at 1), or null to give up. */
export function retryDelayMs(attempt: number): number | null {
  return [5_000, 20_000, 60_000][attempt - 1] ?? null;
}

// ---- Caches (pure parts) ---------------------------------------------------------

export interface RememberedLocation {
  lngLat: LngLat;
  source: 'address' | 'area' | 'street' | 'dpe';
  /** Street or station named in the listing (`street`), address of its energy rating (`dpe`). */
  label?: string;
  /** `dpe` matched on the consumption figure: as good as an address. */
  exact?: true;
  /** Epoch milliseconds. */
  at: number;
}

/** Adds a listing's exact location to the cache, keeping the most recent ones only. */
export function rememberLocation(
  cache: Record<string, RememberedLocation>,
  id: string,
  location: NonNullable<Listing['location']>,
  now = Date.now(),
): Record<string, RememberedLocation> {
  if (location.source === 'district' || location.source === 'manual') return cache;
  const exact = location.source === 'dpe' && !location.approximate;
  const next = { ...cache, [id]: { lngLat: location.lngLat, source: location.source, ...(location.label ? { label: location.label } : {}), ...(exact ? { exact: true as const } : {}), at: now } };
  const ids = Object.keys(next);
  if (ids.length <= MAX_REMEMBERED_LISTINGS) return next;
  ids.sort((a, b) => next[a]!.at - next[b]!.at);
  for (const old of ids.slice(0, ids.length - MAX_REMEMBERED_LISTINGS)) delete next[old];
  return next;
}

/**
 * Location to score a listing with: the user's own placement first, then the page's position,
 * a remembered exact one, else the district.
 */
export function resolveListingLocation(
  listing: Listing,
  remembered: Record<string, RememberedLocation>,
  district: DistrictPoint | null | undefined,
  placements: Record<string, ListingPlacement> = {},
): Listing['location'] {
  const placed = placements[listing.id];
  // Saved without being placed: the portal and the estimates still give its position.
  if (placed && placedByHand(placed) && isValidLngLat(placed.lngLat)) return { lngLat: placed.lngLat, approximate: false, source: 'manual' };
  if (listing.location) return listing.location;
  const known = remembered[listing.id];
  if (known && isValidLngLat(known.lngLat)) {
    const approximate = !(known.source === 'address' || (known.source === 'dpe' && known.exact === true));
    return { lngLat: known.lngLat, approximate, source: known.source, ...(known.label ? { label: known.label } : {}) };
  }
  return district ? { lngLat: district.lngLat, approximate: true, source: 'district' } : undefined;
}

export function isFresh(at: number, now = Date.now()): boolean {
  return now - at < GEOCODE_CACHE_DAYS * 24 * 3600 * 1000;
}

/**
 * Locating listings that come without coordinates (search results).
 *
 * 1. Exact position remembered from a listing page the user already opened (`listingLocations`).
 * 2. Otherwise the district center, geocoded with the Géoplateforme (IGN): "district + postcode"
 *    among points of interest (IGN "quartier") and streets, keeping only the right postcode;
 *    if the district is unknown, the town / arrondissement center.
 *
 * Geocoding runs in the background script (one request per district, cached for 90 days).
 * Pure helpers are exported for unit tests.
 */
import { isValidLngLat, type LngLat } from './geo';
import type { Listing } from './listing';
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

/** Best district point in a Géoplateforme `index=poi,address` response. */
export function pickDistrictPoint(json: unknown, postalCode?: string): LngLat | undefined {
  const features = asRecord(json)?.features;
  if (!Array.isArray(features)) return undefined;
  const candidates = features.filter((feature) => {
    const props = asRecord(asRecord(feature)?.properties);
    if (!props || typeof props.score !== 'number' || props.score < MIN_SCORE) return false;
    return !postalCode || featurePostcodes(props).includes(postalCode);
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

/** Geocodes a district (network). Null when nothing matches; throws on network errors. */
export async function geocodeDistrict(query: DistrictQuery, fetchImpl: typeof fetch = fetch): Promise<DistrictPoint | null> {
  const district = query.district?.replace(/[-–]/g, ' ').trim();
  if (district) {
    const url = new URL(GEOCODING_URL);
    url.search = new URLSearchParams({
      q: [district, query.postalCode].filter(Boolean).join(' '),
      index: 'poi,address',
      limit: '5',
    }).toString();
    const point = pickDistrictPoint(await getJson(url, fetchImpl), query.postalCode);
    if (point) return { lngLat: point, level: 'district' };
  }
  const town = query.city?.trim() || query.postalCode;
  if (!town) return null;
  const url = new URL(GEOCODING_URL);
  url.search = new URLSearchParams({ q: town, index: 'address', type: 'municipality', limit: '3' }).toString();
  if (query.postalCode) url.searchParams.set('postcode', query.postalCode);
  const point = pickTownPoint(await getJson(url, fetchImpl), query.postalCode);
  return point ? { lngLat: point, level: 'town' } : null;
}

// ---- Caches (pure parts) ---------------------------------------------------------

export interface RememberedLocation {
  lngLat: LngLat;
  source: 'address' | 'area';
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
  if (location.source === 'district') return cache;
  const next = { ...cache, [id]: { lngLat: location.lngLat, source: location.source, at: now } };
  const ids = Object.keys(next);
  if (ids.length <= MAX_REMEMBERED_LISTINGS) return next;
  ids.sort((a, b) => next[a]!.at - next[b]!.at);
  for (const old of ids.slice(0, ids.length - MAX_REMEMBERED_LISTINGS)) delete next[old];
  return next;
}

/** Location to score a search result with: remembered exact one, else the district. */
export function resolveListingLocation(
  listing: Listing,
  remembered: Record<string, RememberedLocation>,
  district: DistrictPoint | null | undefined,
): Listing['location'] {
  if (listing.location) return listing.location;
  const known = remembered[listing.id];
  if (known && isValidLngLat(known.lngLat)) {
    return { lngLat: known.lngLat, approximate: known.source !== 'address', source: known.source };
  }
  return district ? { lngLat: district.lngLat, approximate: true, source: 'district' } : undefined;
}

export function isFresh(at: number, now = Date.now()): boolean {
  return now - at < GEOCODE_CACHE_DAYS * 24 * 3600 * 1000;
}

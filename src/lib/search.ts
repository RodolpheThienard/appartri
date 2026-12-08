/**
 * Place search for the settings page: addresses (France) and transit stops.
 *
 * - Addresses: Géoplateforme geocoding (IGN / Base Adresse Nationale), all of France.
 * - Stops: Île-de-France Mobilités open data (bus, metro, tram, RER/train, cable car),
 *   plus IGN points of interest for metro and train stations elsewhere in France.
 *
 * Both APIs are free, keyless and allow cross-origin calls. Only the typed text (and the map
 * center, to rank nearby addresses first) is sent. Parsers are pure functions for unit tests.
 */
import type { LngLat } from './geo';

export type ResultKind = 'address' | 'metro' | 'bus' | 'tram' | 'rail' | 'cableway' | 'station';

export interface SearchResult {
  /** Main label, e.g. "20 Rue Monge" or "Censier - Daubenton". */
  name: string;
  /** Secondary label, e.g. "75005 Paris". */
  detail: string;
  kind: ResultKind;
  lngLat: LngLat;
}

export const GEOCODING_URL = 'https://data.geopf.fr/geocodage/search';
export const IDFM_STOPS_URL =
  'https://data.iledefrance-mobilites.fr/api/explore/v2.1/catalog/datasets/arrets/records';

const MIN_QUERY_LENGTH = 3;

type Json = Record<string, unknown>;
const asRecord = (v: unknown): Json | undefined =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Json) : undefined;
const asString = (v: unknown): string => (typeof v === 'string' ? v : Array.isArray(v) ? String(v[0] ?? '') : '');

function pointOf(feature: unknown): LngLat | undefined {
  const coordinates = asRecord(asRecord(feature)?.geometry)?.coordinates;
  if (!Array.isArray(coordinates)) return undefined;
  const [lng, lat] = coordinates;
  return typeof lng === 'number' && typeof lat === 'number' ? [lng, lat] : undefined;
}

/** Géoplateforme `index=address` response → results. */
export function parseAddressResults(json: unknown): SearchResult[] {
  const features = asRecord(json)?.features;
  if (!Array.isArray(features)) return [];
  return features.flatMap((feature): SearchResult[] => {
    const props = asRecord(asRecord(feature)?.properties);
    const lngLat = pointOf(feature);
    if (!props || !lngLat) return [];
    const name = asString(props.name) || asString(props.label);
    const detail = [asString(props.postcode), asString(props.city)].filter(Boolean).join(' ');
    return name ? [{ name, detail, kind: 'address', lngLat }] : [];
  });
}

const STATION_CATEGORIES = /station de métro|gare voyageurs|gare voyageurs et fret|station de tramway|arrêt/i;

/** Géoplateforme `index=poi` response → transit stations only. */
export function parseStationResults(json: unknown): SearchResult[] {
  const features = asRecord(json)?.features;
  if (!Array.isArray(features)) return [];
  return features.flatMap((feature): SearchResult[] => {
    const props = asRecord(asRecord(feature)?.properties);
    const lngLat = pointOf(feature);
    const categories = Array.isArray(props?.category) ? props.category.map(String) : [];
    const category = categories.find((c) => STATION_CATEGORIES.test(c));
    if (!props || !lngLat || !category) return [];
    const kind: ResultKind = /métro/i.test(category) ? 'metro' : /tram/i.test(category) ? 'tram' : /gare/i.test(category) ? 'rail' : 'station';
    const cities = Array.isArray(props.city) ? props.city.map(String) : [asString(props.city)];
    // The most specific city name is the longest one ("Paris 5e Arrondissement" over "Paris").
    const city = cities.reduce((a, b) => (b.length > a.length ? b : a), '');
    const name = asString(props.name);
    return name ? [{ name, detail: city, kind, lngLat }] : [];
  });
}

const IDFM_KINDS: Record<string, ResultKind> = {
  bus: 'bus',
  metro: 'metro',
  tram: 'tram',
  rail: 'rail',
  cableway: 'cableway',
};

/**
 * IDFM `arrets` response → one result per stop name, type and town
 * (the dataset has one record per platform: they are merged at their average position).
 */
export function parseIdfmStops(json: unknown): SearchResult[] {
  const records = asRecord(json)?.results;
  if (!Array.isArray(records)) return [];
  const groups = new Map<string, { result: SearchResult; points: LngLat[] }>();
  for (const record of records) {
    const r = asRecord(record);
    const point = asRecord(r?.arrgeopoint);
    const kind = IDFM_KINDS[asString(r?.arrtype)];
    const name = asString(r?.arrname);
    if (!r || !kind || !name || typeof point?.lon !== 'number' || typeof point.lat !== 'number') continue;
    const detail = asString(r.arrtown);
    const key = `${name}|${kind}|${detail}`;
    const group = groups.get(key) ?? { result: { name, detail, kind, lngLat: [0, 0] }, points: [] };
    group.points.push([point.lon, point.lat]);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ result, points }) => ({
    ...result,
    lngLat: [
      points.reduce((sum, p) => sum + p[0], 0) / points.length,
      points.reduce((sum, p) => sum + p[1], 0) / points.length,
    ],
  }));
}

/** Removes characters that would break the ODSQL `search(field, "…")` expression. */
export function sanitizeQuery(query: string): string {
  return query.replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
}

async function getJson(url: URL, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url.host}`);
  return response.json();
}

export async function searchAddresses(query: string, near?: LngLat, signal?: AbortSignal): Promise<SearchResult[]> {
  const q = sanitizeQuery(query);
  if (q.length < MIN_QUERY_LENGTH) return [];
  const url = new URL(GEOCODING_URL);
  url.search = new URLSearchParams({ q, index: 'address', limit: '6' }).toString();
  if (near) {
    url.searchParams.set('lon', String(near[0]));
    url.searchParams.set('lat', String(near[1]));
  }
  return parseAddressResults(await getJson(url, signal));
}

const KIND_ORDER: ResultKind[] = ['metro', 'rail', 'tram', 'cableway', 'station', 'bus', 'address'];

/**
 * Transit stops (Île-de-France first, then stations elsewhere in France). `idfm` false: IGN
 * stations only (a city outside Île-de-France: the typed text is not sent to IDFM).
 */
export async function searchStops(query: string, signal?: AbortSignal, idfm = true): Promise<SearchResult[]> {
  const q = sanitizeQuery(query);
  if (q.length < MIN_QUERY_LENGTH) return [];
  const idfmUrl = new URL(IDFM_STOPS_URL);
  idfmUrl.search = new URLSearchParams({ where: `search(arrname, "${q}")`, limit: '40' }).toString();
  const ign = new URL(GEOCODING_URL);
  ign.search = new URLSearchParams({ q, index: 'poi', limit: '10' }).toString();

  const [idfmResults, ignResults] = await Promise.allSettled([
    idfm ? getJson(idfmUrl, signal).then(parseIdfmStops) : Promise.reject(new Error('IDFM: Île-de-France only')),
    getJson(ign, signal).then(parseStationResults),
  ]);
  if (idfmResults.status === 'rejected' && ignResults.status === 'rejected') throw idfm ? idfmResults.reason : ignResults.reason;
  const stops = idfmResults.status === 'fulfilled' ? idfmResults.value : [];
  const stations = ignResults.status === 'fulfilled' ? ignResults.value : [];
  // IGN stations already covered by an IDFM stop of the same name are dropped.
  const known = new Set(stops.map((s) => s.name.toLowerCase().replace(/\W+/g, '')));
  const extra = stations.filter((s) => !known.has(s.name.toLowerCase().replace(/\W+/g, '')));
  return [...stops, ...extra]
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
    .slice(0, 8);
}

/** Addresses and stops together (areas can be centered on either). */
export async function searchAddressesAndStops(
  query: string,
  near?: LngLat,
  signal?: AbortSignal,
  idfm = true,
): Promise<SearchResult[]> {
  const [stops, addresses] = await Promise.allSettled([searchStops(query, signal, idfm), searchAddresses(query, near, signal)]);
  if (stops.status === 'rejected' && addresses.status === 'rejected') throw stops.reason;
  return [
    ...(stops.status === 'fulfilled' ? stops.value.slice(0, 5) : []),
    ...(addresses.status === 'fulfilled' ? addresses.value.slice(0, 5) : []),
  ];
}

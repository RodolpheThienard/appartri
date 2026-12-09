/**
 * Isochrones: the area reachable from a place within a travel time.
 * - Walking or by car: IGN Géoplateforme navigation service (road network of the BD TOPO,
 *   free, no key, all of France).
 * - Cycling: the same service has no bicycle profile, so the distance ridden in that time (at the
 *   speed of the advanced settings) on its pedestrian network (streets, paths, cycle tracks;
 *   no motorways).
 * - Public transport, Île-de-France only, for a weekday morning departure (the commute):
 *   - by default, estimated in the extension from the rail network (transit.ts, no key);
 *   - with the user's own free PRIM API key: Île-de-France Mobilités calculator (Navitia),
 *     exact timetables, buses included (Tuesday 8:30 departure).
 *
 * Fetched by the settings page when a place gets a travel time, stored locally
 * (`local:isochrones`, one per place) and read by the content scripts to score listings.
 */
import { distanceKm, isPointInPolygon, isValidLngLat, METERS_PER_DEGREE_LAT, type LngLat } from './geo';
import { DEFAULT_BIKE_KMH } from './advanced';
import type { Place, Travel, TravelMode } from './profile';

export const ISOCHRONE_URL = 'https://data.geopf.fr/navigation/isochrone';
/** PRIM marketplace: `/navitia/<Navitia API>/<path>/<feature>`, coverage IDFM implied. */
export const TRANSIT_ISOCHRONE_URL = 'https://prim.iledefrance-mobilites.fr/marketplace/v2/navitia/isochrones/isochrones';
/** Where users create their (free) PRIM account and API key. */
export const PRIM_SIGNUP_URL = 'https://prim.iledefrance-mobilites.fr/';

/** Why an isochrone could not be computed (shown in the settings). */
export type IsochroneErrorCode = 'no-key' | 'key-refused' | 'quota' | 'failed';

export class IsochroneError extends Error {
  constructor(
    readonly code: IsochroneErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export type Disc = [lng: number, lat: number, meters: number];

export interface Isochrone {
  /** Parameters it was computed for (see isochroneKey): stale when the place changes. */
  key: string;
  /** Outer rings of the reachable area (holes are ignored). */
  rings: LngLat[][];
  /**
   * Reachable discs, [lng, lat, radius in m]: walking circles of the public transport estimate
   * (much lighter to store and test than polygons). The area is the union of rings and discs.
   */
  discs?: Disc[];
  /** Epoch milliseconds. */
  at: number;
  /** Public transport estimated from the rail network (no PRIM key), not the exact calculator. */
  estimate?: true;
}

const SERVICE_PROFILE: Record<'walk' | 'bike' | 'car', string> = { walk: 'pedestrian', bike: 'pedestrian', car: 'car' };
/** Longest distance the service takes (m). */
const MAX_SERVICE_METERS = 50_000;

/** Distance ridden in `minutes` at `kmh` (m), within what the service takes. */
export function bikeMeters(minutes: number, kmh: number): number {
  return Math.min(MAX_SERVICE_METERS, Math.round((kmh * 1000 * minutes) / 60));
}

/**
 * Average speeds used while the isochrone is not available (km/h, as the crow flies).
 * Public transport: door to door, walks and waits included.
 */
const FALLBACK_SPEED_KMH: Record<Exclude<TravelMode, 'bike'>, number> = { walk: 4.5, car: 25, transit: 12 };
/** Cycling: the straight line covers this share of the distance ridden (streets are not straight). */
const BIKE_STRAIGHT_SHARE = 0.75;

/**
 * Identifies the isochrone a place needs: travel mode, time and position (to ~1 m); cycling
 * also by its speed (advanced settings), so a new speed asks for a new area.
 */
export function isochroneKey(place: Pick<Place, 'lngLat'> & { travel: Travel }, bikeKmh = DEFAULT_BIKE_KMH): string {
  const [lng, lat] = place.lngLat;
  const mode = place.travel.mode === 'bike' ? `bike@${bikeKmh}` : place.travel.mode;
  return `${mode}|${place.travel.minutes}|${lng.toFixed(5)},${lat.toFixed(5)}`;
}

/** Straight-line distance standing in for a travel time until its isochrone is known. */
export function fallbackDistanceKm(travel: Travel, bikeKmh = DEFAULT_BIKE_KMH): number {
  if (travel.mode === 'bike') return (bikeMeters(travel.minutes, bikeKmh) * BIKE_STRAIGHT_SHARE) / 1000;
  return (FALLBACK_SPEED_KMH[travel.mode] * travel.minutes) / 60;
}

/** Next Tuesday (after `now`, local time) at 8:30, as Navitia wants it: "20261208T083000". */
export function commuteDatetime(now: number): string {
  const date = new Date(now);
  date.setDate(date.getDate() + (((2 - date.getDay() + 7) % 7) || 7));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}T083000`;
}

export function isochroneUrl(lngLat: LngLat, travel: Travel, now = Date.now(), bikeKmh = DEFAULT_BIKE_KMH): string {
  if (travel.mode === 'transit') {
    const params = new URLSearchParams({
      from: `${lngLat[0]};${lngLat[1]}`,
      max_duration: String(travel.minutes * 60),
      datetime: commuteDatetime(now),
    });
    return `${TRANSIT_ISOCHRONE_URL}?${params}`;
  }
  const bike = travel.mode === 'bike';
  const params = new URLSearchParams({
    resource: 'bdtopo-valhalla',
    point: `${lngLat[0]},${lngLat[1]}`,
    costType: bike ? 'distance' : 'time',
    costValue: String(bike ? bikeMeters(travel.minutes, bikeKmh) : travel.minutes * 60),
    ...(bike ? { distanceUnit: 'meter' } : { timeUnit: 'second' }),
    profile: SERVICE_PROFILE[travel.mode],
    direction: 'departure',
    geometryFormat: 'geojson',
    crs: 'EPSG:4326',
  });
  return `${ISOCHRONE_URL}?${params}`;
}

const round = (n: number) => Math.round(n * 1e5) / 1e5;

function asRing(input: unknown): LngLat[] | null {
  if (!Array.isArray(input)) return null;
  const ring = input.filter(isValidLngLat).map(([lng, lat]): LngLat => [round(lng), round(lat)]);
  // GeoJSON rings repeat their first point at the end.
  const [first] = ring;
  const last = ring[ring.length - 1];
  if (first && last && ring.length > 1 && first[0] === last[0] && first[1] === last[1]) ring.pop();
  return ring.length >= 3 ? ring : null;
}

type Geometry = { type?: unknown; coordinates?: unknown };

/**
 * Outer rings of a service's answer, or null: IGN (`geometry`, Polygon or MultiPolygon) or
 * Navitia (`isochrones[].geojson`, MultiPolygon).
 */
export function parseIsochrone(json: unknown): LngLat[][] | null {
  const navitia = (json as { isochrones?: { geojson?: Geometry }[] } | null)?.isochrones;
  if (Array.isArray(navitia)) {
    const rings = navitia.flatMap((item) => ringsOf(item?.geojson) ?? []);
    return rings.length > 0 ? rings : null;
  }
  return ringsOf((json as { geometry?: Geometry } | null)?.geometry);
}

function ringsOf(geometry: Geometry | undefined): LngLat[][] | null {
  if (!geometry || !Array.isArray(geometry.coordinates)) return null;
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
  const rings = (polygons as unknown[])
    .map((polygon) => (Array.isArray(polygon) ? asRing(polygon[0]) : null))
    .filter((ring): ring is LngLat[] => ring !== null);
  return rings.length > 0 ? rings : null;
}

/**
 * Fetches the isochrone of a place. Public transport needs the PRIM API key (sent only to
 * PRIM). Throws an IsochroneError on missing key, network or service errors.
 */
export async function fetchIsochrone(
  place: Pick<Place, 'lngLat'> & { travel: Travel },
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
  now = Date.now(),
  transitApiKey = '',
  bikeKmh = DEFAULT_BIKE_KMH,
): Promise<Isochrone> {
  const transit = place.travel.mode === 'transit';
  if (transit && !transitApiKey) throw new IsochroneError('no-key', 'isochrone service: no PRIM API key');
  const init: RequestInit = transit ? { signal, headers: { apiKey: transitApiKey } } : { signal };
  const response = await fetchImpl(isochroneUrl(place.lngLat, place.travel, now, bikeKmh), init);
  if (!response.ok) {
    const code = transit && (response.status === 401 || response.status === 403) ? 'key-refused' : response.status === 429 ? 'quota' : 'failed';
    throw new IsochroneError(code, `isochrone service: HTTP ${response.status}`);
  }
  const rings = parseIsochrone(await response.json());
  if (!rings) throw new IsochroneError('failed', 'isochrone service: no area in the answer');
  return { key: isochroneKey(place, bikeKmh), rings, at: now };
}

export function isInIsochrone(point: LngLat, isochrone: Pick<Isochrone, 'rings' | 'discs'>): boolean {
  return (
    isochrone.rings.some((ring) => isPointInPolygon(point, ring)) ||
    // The north–south gap alone rules most discs out before the full distance.
    (isochrone.discs ?? []).some(([lng, lat, meters]) => Math.abs(point[1] - lat) * METERS_PER_DEGREE_LAT <= meters && distanceKm(point, [lng, lat]) * 1000 <= meters)
  );
}

const isDisc = (value: unknown): value is Disc =>
  Array.isArray(value) && value.length === 3 && isValidLngLat([value[0], value[1]]) && Number.isFinite(value[2]) && value[2] > 0;

/** Validates stored isochrones (possibly corrupted). */
export function sanitizeIsochrones(input: unknown): Record<string, Isochrone> {
  if (typeof input !== 'object' || input === null) return {};
  const result: Record<string, Isochrone> = {};
  for (const [id, value] of Object.entries(input)) {
    const item = value as Partial<Isochrone> | null;
    if (!item || typeof item.key !== 'string' || typeof item.at !== 'number' || !Array.isArray(item.rings)) continue;
    const rings = item.rings.map(asRing).filter((ring): ring is LngLat[] => ring !== null);
    const discs = Array.isArray(item.discs) ? item.discs.filter(isDisc) : [];
    if (rings.length === 0 && discs.length === 0) continue;
    result[id] = {
      key: item.key,
      rings,
      ...(discs.length > 0 ? { discs } : {}),
      at: item.at,
      ...(item.estimate === true ? { estimate: true as const } : {}),
    };
  }
  return result;
}

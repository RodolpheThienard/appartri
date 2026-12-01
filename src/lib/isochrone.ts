/**
 * Isochrones: the area reachable from a place within a travel time, walking or by car, from
 * the IGN Géoplateforme navigation service (road network of the BD TOPO, free, no key).
 * Public transport is not offered by that service.
 *
 * Fetched by the settings page when a place gets a travel time, stored locally
 * (`local:isochrones`, one per place) and read by the content scripts to score listings.
 */
import { isPointInPolygon, isValidLngLat, type LngLat } from './geo';
import type { Place, Travel, TravelMode } from './profile';

export const ISOCHRONE_URL = 'https://data.geopf.fr/navigation/isochrone';

export interface Isochrone {
  /** Parameters it was computed for (see isochroneKey): stale when the place changes. */
  key: string;
  /** Outer rings of the reachable area (holes are ignored). */
  rings: LngLat[][];
  /** Epoch milliseconds. */
  at: number;
}

const SERVICE_PROFILE: Record<TravelMode, string> = { walk: 'pedestrian', car: 'car' };

/** Average speeds used while the isochrone is not available (km/h). */
const FALLBACK_SPEED_KMH: Record<TravelMode, number> = { walk: 4.5, car: 25 };

/** Identifies the isochrone a place needs: travel mode, time and position (to ~1 m). */
export function isochroneKey(place: Pick<Place, 'lngLat'> & { travel: Travel }): string {
  const [lng, lat] = place.lngLat;
  return `${place.travel.mode}|${place.travel.minutes}|${lng.toFixed(5)},${lat.toFixed(5)}`;
}

/** Straight-line distance standing in for a travel time until its isochrone is known. */
export function fallbackDistanceKm(travel: Travel): number {
  return (FALLBACK_SPEED_KMH[travel.mode] * travel.minutes) / 60;
}

export function isochroneUrl(lngLat: LngLat, travel: Travel): string {
  const params = new URLSearchParams({
    resource: 'bdtopo-valhalla',
    point: `${lngLat[0]},${lngLat[1]}`,
    costType: 'time',
    costValue: String(travel.minutes * 60),
    timeUnit: 'second',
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

/** Outer rings of the service's answer (Polygon or MultiPolygon geometry), or null. */
export function parseIsochrone(json: unknown): LngLat[][] | null {
  const geometry = (json as { geometry?: { type?: unknown; coordinates?: unknown } } | null)?.geometry;
  if (!geometry || !Array.isArray(geometry.coordinates)) return null;
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
  const rings = (polygons as unknown[])
    .map((polygon) => (Array.isArray(polygon) ? asRing(polygon[0]) : null))
    .filter((ring): ring is LngLat[] => ring !== null);
  return rings.length > 0 ? rings : null;
}

/** Fetches the isochrone of a place. Throws on network or service errors. */
export async function fetchIsochrone(
  place: Pick<Place, 'lngLat'> & { travel: Travel },
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
  now = Date.now(),
): Promise<Isochrone> {
  const response = await fetchImpl(isochroneUrl(place.lngLat, place.travel), { signal });
  if (!response.ok) throw new Error(`isochrone service: HTTP ${response.status}`);
  const rings = parseIsochrone(await response.json());
  if (!rings) throw new Error('isochrone service: no area in the answer');
  return { key: isochroneKey(place), rings, at: now };
}

export function isInIsochrone(point: LngLat, isochrone: Pick<Isochrone, 'rings'>): boolean {
  return isochrone.rings.some((ring) => isPointInPolygon(point, ring));
}

/** Validates stored isochrones (possibly corrupted). */
export function sanitizeIsochrones(input: unknown): Record<string, Isochrone> {
  if (typeof input !== 'object' || input === null) return {};
  const result: Record<string, Isochrone> = {};
  for (const [id, value] of Object.entries(input)) {
    const item = value as Partial<Isochrone> | null;
    if (!item || typeof item.key !== 'string' || typeof item.at !== 'number' || !Array.isArray(item.rings)) continue;
    const rings = item.rings.map(asRing).filter((ring): ring is LngLat[] => ring !== null);
    if (rings.length > 0) result[id] = { key: item.key, rings, at: item.at };
  }
  return result;
}

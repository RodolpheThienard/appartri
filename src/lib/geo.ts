/** Small geodesy helpers (no dependency). Coordinates are [longitude, latitude]. */

export type LngLat = [number, number];

const EARTH_RADIUS_KM = 6371.0088;

/** Great-circle distance in kilometers. */
/**
 * Meters per degree of latitude. A great-circle distance is never shorter than its north–south
 * part, so `|Δlat| × this` above a limit rules a pair out without the full formula.
 */
export const METERS_PER_DEGREE_LAT = (EARTH_RADIUS_KM * 1000 * Math.PI) / 180;

export function distanceKm([lng1, lat1]: LngLat, [lng2, lat2]: LngLat): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Ray-casting point-in-polygon test. `ring` does not need to repeat its first point. */
export function isPointInPolygon([x, y]: LngLat, ring: readonly LngLat[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function isValidLngLat(value: unknown): value is LngLat {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === 'number' &&
    typeof value[1] === 'number' &&
    Number.isFinite(value[0]) &&
    Number.isFinite(value[1]) &&
    Math.abs(value[0]) <= 180 &&
    Math.abs(value[1]) <= 90
  );
}

/** Approximates a circle as a polygon ring (for map display). */
export function circleRing([lng, lat]: LngLat, radiusKm: number, steps = 64): LngLat[] {
  const ring: LngLat[] = [];
  const dLat = (radiusKm / 6371.0088) * (180 / Math.PI);
  const dLng = dLat / Math.cos((lat * Math.PI) / 180);
  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * 2 * Math.PI;
    ring.push([lng + dLng * Math.cos(angle), lat + dLat * Math.sin(angle)]);
  }
  return ring;
}

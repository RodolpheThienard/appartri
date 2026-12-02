/**
 * Places around a listing besides shops (DATA-13, DATA-19): parks, pharmacies, doctors, sport
 * (sports centres, gyms), public swimming pools, cinemas, libraries, theatres. One criterion: every
 * kind picked within N minutes on foot. Parks are measured to their edge (each park is stored with
 * the radius of a circle of about its size), the others to their position.
 *
 * Data: the Île-de-France shop file (supermarkets.ts), from OpenStreetMap (© OpenStreetMap
 * contributors, ODbL); looked up in the background script.
 */
import type { LngLat } from './geo';
import { POI_CATEGORIES, WALK_METERS_PER_MINUTE, nearestPerKind, poiName, type StoreData } from './supermarkets';

/** Kinds, in the order shown. */
export const AMENITIES = ['park', 'pharmacy', 'doctor', 'sport', 'pool', 'cinema', 'library', 'theatre'] as const;
export type Amenity = (typeof AMENITIES)[number];

/** Each kind picked within `minutes` on foot. */
export interface AmenitiesRule {
  minutes: number;
  kinds: Amenity[];
}

export const DEFAULT_AMENITIES_RULE: AmenitiesRule = { minutes: 10, kinds: ['park'] };
export const MAX_AMENITY_MINUTES = 30;

/** Index of a kind in the shop file's kinds. */
export const amenityKind = (amenity: Amenity): number => POI_CATEGORIES.indexOf(amenity);

/** Nearest place of each kind picked (name, meters to it or to the park's edge); absent: none within twice the time. */
export type AmenitiesLookup = { status: 'found'; places: Partial<Record<Amenity, { name: string; meters: number }>> } | { status: 'outside' };

export function nearestAmenities(data: StoreData, point: LngLat, rule: AmenitiesRule): AmenitiesLookup {
  const found = nearestPerKind(data, point, rule.kinds.map(amenityKind), 2 * rule.minutes * WALK_METERS_PER_MINUTE);
  if (found === 'outside') return { status: 'outside' };
  const places: Partial<Record<Amenity, { name: string; meters: number }>> = {};
  for (const amenity of rule.kinds) {
    const nearest = found.get(amenityKind(amenity));
    if (nearest) places[amenity] = { name: poiName(data, nearest.index), meters: nearest.meters };
  }
  return { status: 'found', places };
}

/** Lookup cache key: position (≈1 m) and rule. */
export function amenitiesKey(point: LngLat, rule: AmenitiesRule): string {
  return `${point[0].toFixed(5)},${point[1].toFixed(5)}|${rule.minutes}|${rule.kinds.join(',')}`;
}

export function sanitizeAmenitiesRule(input: unknown): AmenitiesRule | null {
  const r = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : null;
  if (!r || typeof r.minutes !== 'number' || !Number.isFinite(r.minutes) || !Array.isArray(r.kinds)) return null;
  const kinds = AMENITIES.filter((amenity) => (r.kinds as unknown[]).includes(amenity));
  if (kinds.length === 0) return null;
  return { minutes: Math.min(MAX_AMENITY_MINUTES, Math.max(1, Math.round(r.minutes))), kinds };
}

/**
 * Scoring engine: turns a listing + the user's profile into a 0–100 score and a badge color.
 * Pure functions, no browser API: everything here is unit-tested.
 *
 * Rules (MVP):
 * - Each place contributes a sub-score: 1 within its max distance, then linearly down to 0
 *   at twice the max distance. Sub-scores are averaged with the place weights.
 * - A place marked as deal-breaker makes the listing red when it is beyond the max distance.
 * - If the user set "include" areas (drawn, or a radius around an address/stop), the listing
 *   must be inside one of them (deal-breaker).
 * - A listing inside an "exclude" area is red (deal-breaker).
 * - Unknown location → yellow, no score. Approximate location never shows green (yellow instead).
 */
import { distanceKm, isPointInPolygon, type LngLat } from './geo';
import type { Listing } from './listing';
import type { Profile, Zone } from './profile';

export type BadgeColor = 'green' | 'yellow' | 'red' | 'none';

export type Reason =
  | { type: 'no-criteria' }
  | { type: 'location-unknown' }
  /** Set by the search page while the district is being geocoded (not by scoreListing). */
  | { type: 'location-pending' }
  /** Set by the search page when geocoding kept failing (not by scoreListing). */
  | { type: 'location-unavailable' }
  /** What a search result's position was estimated from ("" when the card had nothing). */
  | { type: 'location-basis'; label: string }
  | { type: 'location-approximate'; source: 'area' | 'district' }
  | { type: 'place'; name: string; distanceKm: number; maxDistanceKm: number; ok: boolean; dealBreaker: boolean }
  | { type: 'zone-inside'; name: string }
  | { type: 'zone-outside-all' }
  | { type: 'zone-excluded'; name: string };

export interface ScoreResult {
  color: BadgeColor;
  /** 0–100, null when it cannot be computed. */
  score: number | null;
  reasons: Reason[];
}

type Criteria = Pick<Profile, 'places' | 'zones' | 'thresholds'>;

export function isInZone(point: LngLat, zone: Zone): boolean {
  return zone.shape.type === 'polygon'
    ? isPointInPolygon(point, zone.shape.ring)
    : distanceKm(point, zone.shape.center) <= zone.shape.radiusKm;
}

export function placeSubScore(distance: number, max: number): number {
  if (distance <= max) return 1;
  return Math.max(0, 1 - (distance - max) / max);
}

export function scoreListing(listing: Listing, criteria: Criteria): ScoreResult {
  const { places, zones, thresholds } = criteria;
  if (places.length === 0 && zones.length === 0) {
    return { color: 'none', score: null, reasons: [{ type: 'no-criteria' }] };
  }
  if (!listing.location) {
    return { color: 'yellow', score: null, reasons: [{ type: 'location-unknown' }] };
  }

  const point = listing.location.lngLat;
  const reasons: Reason[] = [];
  let dealBreakerFailed = false;

  // Areas: hard filters.
  const includeZones = zones.filter((z) => z.kind === 'include');
  if (includeZones.length > 0) {
    const inside = includeZones.find((z) => isInZone(point, z));
    if (inside) reasons.push({ type: 'zone-inside', name: inside.name });
    else {
      reasons.push({ type: 'zone-outside-all' });
      dealBreakerFailed = true;
    }
  }
  for (const zone of zones.filter((z) => z.kind === 'exclude')) {
    if (isInZone(point, zone)) {
      reasons.push({ type: 'zone-excluded', name: zone.name });
      dealBreakerFailed = true;
    }
  }

  // Places: weighted distance score.
  let weighted = 0;
  let totalWeight = 0;
  for (const place of places) {
    const distance = distanceKm(point, place.lngLat);
    const ok = distance <= place.maxDistanceKm;
    reasons.push({
      type: 'place',
      name: place.name,
      distanceKm: distance,
      maxDistanceKm: place.maxDistanceKm,
      ok,
      dealBreaker: place.dealBreaker,
    });
    if (!ok && place.dealBreaker) dealBreakerFailed = true;
    weighted += placeSubScore(distance, place.maxDistanceKm) * place.weight;
    totalWeight += place.weight;
  }

  // Only areas and all of them satisfied → full score.
  const score = totalWeight > 0 ? Math.round((weighted / totalWeight) * 100) : dealBreakerFailed ? 0 : 100;

  let color: BadgeColor;
  if (dealBreakerFailed || score < thresholds.red) color = 'red';
  else if (score >= thresholds.green) color = 'green';
  else color = 'yellow';

  if (listing.location.approximate) {
    reasons.unshift({ type: 'location-approximate', source: listing.location.source === 'district' ? 'district' : 'area' });
    if (color === 'green') color = 'yellow';
  }

  return { color, score, reasons };
}

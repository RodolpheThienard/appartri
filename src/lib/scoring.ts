/**
 * Scoring engine: turns a listing + the user's profile into a 0–100 score and a badge color.
 * Pure functions, no browser API: everything here is unit-tested.
 *
 * Rules (MVP):
 * - Each place contributes a sub-score: 1 within its max distance, then linearly down to 0
 *   at twice the max distance. With a travel time, 1 inside its isochrone and 0 outside (while
 *   the isochrone is not known, a straight-line distance at an average speed stands in).
 * - A grocery store nearby (supermarket criterion): 1 within the walking time, then down to 0
 *   at twice that time; no data where the listing is (outside Île-de-France) is like a criterion
 *   the listing does not mention.
 * - Food shops (shops criterion): the same for each kind picked (bakery, butcher…), averaged.
 * - Parks, health, sport, culture (amenities criterion): the same (parks measured to their edge).
 * - Road / rail noise (noise criterion): 1 up to the loudest band accepted, then down to 0 two
 *   bands (10 dB) louder; no map where the listing is (outside the Grand Paris) is skipped.
 * - Neighborhood vibe (vibe criterion): 1 for the vibe wanted (calm / balanced / lively), 0.5 next
 *   to it, 0 at the other end; no map where the listing is (outside Île-de-France) is skipped.
 * - Shops around (nearest grocery store and food shop of each kind) is information only, like:
 * - Population density is information only: a line at the end of the badge, no effect on the score.
 * - Listing criteria (price, price per m², surface, rooms, energy class) contribute a sub-score
 *   too: 1 when met, then down to 0 (25 % over budget / under surface, 2 rooms or 2 classes off).
 *   A criterion the listing does not say anything about is skipped, but keeps it from green
 *   when it is a deal-breaker.
 * - All sub-scores are averaged with their weights (points of each importance level: advanced
 *   settings, 1 / 2 / 3 by default).
 * - A place or criterion marked as deal-breaker makes the listing red when it is not met.
 * - If the user set "include" areas (drawn, or a radius around an address/stop), the listing
 *   must be inside one of them (deal-breaker).
 * - A listing inside an "exclude" area is red (deal-breaker).
 * - Unknown location → yellow, no score (only when places or areas are set: listing criteria
 *   alone need no location). Approximate location never shows green (yellow instead).
 */
import { distanceKm, isPointInPolygon, type LngLat } from './geo';
import { fallbackDistanceKm, isInIsochrone, isochroneKey, type Isochrone } from './isochrone';
import type { Listing } from './listing';
import type { NoiseLookup } from './noise';
import { weightPoints, type AdvancedSettings } from './advanced';
import { densityLevel, type DensityLevel, type DensityLookup } from './density';
import { summarizeDpe, type EnergyLookup, type EnergySummary } from './energy';
import { isForSale, summarizeMarket, type MarketLookup, type MarketSummary } from './market';
import type { Risk, RisksLookup } from './risks';
import { classifyVibe, vibeSubScore, type Vibe, type VibeLookup } from './vibe';
import type { Amenity, AmenitiesLookup } from './amenities';
import type { StationLine, StationLookup } from './stations';
import type { FoodShop, ShopsLookup, ShopsSummary, SummaryKind } from './shops';
import { walkMinutes, type PriceLevel, type StoreLookup, type StoreSize } from './supermarkets';
import {
  CRITERION_KEYS,
  ENERGY_CLASSES,
  type CriterionKey,
  type EnergyClass,
  type ListingCriteria,
  type OnlineCriterionKey,
  type Place,
  type RiskLimit,
  type Profile,
  type TravelMode,
  type Zone,
} from './profile';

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
  | { type: 'location-approximate'; source: 'area' | 'district' | 'street'; street?: string }
  /** Placed on the map by the user. */
  | { type: 'location-manual' }
  | { type: 'place'; name: string; distanceKm: number; maxDistanceKm: number; ok: boolean; dealBreaker: boolean }
  /** Travel time checked against the place's isochrone. */
  | { type: 'place-travel'; name: string; mode: TravelMode; minutes: number; ok: boolean; dealBreaker: boolean }
  | { type: 'criterion'; key: CriterionKey; actual: number | string; limit: number | string; ok: boolean; dealBreaker: boolean }
  /** The listing does not give what the criterion needs. */
  | { type: 'criterion-unknown'; key: CriterionKey; dealBreaker: boolean }
  /** Nearest matching grocery store; no `store` when none is within twice the time. */
  | {
      type: 'supermarket';
      limit: number;
      store?: { name: string; size: StoreSize; price?: PriceLevel; minutes: number };
      ok: boolean;
      dealBreaker: boolean;
    }
  /** No store data where the listing is. */
  | { type: 'supermarket-unknown'; dealBreaker: boolean }
  /** Nearest food shop of a kind picked; no `shop` when none is within twice the time. */
  | { type: 'shop'; kind: FoodShop; limit: number; shop?: { name: string; minutes: number; days?: number }; ok: boolean; dealBreaker: boolean }
  /** No shop data where the listing is. */
  | { type: 'shops-unknown'; dealBreaker: boolean }
  /** Nearest park, pharmacy… of a kind picked; no `place` when none is within twice the time. */
  | { type: 'amenity'; kind: Amenity; limit: number; place?: { name: string; minutes: number }; ok: boolean; dealBreaker: boolean }
  /** No data where the listing is. */
  | { type: 'amenities-unknown'; dealBreaker: boolean }
  /** Nearest station of the lines picked; no `station` when none is within twice the time. */
  | { type: 'station'; limit: number; station?: { name: string; lines: StationLine[]; minutes: number }; ok: boolean; dealBreaker: boolean }
  /** No station data where the listing is (Île-de-France only). */
  | { type: 'stations-unknown'; dealBreaker: boolean }
  /** Nearest park, pharmacy… of each kind, walking minutes (information only; kinds a criterion checks left out). */
  | { type: 'amenities-around'; items: { kind: Amenity; minutes: number }[] }
  /** Road / rail noise band at the listing (`level` 50 = below 55 dB) against the loudest accepted. */
  | { type: 'noise'; level: number; limit: number; ok: boolean; dealBreaker: boolean; night?: number; air?: true }
  /** No noise map where the listing is. */
  | { type: 'noise-unknown'; dealBreaker: boolean }
  /** Bars and places to eat around the listing (lower bounds above VIBE_EXACT_MAX), its vibe and the one wanted. */
  | { type: 'vibe'; vibe: Vibe; bars: number; food: number; late: number; wanted: Vibe; ok: boolean; dealBreaker: boolean }
  /** No vibe map where the listing is. */
  | { type: 'vibe-unknown'; dealBreaker: boolean }
  /** Nearest grocery store and food shops by kind, walking minutes (information only; kinds a criterion checks left out). */
  | { type: 'shops-around'; items: { kind: SummaryKind; minutes: number }[] }
  /** Nearest market and its days (information only; left out when the food shop criterion checks markets). */
  | { type: 'market-nearby'; name: string; minutes: number; days?: number }
  /** Population density around the listing (information only). */
  | { type: 'density'; perKm2: number; level: DensityLevel }
  /** No shops, parks or activities data where the listing is (outside the chosen city's pack). */
  | { type: 'around-unknown' }
  /** No population density data where the listing is. */
  | { type: 'density-unknown' }
  /** Energy ratings recorded in the building (information only, exact positions). */
  | ({ type: 'energy-records' } & EnergySummary)
  /**
   * Flats sold nearby, and the listing's price per m² against them (listings for sale). Information
   * only, unless the price criterion is set (SCORE-08): then `limit` (max % above), `ok`, `dealBreaker`.
   */
  | ({ type: 'market' } & MarketSummary & { limit?: number; ok?: boolean; dealBreaker?: boolean })
  /**
   * Risks known at the position; `approximate`: around the estimated position. Information only,
   * unless the risks criterion is set: then `limit` (lowest level refused), `ok`, `dealBreaker`.
   */
  | { type: 'risks'; risks: Risk[]; approximate: boolean; limit?: RiskLimit; ok?: boolean; dealBreaker?: boolean }
  /** Yearly energy bill (€) the building's records estimate: of the listing's own flat (`own`), else for its surface. */
  | { type: 'energy-bill'; bill: number; own: boolean; limit: number; ok: boolean; dealBreaker: boolean }
  /**
   * An online criterion not checked: on a result card (`card`, open the listing), still asked
   * (`pending`), the listing's exact address unknown (`approximate`, energy bill), or no answer (`none`).
   */
  | { type: 'online-unknown'; key: OnlineCriterionKey; why: 'card' | 'pending' | 'approximate' | 'none'; dealBreaker: boolean }
  /** Position from the building of a matching energy rating (`exact`: matched on the consumption figure). */
  | { type: 'location-dpe'; address: string; exact: boolean }
  | { type: 'zone-inside'; name: string }
  | { type: 'zone-outside-all' }
  | { type: 'zone-excluded'; name: string };

export interface ScoreResult {
  color: BadgeColor;
  /** 0–100, null when it cannot be computed. */
  score: number | null;
  reasons: Reason[];
  /** Lines folded away (advanced settings), shown by the badge's "show all" button. */
  folded?: Reason[];
}

/** What a listing is scored against: the profile, plus the isochrones of its places. */
export type ScoringContext = Pick<Profile, 'places' | 'zones' | 'thresholds'> & {
  criteria?: ListingCriteria;
  isochrones?: Record<string, Isochrone>;
  /** Points of the importance levels, vibe scale, density levels (defaults when absent). */
  advanced?: AdvancedSettings;
};

/** True when scoring needs the listing's position (places, areas or a nearby-store criterion). */
export function needsLocation(context: Pick<Profile, 'places' | 'zones'> & { criteria?: ListingCriteria }): boolean {
  return (
    context.places.length > 0 ||
    context.zones.length > 0 ||
    context.criteria?.supermarket !== undefined ||
    context.criteria?.shops !== undefined ||
    context.criteria?.amenities !== undefined ||
    context.criteria?.stations !== undefined ||
    context.criteria?.noise !== undefined ||
    context.criteria?.vibe !== undefined ||
    context.criteria?.marketGap !== undefined ||
    context.criteria?.risks !== undefined ||
    context.criteria?.energyBill !== undefined
  );
}

/** What scoring a listing needs besides the profile: the store lookup around its position. */
export interface Nearby {
  /** Undefined: not looked up (treated as no data). */
  store?: StoreLookup;
  shops?: ShopsLookup;
  amenities?: AmenitiesLookup;
  stations?: StationLookup;
  noise?: NoiseLookup;
  vibe?: VibeLookup;
  /** Information only. */
  density?: DensityLookup;
  /** Information only. */
  shopsSummary?: ShopsSummary;
  /** Information only: the building's recorded energy ratings. */
  energy?: EnergyLookup;
  /** Information only: flats sold nearby. */
  market?: MarketLookup;
  /** Information only: risks at the position. */
  risks?: RisksLookup;
  /** Scored on the listing page: the online sources (sales, risks, energy ratings) are asked there only. */
  listingPage?: boolean;
  /** Online answers still awaited (listing page). */
  pending?: readonly ('market' | 'risks' | 'energy')[];
}

/** Criteria the user turned on. */
export function activeCriteria(criteria: ListingCriteria | undefined): CriterionKey[] {
  return criteria ? CRITERION_KEYS.filter((key) => criteria[key] !== undefined) : [];
}

/** The listing is within the place's travel time (its isochrone; an estimate meanwhile) or distance. */
export function reachesPlace(place: Place, point: LngLat, isochrones: Record<string, Isochrone> | undefined, bikeKmh?: number): boolean {
  return placeResult(place, point, isochrones, bikeKmh).ok;
}

/** In the area; the places' area needs the places (all reached) and their isochrones. */
export function isInZone(point: LngLat, zone: Zone, around: { places: readonly Place[]; isochrones?: Record<string, Isochrone>; bikeKmh?: number } = { places: [] }): boolean {
  switch (zone.shape.type) {
    case 'polygon':
      return isPointInPolygon(point, zone.shape.ring);
    case 'circle':
      return distanceKm(point, zone.shape.center) <= zone.shape.radiusKm;
    case 'places':
      return around.places.length > 0 && around.places.every((place) => reachesPlace(place, point, around.isochrones, around.bikeKmh));
  }
}

export function placeSubScore(distance: number, max: number): number {
  if (distance <= max) return 1;
  return Math.max(0, 1 - (distance - max) / max);
}

/** 1 when `actual` is within `limit`, then linearly down to 0 at `tolerance` beyond it. */
function overLimit(actual: number, limit: number, tolerance: number): number {
  return actual <= limit ? 1 : Math.max(0, 1 - (actual - limit) / tolerance);
}

/** Listing value a criterion is checked against, or undefined when the listing does not say. */
function criterionActual(key: CriterionKey, listing: Listing): number | string | undefined {
  switch (key) {
    case 'maxPrice':
      return listing.price;
    case 'maxPricePerM2':
      return listing.price !== undefined && listing.surface ? Math.round(listing.price / listing.surface) : undefined;
    case 'minSurface':
      return listing.surface;
    case 'minRooms':
      return listing.rooms;
    case 'energyClass':
      return ENERGY_CLASSES.includes(listing.energyClass as EnergyClass) ? listing.energyClass : undefined;
  }
}

/** Sub-score (0–1) of a criterion; 1 means met. */
export function criterionSubScore(key: CriterionKey, actual: number | string, limit: number | string): number {
  if (key === 'energyClass') {
    const over = ENERGY_CLASSES.indexOf(actual as EnergyClass) - ENERGY_CLASSES.indexOf(limit as EnergyClass);
    return overLimit(over, 0, 2);
  }
  const a = Number(actual);
  const l = Number(limit);
  switch (key) {
    case 'maxPrice':
    case 'maxPricePerM2':
      return overLimit(a, l, l * 0.25);
    case 'minSurface':
      return overLimit(-a, -l, l * 0.25);
    case 'minRooms':
      return overLimit(-a, -l, 2);
  }
}

function placeResult(
  place: Place,
  point: LngLat,
  isochrones: Record<string, Isochrone> | undefined,
  bikeKmh?: number,
): { reason: Reason; sub: number; ok: boolean } {
  if (place.travel) {
    const isochrone = isochrones?.[place.id];
    if (isochrone && isochrone.key === isochroneKey({ lngLat: place.lngLat, travel: place.travel }, bikeKmh)) {
      const ok = isInIsochrone(point, isochrone);
      const { mode, minutes } = place.travel;
      return { reason: { type: 'place-travel', name: place.name, mode, minutes, ok, dealBreaker: place.dealBreaker }, sub: ok ? 1 : 0, ok };
    }
  }
  // Straight line: the place's max distance, or its travel time at an average speed.
  const max = place.travel ? fallbackDistanceKm(place.travel, bikeKmh) : place.maxDistanceKm;
  const distance = distanceKm(point, place.lngLat);
  const ok = distance <= max;
  return {
    reason: { type: 'place', name: place.name, distanceKm: distance, maxDistanceKm: max, ok, dealBreaker: place.dealBreaker },
    sub: placeSubScore(distance, max),
    ok,
  };
}

function supermarketResult(criterion: NonNullable<ListingCriteria['supermarket']>, lookup: StoreLookup | undefined) {
  const { dealBreaker } = criterion;
  const limit = criterion.value.minutes;
  if (!lookup || lookup.status === 'outside') return { reason: { type: 'supermarket-unknown', dealBreaker } as Reason, sub: null, ok: true };
  if (lookup.status === 'none') return { reason: { type: 'supermarket', limit, ok: false, dealBreaker } as Reason, sub: 0, ok: false };
  const minutes = Math.max(1, Math.round(walkMinutes(lookup.meters)));
  const ok = minutes <= limit;
  const store = { name: lookup.name, size: lookup.size, ...(lookup.price ? { price: lookup.price } : {}), minutes };
  return { reason: { type: 'supermarket', limit, store, ok, dealBreaker } as Reason, sub: overLimit(minutes, limit, limit), ok };
}

export function scoreListing(listing: Listing, context: ScoringContext, nearby: Nearby = {}): ScoreResult {
  const result = scoreCriteria(listing, context, nearby);
  // Shops around: information, whenever something was scored; kinds already in a criterion left out.
  if (nearby.shopsSummary?.status === 'found' && result.score !== null) {
    const checked = new Set<string>([...(context.criteria?.shops?.value.kinds ?? []), ...(context.criteria?.supermarket ? (['grocery'] as const) : [])]);
    const items = Object.entries(nearby.shopsSummary.meters)
      .filter(([kind]) => !checked.has(kind as SummaryKind))
      .map(([kind, meters]) => ({ kind: kind as SummaryKind, minutes: Math.max(1, Math.round(walkMinutes(meters))) }))
      .sort((a, b) => a.minutes - b.minutes);
    if (items.length) result.reasons.push({ type: 'shops-around', items });
    const market = nearby.shopsSummary.market;
    if (market && !context.criteria?.shops?.value.kinds.includes('market')) {
      result.reasons.push({ type: 'market-nearby', name: market.name, minutes: Math.max(1, Math.round(walkMinutes(market.meters))), ...(market.days ? { days: market.days } : {}) });
    }
  }
  // Coverage notice: no shops data where the listing is (outside the chosen city).
  if (nearby.shopsSummary?.status === 'outside' && result.score !== null) result.reasons.push({ type: 'around-unknown' });
  // Parks, health, sport, culture around: information, kinds already in the criterion left out.
  if (nearby.shopsSummary?.status === 'found' && nearby.shopsSummary.amenities && result.score !== null) {
    const checked = new Set<string>(context.criteria?.amenities?.value.kinds ?? []);
    const items = Object.entries(nearby.shopsSummary.amenities)
      .filter(([kind]) => !checked.has(kind))
      .map(([kind, meters]) => ({ kind: kind as Amenity, minutes: Math.max(1, Math.round(walkMinutes(meters))) }))
      .sort((a, b) => a.minutes - b.minutes);
    if (items.length) result.reasons.push({ type: 'amenities-around', items });
  }
  // Recorded energy ratings of the building: information, exact positions only.
  if (nearby.energy?.status === 'found' && nearby.energy.building && result.score !== null && listing.location && !listing.location.approximate && !context.criteria?.energyBill) {
    const summary = summarizeDpe(nearby.energy.building, listing);
    if (summary) result.reasons.push({ type: 'energy-records', ...summary });
  }
  // Price per m² against the sales nearby: information, listings for sale.
  if (nearby.market?.status === 'found' && result.score !== null && isForSale(listing) && !context.criteria?.marketGap) {
    const summary = summarizeMarket(nearby.market.sales, listing);
    if (summary) result.reasons.push({ type: 'market', ...summary });
  }
  // Risks at the position: information.
  if (nearby.risks?.status === 'found' && result.score !== null && listing.location && !context.criteria?.risks) {
    result.reasons.push({ type: 'risks', risks: nearby.risks.risks, approximate: listing.location.approximate });
  }
  // Population density: information at the end, whenever something was scored.
  if (nearby.density?.status === 'found' && result.score !== null) {
    result.reasons.push({ type: 'density', perKm2: nearby.density.perKm2, level: densityLevel(nearby.density.perKm2, context.advanced?.density) });
  } else if (nearby.density?.status === 'outside' && result.score !== null) {
    result.reasons.push({ type: 'density-unknown' });
  }
  return result;
}

function scoreCriteria(listing: Listing, context: ScoringContext, nearby: Nearby): ScoreResult {
  const { places, zones, thresholds, criteria } = context;
  const criterionKeys = activeCriteria(criteria);
  const usesLocation = needsLocation(context);
  if (!usesLocation && criterionKeys.length === 0) {
    return { color: 'none', score: null, reasons: [{ type: 'no-criteria' }] };
  }
  if (usesLocation && !listing.location) {
    return { color: 'yellow', score: null, reasons: [{ type: 'location-unknown' }] };
  }

  const reasons: Reason[] = [];
  let dealBreakerFailed = false;
  let uncertain = false;
  const points = (level: 1 | 2 | 3) => weightPoints(level, context.advanced);
  let weighted = 0;
  let totalWeight = 0;

  // Listing criteria.
  for (const key of criterionKeys) {
    const criterion = criteria![key]!;
    const actual = criterionActual(key, listing);
    if (actual === undefined) {
      reasons.push({ type: 'criterion-unknown', key, dealBreaker: criterion.dealBreaker });
      if (criterion.dealBreaker) uncertain = true;
      continue;
    }
    const sub = criterionSubScore(key, actual, criterion.value);
    const ok = sub === 1;
    reasons.push({ type: 'criterion', key, actual, limit: criterion.value, ok, dealBreaker: criterion.dealBreaker });
    if (!ok && criterion.dealBreaker) dealBreakerFailed = true;
    weighted += sub * points(criterion.weight);
    totalWeight += points(criterion.weight);
  }

  // Listing criteria only: the position does not matter.
  if (!usesLocation || !listing.location) return finish(undefined, reasons, weighted, totalWeight, dealBreakerFailed, uncertain, thresholds);
  const point = listing.location.lngLat;

  // Areas: hard filters.
  // The places' area means nothing without places: left out then.
  const activeZones = zones.filter((z) => z.shape.type !== 'places' || places.length > 0);
  const includeZones = activeZones.filter((z) => z.kind === 'include');
  if (includeZones.length > 0) {
    const inside = includeZones.find((z) => isInZone(point, z, { places, isochrones: context.isochrones, bikeKmh: context.advanced?.bikeKmh }));
    if (inside) reasons.push({ type: 'zone-inside', name: inside.name });
    else {
      reasons.push({ type: 'zone-outside-all' });
      dealBreakerFailed = true;
    }
  }
  for (const zone of activeZones.filter((z) => z.kind === 'exclude')) {
    if (isInZone(point, zone, { places, isochrones: context.isochrones, bikeKmh: context.advanced?.bikeKmh })) {
      reasons.push({ type: 'zone-excluded', name: zone.name });
      dealBreakerFailed = true;
    }
  }

  // Places: weighted distance / travel time score. Shown before the listing criteria.
  const placeReasons: Reason[] = [];
  for (const place of places) {
    const { reason, sub, ok } = placeResult(place, point, context.isochrones, context.advanced?.bikeKmh);
    placeReasons.push(reason);
    if (!ok && place.dealBreaker) dealBreakerFailed = true;
    weighted += sub * points(place.weight);
    totalWeight += points(place.weight);
  }

  // Grocery store nearby: listed with the listing criteria.
  const supermarket = criteria?.supermarket;
  if (supermarket) {
    const { reason, sub, ok } = supermarketResult(supermarket, nearby.store);
    reasons.push(reason);
    if (sub === null) {
      if (supermarket.dealBreaker) uncertain = true;
    } else {
      if (!ok && supermarket.dealBreaker) dealBreakerFailed = true;
      weighted += sub * points(supermarket.weight);
      totalWeight += points(supermarket.weight);
    }
  }
  // Food shops: one line per kind; the criterion's sub-score is their average.
  const shops = criteria?.shops;
  if (shops) {
    const lookup = nearby.shops;
    const { dealBreaker, value } = shops;
    if (!lookup || lookup.status === 'outside') {
      reasons.push({ type: 'shops-unknown', dealBreaker });
      if (dealBreaker) uncertain = true;
    } else {
      let sum = 0;
      let allOk = true;
      for (const kind of value.kinds) {
        const found = lookup.shops[kind];
        const minutes = found ? Math.max(1, Math.round(walkMinutes(found.meters))) : undefined;
        const ok = minutes !== undefined && minutes <= value.minutes;
        allOk &&= ok;
        sum += minutes === undefined ? 0 : overLimit(minutes, value.minutes, value.minutes);
        reasons.push({ type: 'shop', kind, limit: value.minutes, ...(found ? { shop: { name: found.name, minutes: minutes!, ...(found.days ? { days: found.days } : {}) } } : {}), ok, dealBreaker });
      }
      if (!allOk && dealBreaker) dealBreakerFailed = true;
      weighted += (sum / value.kinds.length) * points(shops.weight);
      totalWeight += points(shops.weight);
    }
  }
  // Parks, health, sport, culture: one line per kind; the criterion's sub-score is their average.
  const amenities = criteria?.amenities;
  if (amenities) {
    const lookup = nearby.amenities;
    const { dealBreaker, value } = amenities;
    if (!lookup || lookup.status === 'outside') {
      reasons.push({ type: 'amenities-unknown', dealBreaker });
      if (dealBreaker) uncertain = true;
    } else {
      let sum = 0;
      let allOk = true;
      for (const kind of value.kinds) {
        const found = lookup.places[kind];
        const minutes = found ? Math.max(1, Math.round(walkMinutes(found.meters))) : undefined;
        const ok = minutes !== undefined && minutes <= value.minutes;
        allOk &&= ok;
        sum += minutes === undefined ? 0 : overLimit(minutes, value.minutes, value.minutes);
        reasons.push({ type: 'amenity', kind, limit: value.minutes, ...(found ? { place: { name: found.name, minutes: minutes! } } : {}), ok, dealBreaker });
      }
      if (!allOk && dealBreaker) dealBreakerFailed = true;
      weighted += (sum / value.kinds.length) * points(amenities.weight);
      totalWeight += points(amenities.weight);
    }
  }
  // Metro, RER, tram: the nearest station of the lines picked.
  const stations = criteria?.stations;
  if (stations) {
    const lookup = nearby.stations;
    const { dealBreaker, value } = stations;
    if (!lookup || lookup.status === 'outside') {
      reasons.push({ type: 'stations-unknown', dealBreaker });
      if (dealBreaker) uncertain = true;
    } else {
      const found = lookup.station;
      const minutes = found ? Math.max(1, Math.round(walkMinutes(found.meters))) : undefined;
      const ok = minutes !== undefined && minutes <= value.minutes;
      reasons.push({ type: 'station', limit: value.minutes, ...(found ? { station: { name: found.name, lines: found.lines, minutes: minutes! } } : {}), ok, dealBreaker });
      if (!ok && dealBreaker) dealBreakerFailed = true;
      weighted += (minutes === undefined ? 0 : overLimit(minutes, value.minutes, value.minutes)) * points(stations.weight);
      totalWeight += points(stations.weight);
    }
  }
  // Noise: listed with the listing criteria.
  const noise = criteria?.noise;
  if (noise) {
    const lookup = nearby.noise;
    if (!lookup || lookup.status === 'outside') {
      reasons.push({ type: 'noise-unknown', dealBreaker: noise.dealBreaker });
      if (noise.dealBreaker) uncertain = true;
    } else {
      const ok = lookup.level <= noise.value;
      reasons.push({
        type: 'noise',
        level: lookup.level,
        limit: noise.value,
        ok,
        dealBreaker: noise.dealBreaker,
        ...(lookup.night !== undefined ? { night: lookup.night } : {}),
        ...(lookup.air ? { air: true as const } : {}),
      });
      if (!ok && noise.dealBreaker) dealBreakerFailed = true;
      weighted += overLimit(lookup.level, noise.value, 10) * points(noise.weight);
      totalWeight += points(noise.weight);
    }
  }
  const vibe = criteria?.vibe;
  if (vibe) {
    const lookup = nearby.vibe;
    if (!lookup || lookup.status === 'outside') {
      reasons.push({ type: 'vibe-unknown', dealBreaker: vibe.dealBreaker });
      if (vibe.dealBreaker) uncertain = true;
    } else {
      const actual = classifyVibe(lookup.bars, lookup.food, lookup.late, context.advanced?.vibe);
      const sub = vibeSubScore(actual, vibe.value);
      const ok = sub === 1;
      reasons.push({ type: 'vibe', vibe: actual, bars: lookup.bars, food: lookup.food, late: lookup.late, wanted: vibe.value, ok, dealBreaker: vibe.dealBreaker });
      if (!ok && vibe.dealBreaker) dealBreakerFailed = true;
      weighted += sub * points(vibe.weight);
      totalWeight += points(vibe.weight);
    }
  }
  // Online criteria (SCORE-08): checked on the listing page, where the sources are asked.
  for (const item of onlineResults(listing, criteria, nearby)) {
    reasons.push(item.reason);
    if (item.sub === null) {
      if (item.uncertain) uncertain = true;
      continue;
    }
    if (!item.ok && item.dealBreaker) dealBreakerFailed = true;
    weighted += item.sub * points(item.weight);
    totalWeight += points(item.weight);
  }
  return finish(listing.location, reorder(reasons, placeReasons), weighted, totalWeight, dealBreakerFailed, uncertain, thresholds);
}

type OnlineResult = { reason: Reason; weight: 1 | 2 | 3; dealBreaker: boolean } & ({ sub: number; ok: boolean } | { sub: null; uncertain: boolean });

/** Lowest risk level refused, and the levels it refuses. */
const REFUSED: Record<RiskLimit, readonly string[]> = { high: ['high'], medium: ['high', 'medium'] };

/**
 * The online criteria the user set: price against the sales nearby (listings for sale only), risks
 * at the address, energy bill of the building's records (exact positions only). Not known: a line
 * saying why; a deal-breaker then keeps the listing page from green (not a result card, where the
 * sources are never asked).
 */
function onlineResults(listing: Listing, criteria: ListingCriteria | undefined, nearby: Nearby): OnlineResult[] {
  const results: OnlineResult[] = [];
  const unknown = (key: OnlineCriterionKey, criterion: { weight: 1 | 2 | 3; dealBreaker: boolean }, source: 'market' | 'risks' | 'energy', why?: 'approximate' | 'none'): OnlineResult => {
    const reason: Reason = {
      type: 'online-unknown',
      key,
      why: !nearby.listingPage ? 'card' : (why ?? (nearby.pending?.includes(source) ? 'pending' : 'none')),
      dealBreaker: criterion.dealBreaker,
    };
    return { reason, sub: null, uncertain: nearby.listingPage === true && criterion.dealBreaker, weight: criterion.weight, dealBreaker: criterion.dealBreaker };
  };
  const marketGap = criteria?.marketGap;
  // A rental: the sales say nothing about it.
  if (marketGap && isForSale(listing)) {
    const summary = nearby.listingPage && nearby.market?.status === 'found' ? summarizeMarket(nearby.market.sales, listing) : null;
    if (summary?.gap === undefined) results.push(unknown('marketGap', marketGap, 'market'));
    else {
      const ok = summary.gap <= marketGap.value;
      results.push({
        reason: { type: 'market', ...summary, limit: marketGap.value, ok, dealBreaker: marketGap.dealBreaker },
        sub: overLimit(summary.gap, marketGap.value, 25),
        ok,
        weight: marketGap.weight,
        dealBreaker: marketGap.dealBreaker,
      });
    }
  }
  const risks = criteria?.risks;
  if (risks) {
    if (!nearby.listingPage || nearby.risks?.status !== 'found' || !listing.location) results.push(unknown('risks', risks, 'risks'));
    else {
      const ok = !nearby.risks.risks.some(([, level]) => REFUSED[risks.value].includes(level));
      results.push({
        reason: { type: 'risks', risks: nearby.risks.risks, approximate: listing.location.approximate, limit: risks.value, ok, dealBreaker: risks.dealBreaker },
        sub: ok ? 1 : 0,
        ok,
        weight: risks.weight,
        dealBreaker: risks.dealBreaker,
      });
    }
  }
  const energyBill = criteria?.energyBill;
  if (energyBill) {
    const exact = listing.location && !listing.location.approximate;
    const building = nearby.energy?.status === 'found' ? nearby.energy.building : null;
    const summary = nearby.listingPage && exact && building ? summarizeDpe(building, listing) : null;
    const own = summary?.match?.cost;
    const bill = own ?? summary?.cost?.perYear;
    if (bill === undefined) {
      results.push(unknown('energyBill', energyBill, 'energy', nearby.listingPage && !exact ? 'approximate' : undefined));
    } else {
      const ok = bill <= energyBill.value;
      results.push({
        reason: { type: 'energy-bill', bill, own: own !== undefined, limit: energyBill.value, ok, dealBreaker: energyBill.dealBreaker },
        sub: overLimit(bill, energyBill.value, energyBill.value * 0.5),
        ok,
        weight: energyBill.weight,
        dealBreaker: energyBill.dealBreaker,
      });
    }
    // The building's records stay an information line.
    if (summary) results.push({ reason: { type: 'energy-records', ...summary }, sub: null, uncertain: false, weight: energyBill.weight, dealBreaker: false });
  }
  return results;
}

/** Areas, then places, then listing criteria. */
function reorder(reasons: Reason[], placeReasons: Reason[]): Reason[] {
  const isCriterion = (r: Reason) =>
    r.type === 'criterion' ||
    r.type === 'criterion-unknown' ||
    r.type === 'supermarket' ||
    r.type === 'supermarket-unknown' ||
    r.type === 'shop' ||
    r.type === 'shops-unknown' ||
    r.type === 'amenity' ||
    r.type === 'amenities-unknown' ||
    r.type === 'station' ||
    r.type === 'stations-unknown' ||
    r.type === 'noise' ||
    r.type === 'noise-unknown' ||
    r.type === 'vibe' ||
    r.type === 'vibe-unknown' ||
    ((r.type === 'market' || r.type === 'risks') && r.ok !== undefined) ||
    r.type === 'energy-bill' ||
    r.type === 'online-unknown';
  return [...reasons.filter((r) => !isCriterion(r)), ...placeReasons, ...reasons.filter(isCriterion)];
}

function finish(
  location: Listing['location'],
  reasons: Reason[],
  weighted: number,
  totalWeight: number,
  dealBreakerFailed: boolean,
  uncertain: boolean,
  thresholds: ScoringContext['thresholds'],
): ScoreResult {
  // Only areas and all of them satisfied → full score.
  const score = totalWeight > 0 ? Math.round((weighted / totalWeight) * 100) : dealBreakerFailed ? 0 : 100;

  let color: BadgeColor;
  if (dealBreakerFailed || score < thresholds.red) color = 'red';
  else if (score >= thresholds.green) color = 'green';
  else color = 'yellow';
  // A deal-breaker the listing says nothing about: cannot be sure.
  if (uncertain && color === 'green') color = 'yellow';

  if (location?.source === 'manual') reasons.unshift({ type: 'location-manual' });
  else if (location?.source === 'dpe') {
    reasons.unshift({ type: 'location-dpe', address: location.label ?? '', exact: !location.approximate });
    if (location.approximate && color === 'green') color = 'yellow';
  } else if (location?.approximate) {
    reasons.unshift(
      location.source === 'street'
        ? { type: 'location-approximate', source: 'street', ...(location.label ? { street: location.label } : {}) }
        : { type: 'location-approximate', source: location.source === 'district' ? 'district' : 'area' },
    );
    if (color === 'green') color = 'yellow';
  }

  return { color, score, reasons };
}

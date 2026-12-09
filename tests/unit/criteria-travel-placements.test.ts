/**
 * v0.12 features: listing criteria (MAP-06), travel times with isochrones (MAP-03) and listings
 * placed by hand (GEO-04): profile format, scoring, storage helpers and badge texts.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { defaultAdvanced } from '@/lib/advanced';
import { describeReason } from '@/lib/badge';
import type { LngLat } from '@/lib/geo';
import {
  commuteDatetime,
  fallbackDistanceKm,
  fetchIsochrone,
  IsochroneError,
  isInIsochrone,
  isochroneKey,
  isochroneUrl,
  parseIsochrone,
  sanitizeIsochrones,
  type Isochrone,
} from '@/lib/isochrone';
import type { Listing } from '@/lib/listing';
import { rememberLocation, resolveListingLocation } from '@/lib/locate';
import { isMessage } from '@/lib/messages';
import {
  MAX_PLACEMENTS,
  addPlacement,
  parsePlacementHash,
  placementHash,
  sanitizePlacements,
  sanitizeTarget,
  type ListingPlacement,
  placedByHand,
  sanitizeFacts,
} from '@/lib/placements';
import { fetchNearby } from '@/lib/nearby';
import { DEFAULT_THRESHOLDS, sanitizeCriteria, sanitizePlace, sanitizeProfile, type ListingCriteria, type Place } from '@/lib/profile';
import { activeCriteria, criterionSubScore, needsLocation, scoreListing, type Reason } from '@/lib/scoring';

const SORBONNE: LngLat = [2.3434, 48.8487];
const JUSSIEU: LngLat = [2.3555, 48.8459];
const VINCENNES: LngLat = [2.4378, 48.8473];

const isochroneJson = JSON.parse(readFileSync(resolve(import.meta.dirname, '../fixtures/api/isochrone-pedestrian-15min.json'), 'utf8'));

describe('profile format', () => {
  it('reads profiles from before v0.12 (no criteria, no travel time)', () => {
    const old = { places: [{ id: 'p', name: 'Work', lngLat: SORBONNE, maxDistanceKm: 3, dealBreaker: false, weight: 2 }], zones: [] };
    const profile = sanitizeProfile(old);
    expect(profile.criteria).toEqual({});
    expect(profile.places[0]!.travel).toBeUndefined();
  });

  it('keeps valid criteria, clamps values and drops invalid ones', () => {
    expect(
      sanitizeCriteria({
        maxPrice: { value: 1500, dealBreaker: true, weight: 3 },
        minSurface: { value: -5, dealBreaker: 'yes', weight: 9 },
        minRooms: { value: 'three' },
        energyClass: { value: 'H' },
        maxPricePerM2: { value: 40, dealBreaker: false, weight: 1 },
        unknown: { value: 1 },
      }),
    ).toEqual({
      maxPrice: { value: 1500, dealBreaker: true, weight: 3 },
      minSurface: { value: 1, dealBreaker: false, weight: 2 },
      maxPricePerM2: { value: 40, dealBreaker: false, weight: 1 },
    });
    expect(sanitizeCriteria('nope')).toEqual({});
  });

  it('keeps a travel time on a place, clamped, and drops an invalid one', () => {
    const base = { id: 'p', name: 'Work', lngLat: SORBONNE, maxDistanceKm: 3, dealBreaker: false, weight: 2 };
    expect(sanitizePlace({ ...base, travel: { mode: 'walk', minutes: 500 } })?.travel).toEqual({ mode: 'walk', minutes: 90 });
    expect(sanitizePlace({ ...base, travel: { mode: 'car', minutes: 12.4 } })?.travel).toEqual({ mode: 'car', minutes: 12 });
    expect(sanitizePlace({ ...base, travel: { mode: 'rocket', minutes: 5 } })?.travel).toBeUndefined();
  });
});

describe('isochrones', () => {
  const travelPlace = { lngLat: [2.3522, 48.8466] as LngLat, travel: { mode: 'walk' as const, minutes: 15 } };

  it('reads the service answer (saved real response)', () => {
    const rings = parseIsochrone(isochroneJson)!;
    expect(rings).toHaveLength(1);
    expect(rings[0]!.length).toBeGreaterThan(10);
    // Closing point dropped.
    expect(rings[0]![0]).not.toEqual(rings[0]![rings[0]!.length - 1]);
    expect(isInIsochrone(travelPlace.lngLat, { rings })).toBe(true);
    expect(isInIsochrone(JUSSIEU, { rings })).toBe(true); // ~0.4 km away
    expect(isInIsochrone(VINCENNES, { rings })).toBe(false); // ~6 km away
  });

  it('reads multipolygons and rejects answers without an area', () => {
    const square = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
    expect(parseIsochrone({ geometry: { type: 'MultiPolygon', coordinates: [[square], [square]] } })).toHaveLength(2);
    expect(parseIsochrone({ geometry: { type: 'Point', coordinates: [0, 0] } })).toBeNull();
    expect(parseIsochrone(null)).toBeNull();
  });

  it('asks the IGN service for the right travel mode and time', () => {
    const url = new URL(isochroneUrl([2.35, 48.85], { mode: 'car', minutes: 20 }));
    expect(url.origin + url.pathname).toBe('https://data.geopf.fr/navigation/isochrone');
    expect(url.searchParams.get('profile')).toBe('car');
    expect(url.searchParams.get('costValue')).toBe('1200');
    expect(url.searchParams.get('point')).toBe('2.35,48.85');
  });

  it('asks for a cycling area as the distance ridden on the pedestrian network, keyed by its speed', () => {
    const bike = { mode: 'bike' as const, minutes: 20 };
    const url = new URL(isochroneUrl([2.35, 48.85], bike, 0, 18));
    expect(url.searchParams.get('profile')).toBe('pedestrian');
    expect(url.searchParams.get('costType')).toBe('distance');
    expect(url.searchParams.get('distanceUnit')).toBe('meter');
    expect(url.searchParams.get('costValue')).toBe('6000');
    expect(url.searchParams.has('timeUnit')).toBe(false);
    // Capped at what the service takes (50 km).
    expect(new URL(isochroneUrl([2.35, 48.85], { mode: 'bike', minutes: 90 }, 0, 35)).searchParams.get('costValue')).toBe('50000');
    // A new speed is a new area; the default is 15 km/h.
    const place = { lngLat: [2.35, 48.85] as LngLat, travel: bike };
    expect(isochroneKey(place, 18)).not.toBe(isochroneKey(place, 15));
    expect(isochroneKey(place)).toBe(isochroneKey(place, 15));
    expect(isochroneKey({ ...place, travel: { mode: 'walk', minutes: 20 } }, 18)).toBe(isochroneKey({ ...place, travel: { mode: 'walk', minutes: 20 } }));
    // Straight line meanwhile: 3/4 of the distance ridden.
    expect(fallbackDistanceKm(bike)).toBeCloseTo(3.75);
    expect(fallbackDistanceKm(bike, 20)).toBeCloseTo(5);
  });

  it('fetches and keys an isochrone, and fails on service errors', async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify(isochroneJson)));
    const isochrone = await fetchIsochrone(travelPlace, ok as unknown as typeof fetch, undefined, 42);
    expect(isochrone).toMatchObject({ key: isochroneKey(travelPlace), at: 42 });
    const failing = vi.fn(async () => new Response('', { status: 503 }));
    await expect(fetchIsochrone(travelPlace, failing as unknown as typeof fetch)).rejects.toThrow();
  });

  describe('public transport (PRIM / Navitia)', () => {
    const transitPlace = { lngLat: [2.3522, 48.8466] as LngLat, travel: { mode: 'transit' as const, minutes: 30 } };
    const square = [[2.3, 48.8], [2.4, 48.8], [2.4, 48.9], [2.3, 48.9], [2.3, 48.8]];
    const navitia = { isochrones: [{ max_duration: 1800, geojson: { type: 'MultiPolygon', coordinates: [[square], [square]] } }] };

    it('departs next Tuesday at 8:30, local time', () => {
      expect(commuteDatetime(new Date(2026, 11, 1, 12).getTime())).toBe('20261208T083000'); // a Tuesday → next week
      expect(commuteDatetime(new Date(2026, 11, 3, 12).getTime())).toBe('20261208T083000'); // Thursday
      expect(commuteDatetime(new Date(2026, 11, 7, 12).getTime())).toBe('20261208T083000'); // Monday
    });

    it('asks PRIM for the reachable area from the place', () => {
      const url = new URL(isochroneUrl(transitPlace.lngLat, transitPlace.travel, new Date(2026, 11, 3).getTime()));
      expect(url.origin + url.pathname).toBe('https://prim.iledefrance-mobilites.fr/marketplace/v2/navitia/isochrones/isochrones');
      expect(url.searchParams.get('from')).toBe('2.3522;48.8466');
      expect(url.searchParams.get('max_duration')).toBe('1800');
      expect(url.searchParams.get('datetime')).toBe('20261208T083000');
    });

    it('reads Navitia isochrones', () => {
      expect(parseIsochrone(navitia)).toHaveLength(2);
      expect(parseIsochrone({ isochrones: [] })).toBeNull();
    });

    it('sends the API key to PRIM only, and says why it failed', async () => {
      const ok = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(navitia)));
      const isochrone = await fetchIsochrone(transitPlace, ok as unknown as typeof fetch, undefined, 42, 'secret');
      expect(isochrone.key).toBe(isochroneKey(transitPlace));
      expect(ok.mock.calls[0]![1]).toMatchObject({ headers: { apiKey: 'secret' } });

      const walk = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(isochroneJson)));
      await fetchIsochrone(travelPlace, walk as unknown as typeof fetch, undefined, 42, 'secret');
      expect(JSON.stringify(walk.mock.calls[0]![1])).not.toContain('secret');

      const code = (promise: Promise<unknown>) => promise.then(() => 'ok', (e: unknown) => (e instanceof IsochroneError ? e.code : 'other'));
      expect(await code(fetchIsochrone(transitPlace, ok as unknown as typeof fetch))).toBe('no-key');
      const status = (n: number) => (async () => new Response('', { status: n })) as unknown as typeof fetch;
      expect(await code(fetchIsochrone(transitPlace, status(401), undefined, 0, 'bad'))).toBe('key-refused');
      expect(await code(fetchIsochrone(transitPlace, status(429), undefined, 0, 'k'))).toBe('quota');
      expect(await code(fetchIsochrone(transitPlace, status(404), undefined, 0, 'k'))).toBe('failed');
    });

    it('keeps the mode in profiles, and falls back to 12 km/h', () => {
      expect(fallbackDistanceKm({ mode: 'transit', minutes: 30 })).toBe(6);
      const place = sanitizePlace({ id: 'p', name: 'Work', lngLat: [2.35, 48.85], maxDistanceKm: 2, weight: 2, dealBreaker: false, travel: { mode: 'transit', minutes: 40 } });
      expect(place?.travel).toEqual({ mode: 'transit', minutes: 40 });
    });

    it('describes the result on the badge', () => {
      const reason: Reason = { type: 'place-travel', name: 'Work', mode: 'transit', minutes: 30, ok: true, dealBreaker: false };
      expect(describeReason(reason, 'en')).toBe('Work: under 30 min by public transport');
      expect(describeReason(reason, 'fr')).toBe('Work : moins de 30 min en transports');
    });
  });

  it('changes key when the mode, the time or the position changes', () => {
    const key = isochroneKey(travelPlace);
    expect(isochroneKey({ ...travelPlace, travel: { mode: 'car', minutes: 15 } })).not.toBe(key);
    expect(isochroneKey({ ...travelPlace, travel: { mode: 'walk', minutes: 20 } })).not.toBe(key);
    expect(isochroneKey({ ...travelPlace, lngLat: [2.36, 48.8466] })).not.toBe(key);
  });

  it('validates stored isochrones', () => {
    const stored = { a: { key: 'k', at: 1, rings: [[[0, 0], [1, 0], [1, 1]]] }, b: { key: 'k', at: 1, rings: [[[0, 0]]] }, c: 'x' };
    expect(Object.keys(sanitizeIsochrones(stored))).toEqual(['a']);
    expect(sanitizeIsochrones(null)).toEqual({});
  });
});

describe('scoring with listing criteria', () => {
  const criteria: ListingCriteria = {
    maxPrice: { value: 1500, dealBreaker: false, weight: 2 },
    minSurface: { value: 40, dealBreaker: false, weight: 2 },
  };
  const context = (c: ListingCriteria, places: Place[] = []) => ({ places, zones: [], thresholds: DEFAULT_THRESHOLDS, criteria: c });

  it('scores criteria without any position (no place, no area)', () => {
    const listing: Listing = { id: 'x', price: 1400, surface: 45 };
    expect(needsLocation(context(criteria))).toBe(false);
    expect(scoreListing(listing, context(criteria))).toMatchObject({ color: 'green', score: 100 });
    // An approximate position does not matter when nothing depends on it.
    const approximate = { ...listing, location: { lngLat: SORBONNE, approximate: true, source: 'district' as const } };
    expect(scoreListing(approximate, context(criteria)).color).toBe('green');
  });

  it('degrades over budget and under surface, down to 0 at 25 % off', () => {
    expect(criterionSubScore('maxPrice', 1500, 1500)).toBe(1);
    expect(criterionSubScore('maxPrice', 1687.5, 1500)).toBeCloseTo(0.5);
    expect(criterionSubScore('maxPrice', 2000, 1500)).toBe(0);
    expect(criterionSubScore('minSurface', 35, 40)).toBeCloseTo(0.5);
    expect(criterionSubScore('minRooms', 1, 2)).toBeCloseTo(0.5);
    expect(criterionSubScore('energyClass', 'B', 'D')).toBe(1);
    expect(criterionSubScore('energyClass', 'E', 'D')).toBeCloseTo(0.5);
    expect(criterionSubScore('energyClass', 'G', 'D')).toBe(0);
  });

  it('turns red when a deal-breaker criterion is not met', () => {
    const strict = { ...criteria, maxPrice: { value: 1500, dealBreaker: true, weight: 2 as const } };
    const result = scoreListing({ id: 'x', price: 1600, surface: 50 }, context(strict));
    expect(result.color).toBe('red');
    expect(result.reasons).toContainEqual({ type: 'criterion', key: 'maxPrice', actual: 1600, limit: 1500, ok: false, dealBreaker: true });
  });

  it('skips what the listing does not say, but a missing deal-breaker keeps it from green', () => {
    const lenient = scoreListing({ id: 'x', surface: 50 }, context(criteria));
    expect(lenient).toMatchObject({ color: 'green', score: 100 });
    expect(lenient.reasons).toContainEqual({ type: 'criterion-unknown', key: 'maxPrice', dealBreaker: false });
    const strict = scoreListing({ id: 'x', surface: 50 }, context({ ...criteria, maxPrice: { value: 1500, dealBreaker: true, weight: 2 } }));
    expect(strict.color).toBe('yellow');
  });

  it('computes the price per m² and checks the energy class', () => {
    const c: ListingCriteria = {
      maxPricePerM2: { value: 30, dealBreaker: false, weight: 1 },
      energyClass: { value: 'D', dealBreaker: true, weight: 1 },
    };
    const result = scoreListing({ id: 'x', price: 1200, surface: 40, energyClass: 'F' }, context(c));
    expect(result.reasons).toContainEqual({ type: 'criterion', key: 'maxPricePerM2', actual: 30, limit: 30, ok: true, dealBreaker: false });
    expect(result.color).toBe('red');
  });

  it('combines places and criteria in one weighted score, areas and places first', () => {
    const work: Place = { id: 'w', name: 'Work', lngLat: SORBONNE, maxDistanceKm: 3, dealBreaker: false, weight: 2 };
    const listing: Listing = { id: 'x', price: 2000, surface: 45, location: { lngLat: JUSSIEU, approximate: false, source: 'address' } };
    const result = scoreListing(listing, context(criteria, [work]));
    // Place 1 (w2), price 0 (w2), surface 1 (w2) → 67.
    expect(result.score).toBe(67);
    expect(result.reasons.map((r) => r.type)).toEqual(['place', 'criterion', 'criterion']);
  });

  it('lists the criteria the user turned on', () => {
    expect(activeCriteria(criteria)).toEqual(['maxPrice', 'minSurface']);
    expect(activeCriteria(undefined)).toEqual([]);
  });
});

describe('scoring with travel times', () => {
  const rings = parseIsochrone(isochroneJson)!;
  const work: Place = {
    id: 'w',
    name: 'Work',
    lngLat: [2.3522, 48.8466],
    maxDistanceKm: 50,
    dealBreaker: true,
    weight: 2,
    travel: { mode: 'walk', minutes: 15 },
  };
  const iso: Isochrone = { key: isochroneKey({ lngLat: work.lngLat, travel: work.travel! }), rings, at: 1 };
  const at = (lngLat: LngLat): Listing => ({ id: 'x', location: { lngLat, approximate: false, source: 'address' } });
  const context = (isochrones: Record<string, Isochrone>) => ({ places: [work], zones: [], thresholds: DEFAULT_THRESHOLDS, isochrones });

  it('is full score inside the isochrone, red outside when a deal-breaker', () => {
    expect(scoreListing(at(JUSSIEU), context({ w: iso }))).toMatchObject({
      color: 'green',
      score: 100,
      reasons: [{ type: 'place-travel', name: 'Work', mode: 'walk', minutes: 15, ok: true, dealBreaker: true }],
    });
    expect(scoreListing(at(VINCENNES), context({ w: iso }))).toMatchObject({ color: 'red', score: 0 });
  });

  it('falls back to a straight line at walking speed while the isochrone is missing or stale', () => {
    expect(fallbackDistanceKm({ mode: 'walk', minutes: 20 })).toBeCloseTo(1.5);
    const missing = scoreListing(at(JUSSIEU), context({}));
    expect(missing.reasons[0]).toMatchObject({ type: 'place', maxDistanceKm: fallbackDistanceKm(work.travel!) });
    const stale = scoreListing(at(JUSSIEU), context({ w: { ...iso, key: 'car|15|0,0' } }));
    expect(stale.reasons[0]!.type).toBe('place');
  });

  it('scores a cycling place with the area of the current speed only', () => {
    const cyclist: Place = { ...work, travel: { mode: 'bike', minutes: 15 } };
    const bikeIso: Isochrone = { key: isochroneKey({ lngLat: work.lngLat, travel: cyclist.travel! }, 18), rings, at: 1 };
    const withSpeed = (kmh: number) => ({ places: [cyclist], zones: [], thresholds: DEFAULT_THRESHOLDS, isochrones: { w: bikeIso }, advanced: { ...defaultAdvanced(), bikeKmh: kmh } });
    expect(scoreListing(at(JUSSIEU), withSpeed(18)).reasons[0]).toMatchObject({ type: 'place-travel', mode: 'bike', minutes: 15, ok: true });
    // Another speed: the stored area is stale, the straight line stands in.
    expect(scoreListing(at(JUSSIEU), withSpeed(15)).reasons[0]).toMatchObject({ type: 'place', maxDistanceKm: fallbackDistanceKm(cyclist.travel!, 15) });
  });
});

describe('listings placed by hand', () => {
  const placement: ListingPlacement = { lngLat: JUSSIEU, label: 'Studio', at: 5 };

  it('beat every other position source, and are never cached as remembered positions', () => {
    const listing: Listing = { id: 'x', location: { lngLat: SORBONNE, approximate: true, source: 'area' } };
    expect(resolveListingLocation(listing, {}, null, { x: placement })).toEqual({ lngLat: JUSSIEU, approximate: false, source: 'manual' });
    expect(resolveListingLocation(listing, {}, null, {})).toEqual(listing.location);
    expect(rememberLocation({}, 'x', { lngLat: JUSSIEU, approximate: false, source: 'manual' })).toEqual({});
  });

  it('say so in the badge and are never shown as approximate', () => {
    const work: Place = { id: 'w', name: 'Work', lngLat: SORBONNE, maxDistanceKm: 3, dealBreaker: false, weight: 2 };
    const result = scoreListing(
      { id: 'x', location: { lngLat: JUSSIEU, approximate: false, source: 'manual' } },
      { places: [work], zones: [], thresholds: DEFAULT_THRESHOLDS },
    );
    expect(result.color).toBe('green');
    expect(result.reasons[0]).toEqual({ type: 'location-manual' });
  });

  it('validate stored placements and keep the most recent ones', () => {
    expect(sanitizePlacements({ a: placement, b: { lngLat: [999, 0] }, c: { ...placement, url: 'javascript:alert(1)' } })).toEqual({
      a: placement,
      c: placement,
    });
    let all: Record<string, ListingPlacement> = {};
    for (let i = 0; i <= MAX_PLACEMENTS; i++) all = addPlacement(all, `id${i}`, { ...placement, at: i });
    expect(Object.keys(all)).toHaveLength(MAX_PLACEMENTS);
    expect(all.id0).toBeUndefined();
  });

  it('keep the name, address and listing facts given (saved listings page), checked', () => {
    const named = { ...placement, name: '  Studio   near the castle ', address: '1 Place d’Armes, 78000 Versailles', facts: { price: 1200, surface: 31.5, rooms: 2.2, energyClass: 'D' } };
    expect(sanitizePlacements({ a: named }).a).toEqual({
      ...placement,
      name: 'Studio near the castle',
      address: '1 Place d’Armes, 78000 Versailles',
      facts: { price: 1200, surface: 31.5, rooms: 2, energyClass: 'D' },
    });
    expect(sanitizeFacts({ price: -3, surface: 'big', energyClass: 'Z' })).toBeNull();
    expect(sanitizePlacements({ a: { ...placement, name: '', facts: { price: Infinity } } }).a).toEqual(placement);
    const target = { id: 'lbc:1', label: 'L', facts: { price: 900, rooms: 1 } };
    expect(parsePlacementHash(placementHash(target))).toEqual(target);
  });

  it('use the position of a listing placed by hand, not of one only saved', () => {
    const listing: Listing = { id: 'lbc:9', location: { lngLat: [2.3, 48.8], approximate: true, source: 'area' } };
    const byHand = { lngLat: [2.31, 48.81] as LngLat, label: 'L', at: 1 };
    expect(resolveListingLocation(listing, {}, null, { 'lbc:9': byHand })).toEqual({ lngLat: [2.31, 48.81], approximate: false, source: 'manual' });
    expect(resolveListingLocation(listing, {}, null, { 'lbc:9': { ...byHand, source: 'estimate' } })).toEqual(listing.location);
    expect(sanitizePlacements({ a: { ...byHand, source: 'estimate' }, b: { ...byHand, source: 'bogus' } })).toEqual({ a: { ...byHand, source: 'estimate' }, b: byHand });
    expect(placedByHand({ ...byHand, source: 'address' })).toBe(false);
    expect(placedByHand(byHand)).toBe(true);
    expect(isMessage({ type: 'open-listings' })).toBe(true);
  });

  it('ask the background only for what the settings use around a listing', async () => {
    const asked: string[] = [];
    const send = async (message: { type: string }) => {
      asked.push(message.type);
      return message.type === 'density-at' ? { status: 'found', perKm2: 9000 } : null;
    };
    const profile = sanitizeProfile({ criteria: { noise: { value: 65, weight: 2 } }, advanced: { version: 4, lines: { nearbyShops: 'never', markets: 'never', nearbyAmenities: 'never' } } });
    const nearby = await fetchNearby(SORBONNE, profile, send as never);
    // Risks are never shown by default; sales nearby only for a listing for sale, energy ratings at an exact position.
    expect(asked.sort()).toEqual(['density-at', 'noise-at']);
    asked.length = 0;
    await fetchNearby(SORBONNE, profile, send as never, true, true);
    expect(asked.sort()).toEqual(['density-at', 'energy-at', 'market-at', 'noise-at']);
    const none = sanitizeProfile({ criteria: { noise: { value: 65, weight: 2 } }, advanced: { version: 4, lines: { nearbyShops: 'never', markets: 'never', nearbyAmenities: 'never', risks: 'never' } } });
    asked.length = 0;
    await fetchNearby(SORBONNE, none, send as never);
    expect(asked.sort()).toEqual(['density-at', 'noise-at']);
    expect(nearby).toEqual({ density: { status: 'found', perKm2: 9000 } });
  });

  it('travel to the settings page in its URL hash', () => {
    const target = { id: 'bienici:apimo-1', label: 'Appartement · 75016 Paris 16e', url: 'https://www.bienici.com/annonce/x', near: SORBONNE };
    expect(parsePlacementHash(placementHash(target))).toEqual(target);
    expect(parsePlacementHash('#other')).toBeNull();
    expect(parsePlacementHash('#place=%7Bbroken')).toBeNull();
    expect(sanitizeTarget({ id: 'x', label: 'L', url: 'ftp://x', near: [500, 0] })).toEqual({ id: 'x', label: 'L' });
    expect(isMessage({ type: 'place-listing', target })).toBe(true);
    expect(isMessage({ type: 'place-listing' })).toBe(false);
  });
});

describe('badge texts', () => {
  const texts = (reason: Reason) => [describeReason(reason, 'en'), describeReason(reason, 'fr')];

  it('describe criteria, travel times and placements in both languages', () => {
    expect(texts({ type: 'criterion', key: 'maxPrice', actual: 1600, limit: 1500, ok: false, dealBreaker: true })).toEqual([
      'Price 1,600 € (max 1,500 €): not met (deal-breaker)',
      // French groups thousands with a narrow no-break space.
      'Prix 1\u202f600 € (max 1\u202f500 €) : non respecté (éliminatoire)',
    ]);
    expect(describeReason({ type: 'criterion', key: 'energyClass', actual: 'C', limit: 'D', ok: true, dealBreaker: false }, 'en')).toBe(
      'Energy class C (worst accepted D)',
    );
    expect(describeReason({ type: 'criterion-unknown', key: 'minSurface', dealBreaker: false }, 'en')).toBe('Surface: not given in the listing');
    expect(describeReason({ type: 'place-travel', name: 'Work', mode: 'walk', minutes: 15, ok: true, dealBreaker: false }, 'en')).toBe(
      'Work: under 15 min on foot',
    );
    expect(describeReason({ type: 'place-travel', name: 'Work', mode: 'bike', minutes: 20, ok: true, dealBreaker: false }, 'en')).toBe('Work: under 20 min by bike');
    expect(describeReason({ type: 'place-travel', name: 'Travail', mode: 'bike', minutes: 20, ok: true, dealBreaker: false }, 'fr')).toBe('Travail : moins de 20 min à vélo');
    expect(describeReason({ type: 'place-travel', name: 'Travail', mode: 'car', minutes: 20, ok: false, dealBreaker: false }, 'fr')).toBe(
      'Travail : plus de 20 min en voiture',
    );
    expect(describeReason({ type: 'location-manual' }, 'en')).toBe('Placed on the map by you.');
  });
});

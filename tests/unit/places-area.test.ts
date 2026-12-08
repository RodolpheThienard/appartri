import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fromMercator, toMercator } from '@/lib/raster';
import { estimateTransitIsochrone, sanitizeNetwork } from '@/lib/transit';
import { describeReason } from '@/lib/badge';
import type { Isochrone } from '@/lib/isochrone';
import { isochroneKey } from '@/lib/isochrone';
import { placesAreaMask } from '@/lib/places-area';
import { DEFAULT_THRESHOLDS, sanitizeZone, type Place, type Zone } from '@/lib/profile';
import { isInZone, scoreListing } from '@/lib/scoring';

const work: Place = { id: 'work', name: 'Work', lngLat: [2.3522, 48.8566], maxDistanceKm: 3, dealBreaker: false, weight: 2 };
const school: Place = { id: 'school', name: 'School', lngLat: [2.30, 48.86], maxDistanceKm: 3, dealBreaker: false, weight: 2 };
const area: Zone = { id: 'a', name: 'All my places reachable', kind: 'include', shape: { type: 'places' } };
// Between both (≈ 1.9 km from each), near work only, far from both.
const BETWEEN: [number, number] = [2.326, 48.858];
const NEAR_WORK: [number, number] = [2.37, 48.85];
const FAR: [number, number] = [2.45, 48.80];

describe("places' area (all places reachable)", () => {
  it('is where every place is within its distance or travel time', () => {
    const around = { places: [work, school] };
    expect(isInZone(BETWEEN, area, around)).toBe(true);
    expect(isInZone(NEAR_WORK, area, around)).toBe(false);
    expect(isInZone(FAR, area, around)).toBe(false);
    expect(isInZone(BETWEEN, area, { places: [] })).toBe(false);
  });

  it('uses the travel-time area of a place when known', () => {
    const walk: Place = { ...work, travel: { mode: 'walk', minutes: 15 } };
    // A tiny square around the work place only.
    const d = 0.002;
    const isochrone: Isochrone = {
      key: isochroneKey({ lngLat: walk.lngLat, travel: walk.travel! }),
      rings: [[[walk.lngLat[0] - d, walk.lngLat[1] - d], [walk.lngLat[0] + d, walk.lngLat[1] - d], [walk.lngLat[0] + d, walk.lngLat[1] + d], [walk.lngLat[0] - d, walk.lngLat[1] + d]]],
      at: 0,
    };
    expect(isInZone(walk.lngLat, area, { places: [walk], isochrones: { work: isochrone } })).toBe(true);
    expect(isInZone(BETWEEN, area, { places: [walk], isochrones: { work: isochrone } })).toBe(false);
  });

  it('makes a listing outside it "outside your wanted areas", and is left out without places', () => {
    const context = (places: Place[]) => ({ places, zones: [area], thresholds: DEFAULT_THRESHOLDS, criteria: {} });
    const listing = (lngLat: [number, number]) => ({ id: 'x', price: 1000, location: { lngLat, approximate: false, source: 'address' as const } });
    const inside = scoreListing(listing(BETWEEN), context([work, school]));
    expect(inside.reasons.some((r) => r.type === 'zone-inside')).toBe(true);
    const outside = scoreListing(listing(NEAR_WORK), context([work, school]));
    expect(outside.color).toBe('red');
    expect(describeReason(outside.reasons.find((r) => r.type === 'zone-outside-all')!, 'en')).toBe('Outside all your wanted areas');
    expect(scoreListing(listing(FAR), context([])).reasons.some((r) => r.type === 'zone-outside-all')).toBe(false);
  });

  it('is drawn on a grid over the common box of the places', () => {
    const mask = placesAreaMask([work, school], {})!;
    expect(mask.width).toBeLessThanOrEqual(300);
    expect(mask.filled).toBeGreaterThan(0.1);
    expect(mask.filled).toBeLessThan(1);
    // Places 13 km apart with 3 km each: no common area.
    expect(placesAreaMask([work, { ...school, lngLat: [2.17, 48.86] }], {})).toBeNull();
    expect(placesAreaMask([], {})).toBeNull();
  });

  it('draws public transport areas fast, matching what the badges check', () => {
    const network = sanitizeNetwork(JSON.parse(readFileSync('website/data/v1/idf/transit.json', 'utf8')))!;
    const transit = (id: string, lngLat: [number, number]): [Place, Isochrone] => {
      const place: Place = { id, name: id, lngLat, maxDistanceKm: 3, dealBreaker: false, weight: 2, travel: { mode: 'transit', minutes: 40 } };
      return [place, { key: isochroneKey({ lngLat, travel: place.travel! }), rings: [], discs: estimateTransitIsochrone(network, lngLat, 40)!, at: 0 }];
    };
    const [a, isoA] = transit('a', [2.3522, 48.8566]);
    const [b, isoB] = transit('b', [2.3, 48.87]);
    const isochrones = { a: isoA, b: isoB };
    const started = performance.now();
    const mask = placesAreaMask([a, b], isochrones)!;
    // It took ~17 s when every cell was tested against every disc.
    const elapsed = performance.now() - started;
    // ~40 ms alone; generous for busy test runners (it was ~17 s).
    expect(elapsed).toBeLessThan(5000);
    expect(mask.filled).toBeGreaterThan(0);
    // The drawn cells agree with the scoring test (cell borders aside).
    const [west, north] = toMercator(mask.corners[0]);
    const [east] = toMercator(mask.corners[1]);
    const cell = (east - west) / mask.width;
    let agree = 0;
    let n = 0;
    for (let i = 0; i < mask.data.length; i += 97) {
      const point = fromMercator(west + ((i % mask.width) + 0.5) * cell, north - (Math.floor(i / mask.width) + 0.5) * cell);
      agree += Number(isInZone(point, area, { places: [a, b], isochrones }) === (mask.data[i] === 1));
      n++;
    }
    expect(agree / n).toBeGreaterThan(0.98);
  });

  it('is kept by the settings', () => {
    expect(sanitizeZone(area)).toEqual(area);
  });
});

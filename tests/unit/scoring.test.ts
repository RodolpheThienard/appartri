import { describe, expect, it } from 'vitest';
import { distanceKm, isPointInPolygon, type LngLat } from '@/lib/geo';
import type { Listing } from '@/lib/listing';
import { DEFAULT_THRESHOLDS, type Place, type Zone } from '@/lib/profile';
import { placeSubScore, scoreListing } from '@/lib/scoring';

const PARIS_CENTER: LngLat = [2.3522, 48.8566];
const LA_DEFENSE: LngLat = [2.2382, 48.8918];
const VERSAILLES: LngLat = [2.1301, 48.8049];

const place = (overrides: Partial<Place> = {}): Place => ({
  id: 'p1',
  name: 'Work',
  lngLat: LA_DEFENSE,
  maxDistanceKm: 10,
  dealBreaker: false,
  weight: 2,
  ...overrides,
});

const listingAt = (lngLat?: LngLat, approximate = false, source?: 'area' | 'district'): Listing => ({
  id: 'l1',
  ...(lngLat ? { location: { lngLat, approximate, source: source ?? (approximate ? 'area' : 'address') } } : {}),
});

// A square around central Paris.
const parisSquare: LngLat[] = [
  [2.25, 48.82],
  [2.42, 48.82],
  [2.42, 48.9],
  [2.25, 48.9],
];
const zone = (kind: Zone['kind'], name = 'Paris'): Zone => ({ id: name, name, kind, shape: { type: 'polygon', ring: parisSquare } });
const circle = (kind: Zone['kind'], center: LngLat, radiusKm: number, name = 'Stop'): Zone => ({
  id: name,
  name,
  kind,
  shape: { type: 'circle', center, radiusKm },
});

const criteria = (places: Place[] = [], zones: Zone[] = []) => ({ places, zones, thresholds: DEFAULT_THRESHOLDS });

describe('geo', () => {
  it('computes great-circle distances', () => {
    expect(distanceKm(PARIS_CENTER, LA_DEFENSE)).toBeCloseTo(9.2, 0);
    expect(distanceKm(PARIS_CENTER, PARIS_CENTER)).toBe(0);
  });

  it('tests points inside polygons', () => {
    expect(isPointInPolygon(PARIS_CENTER, parisSquare)).toBe(true);
    expect(isPointInPolygon(VERSAILLES, parisSquare)).toBe(false);
  });
});

describe('placeSubScore', () => {
  it('is 1 within the max distance, then decreases to 0 at twice the max', () => {
    expect(placeSubScore(3, 5)).toBe(1);
    expect(placeSubScore(5, 5)).toBe(1);
    expect(placeSubScore(7.5, 5)).toBeCloseTo(0.5);
    expect(placeSubScore(10, 5)).toBe(0);
    expect(placeSubScore(50, 5)).toBe(0);
  });
});

describe('scoreListing', () => {
  it('shows no badge color without criteria', () => {
    expect(scoreListing(listingAt(PARIS_CENTER), criteria())).toEqual({
      color: 'none',
      score: null,
      reasons: [{ type: 'no-criteria' }],
    });
  });

  it('is yellow without a location', () => {
    const result = scoreListing(listingAt(), criteria([place()]));
    expect(result.color).toBe('yellow');
    expect(result.score).toBeNull();
    expect(result.reasons).toEqual([{ type: 'location-unknown' }]);
  });

  it('is green with a full score when within every place distance', () => {
    const result = scoreListing(listingAt(PARIS_CENTER), criteria([place()]));
    expect(result).toMatchObject({ color: 'green', score: 100 });
    expect(result.reasons[0]).toMatchObject({ type: 'place', name: 'Work', ok: true });
  });

  it('weights places', () => {
    const near = place({ id: 'a', lngLat: PARIS_CENTER, maxDistanceKm: 2, weight: 3 });
    const far = place({ id: 'b', lngLat: VERSAILLES, maxDistanceKm: 5, weight: 1 }); // ~17 km: sub-score 0
    const result = scoreListing(listingAt(PARIS_CENTER), criteria([near, far]));
    expect(result.score).toBe(75);
    expect(result.color).toBe('green');
  });

  it('is red when a deal-breaker place is too far, whatever the score', () => {
    const near = place({ id: 'a', lngLat: PARIS_CENTER, weight: 3 });
    const far = place({ id: 'b', lngLat: VERSAILLES, maxDistanceKm: 5, weight: 1, dealBreaker: true });
    const result = scoreListing(listingAt(PARIS_CENTER), criteria([near, far]));
    expect(result.score).toBe(75);
    expect(result.color).toBe('red');
  });

  it('applies the thresholds', () => {
    const p = place({ lngLat: PARIS_CENTER, maxDistanceKm: 10 });
    const at = (km: number): LngLat => [PARIS_CENTER[0], PARIS_CENTER[1] + km / 111.2];
    expect(scoreListing(listingAt(at(14)), criteria([p])).color).toBe('yellow'); // ~60
    expect(scoreListing(listingAt(at(17)), criteria([p])).color).toBe('red'); // ~30
  });

  it('requires being inside one of the wanted areas', () => {
    expect(scoreListing(listingAt(PARIS_CENTER), criteria([], [zone('include')]))).toMatchObject({
      color: 'green',
      score: 100,
      reasons: [{ type: 'zone-inside', name: 'Paris' }],
    });
    expect(scoreListing(listingAt(VERSAILLES), criteria([], [zone('include')]))).toMatchObject({
      color: 'red',
      reasons: [{ type: 'zone-outside-all' }],
    });
  });

  it('is red inside an avoided area', () => {
    const result = scoreListing(listingAt(PARIS_CENTER), criteria([place()], [zone('exclude', 'Center')]));
    expect(result.color).toBe('red');
    expect(result.reasons).toContainEqual({ type: 'zone-excluded', name: 'Center' });
  });

  it('never shows green for an approximate location', () => {
    const result = scoreListing(listingAt(PARIS_CENTER, true), criteria([place()]));
    expect(result.score).toBe(100);
    expect(result.color).toBe('yellow');
    expect(result.reasons[0]).toEqual({ type: 'location-approximate', source: 'area' });
  });

  it('supports radius areas around an address or a stop', () => {
    const near: LngLat = [PARIS_CENTER[0], PARIS_CENTER[1] + 0.5 / 111.2]; // ~0.5 km north
    expect(scoreListing(listingAt(near), criteria([], [circle('include', PARIS_CENTER, 1)]))).toMatchObject({
      color: 'green',
      reasons: [{ type: 'zone-inside', name: 'Stop' }],
    });
    expect(scoreListing(listingAt(near), criteria([], [circle('include', PARIS_CENTER, 0.3)])).color).toBe('red');
    expect(scoreListing(listingAt(near), criteria([place()], [circle('exclude', PARIS_CENTER, 1)])).color).toBe('red');
  });

  it('says when the location only comes from the district', () => {
    const result = scoreListing(listingAt(PARIS_CENTER, true, 'district'), criteria([place()]));
    expect(result.color).toBe('yellow');
    expect(result.reasons[0]).toEqual({ type: 'location-approximate', source: 'district' });
  });
});

/**
 * Advanced settings (src/lib/advanced.ts): defaults equal to the former fixed values, validation,
 * and their effect on the score, the vibe and density scales and the badge lines.
 */
import { describe, expect, it } from 'vitest';
import { defaultAdvanced, sanitizeAdvanced, weightShares, type AdvancedSettings } from '@/lib/advanced';
import { arrangeLines, badgeLineGroup } from '@/lib/badge';
import type { Listing } from '@/lib/listing';
import { DEFAULT_THRESHOLDS, sanitizeProfile, type ListingCriteria } from '@/lib/profile';
import { scoreListing, type ScoringContext } from '@/lib/scoring';

const listing: Listing = { id: 'x', price: 1200, surface: 30, location: { lngLat: [2.35, 48.85], approximate: false, source: 'address' } };
const criteria: ListingCriteria = {
  maxPrice: { value: 1000, dealBreaker: false, weight: 3 }, // 20 % over: sub-score 0.2
  minSurface: { value: 30, dealBreaker: false, weight: 1 }, // met: 1
};
const context = (advanced?: AdvancedSettings, c: ListingCriteria = criteria): ScoringContext => ({ places: [], zones: [], thresholds: DEFAULT_THRESHOLDS, criteria: c, ...(advanced ? { advanced } : {}) });
const withAdvanced = (patch: Partial<AdvancedSettings>) => sanitizeAdvanced({ ...defaultAdvanced(), ...patch });

describe('advanced settings', () => {
  it('default to the values used before they existed', () => {
    expect(defaultAdvanced()).toEqual({
      version: 5,
      weights: [1, 2, 3],
      vibe: { barPoints: 2, foodPoints: 1, latePoints: 2, calmMax: 10, livelyMin: 50 },
      density: { residential: 500, urban: 8000, dense: 15000, veryDense: 30000 },
      lines: { location: 'more', zones: 'main', places: 'main', criteria: 'main', shops: 'main', noise: 'more', vibe: 'more', amenities: 'main', stations: 'main', nearbyShops: 'more', markets: 'more', nearbyAmenities: 'more', energy: 'more', market: 'more', risks: 'never', density: 'never' },
      cardLines: 3,
      bikeKmh: 15,
    });
    // An older profile gets them, and scores as before.
    expect(sanitizeProfile({ criteria }).advanced).toEqual(defaultAdvanced());
    expect(scoreListing(listing, context(defaultAdvanced())).score).toBe(scoreListing(listing, context()).score);
  });

  it('bring invalid values back in range and keep scales in order', () => {
    const advanced = sanitizeAdvanced({
      version: 4,
      weights: [-5, 'x', 500],
      vibe: { barPoints: 99, calmMax: 60, livelyMin: 20 },
      density: { residential: 9000, urban: 100, dense: null, veryDense: 3 },
      lines: { noise: 'never', vibe: 'more', density: 'main', zones: 'bogus', other: 'never' },
    });
    expect(advanced.weights).toEqual([0, 2, 100]);
    expect(advanced.vibe).toMatchObject({ barPoints: 10, calmMax: 60, livelyMin: 61 });
    expect(advanced.density).toEqual({ residential: 9000, urban: 9001, dense: 15000, veryDense: 15001 });
    expect(advanced.lines).toEqual({ location: 'more', zones: 'main', places: 'main', criteria: 'main', shops: 'main', noise: 'never', vibe: 'more', amenities: 'main', stations: 'main', nearbyShops: 'more', markets: 'more', nearbyAmenities: 'more', energy: 'more', market: 'more', risks: 'never', density: 'main' });
    // Settings saved before a group existed: its default.
    expect(sanitizeAdvanced({ version: 4, lines: { noise: 'main' } }).lines.nearbyShops).toBe('more');
    expect(sanitizeAdvanced({ version: 4, lines: { density: 'main', vibe: 'main' } }).lines).toMatchObject({ density: 'main', vibe: 'main', noise: 'more' });
  });

  it('keep the number of lines of a result card within 1–30', () => {
    expect(sanitizeAdvanced({ version: 5 }).cardLines).toBe(3);
    expect(sanitizeAdvanced({ version: 5, cardLines: 0 }).cardLines).toBe(1);
    expect(sanitizeAdvanced({ version: 5, cardLines: 7.6 }).cardLines).toBe(8);
    expect(sanitizeAdvanced({ version: 5, cardLines: 'x' }).cardLines).toBe(3);
    // Cycling speed: 5 to 35 km/h, by half km/h; settings saved before it get 15.
    expect(sanitizeAdvanced({ version: 5 }).bikeKmh).toBe(15);
    expect(sanitizeAdvanced({ version: 5, bikeKmh: 2 }).bikeKmh).toBe(5);
    expect(sanitizeAdvanced({ version: 5, bikeKmh: 99 }).bikeKmh).toBe(35);
    expect(sanitizeAdvanced({ version: 5, bikeKmh: 18.3 }).bikeKmh).toBe(18.5);
  });

  it('hide the risks of settings saved with their former default (version 4), keep other choices', () => {
    expect(sanitizeAdvanced({ version: 4, lines: { risks: 'more', noise: 'main' } }).lines).toMatchObject({ risks: 'never', noise: 'main' });
    expect(sanitizeAdvanced({ version: 4, lines: { risks: 'main' } }).lines.risks).toBe('main');
    expect(sanitizeAdvanced({ version: 5, lines: { risks: 'more' } }).lines.risks).toBe('more');
  });

  it('take the default lines for settings saved by earlier builds (stored defaults, not choices)', () => {
    // Unreleased builds stored the whole object on any save, with their own default lines.
    const defaults = defaultAdvanced().lines;
    for (const hiddenLines of [[], ['location', 'vibe', 'density']]) {
      const stored = { criteria: {}, advanced: { version: 1, weights: [1, 2, 5], vibe: {}, density: {}, hiddenLines } };
      expect(sanitizeProfile(stored).advanced).toMatchObject({ version: 5, weights: [1, 2, 5], lines: defaults });
    }
    // Version 3: its own stored defaults.
    expect(sanitizeAdvanced({ version: 3, lines: { location: 'more', density: 'more', noise: 'main' } }).lines).toEqual(defaults);
    // Version 2: a list of non-main lines, folded or never shown, all alike.
    const v2 = (unselectedLines: string) => sanitizeAdvanced({ version: 2, hiddenLines: ['noise', 'density'], unselectedLines }).lines;
    expect(v2('fold')).toMatchObject({ location: 'main', vibe: 'main', noise: 'more', density: 'more' });
    expect(v2('hide')).toMatchObject({ location: 'main', vibe: 'main', noise: 'never', density: 'never' });
    expect(sanitizeAdvanced('nonsense')).toEqual(defaultAdvanced());
  });
});

describe('importance points', () => {
  it('change the weighted average', () => {
    // Defaults: (0.2 × 3 + 1 × 1) / 4 = 40.
    expect(scoreListing(listing, context()).score).toBe(40);
    // High = 10, low = 1: (0.2 × 10 + 1) / 11 = 27.
    expect(scoreListing(listing, context(withAdvanced({ weights: [1, 2, 10] }))).score).toBe(27);
    // Low = 0 leaves the surface out: 20.
    expect(scoreListing(listing, context(withAdvanced({ weights: [0, 2, 3] }))).score).toBe(20);
  });

  it('share the 100 points between the places and criteria set', () => {
    const profile = { places: [], criteria, advanced: defaultAdvanced() };
    expect(weightShares(profile)).toEqual([
      { kind: 'criterion', name: 'maxPrice', level: 3, points: 75 },
      { kind: 'criterion', name: 'minSurface', level: 1, points: 25 },
    ]);
    expect(weightShares({ ...profile, advanced: withAdvanced({ weights: [1, 2, 9] }) }).map((s) => s.points)).toEqual([90, 10]);
  });
});

describe('scales', () => {
  const vibeCriteria: ListingCriteria = { vibe: { value: 'calm', dealBreaker: false, weight: 2 } };
  const vibeOf = (advanced?: AdvancedSettings) =>
    scoreListing(listing, context(advanced, vibeCriteria), { vibe: { status: 'found', bars: 2, food: 8, late: 0 } }).reasons.find((r) => r.type === 'vibe');

  it('classify the vibe with the points and limits set', () => {
    expect(vibeOf()).toMatchObject({ vibe: 'balanced' }); // 2 × 2 + 8 = 12
    expect(vibeOf(withAdvanced({ vibe: { barPoints: 1, foodPoints: 1, latePoints: 2, calmMax: 10, livelyMin: 50 } }))).toMatchObject({ vibe: 'calm' });
    expect(vibeOf(withAdvanced({ vibe: { barPoints: 2, foodPoints: 1, latePoints: 2, calmMax: 5, livelyMin: 12 } }))).toMatchObject({ vibe: 'lively' });
  });

  it('name the density level with the limits set', () => {
    const levelOf = (advanced?: AdvancedSettings) =>
      scoreListing(listing, context(advanced), { density: { status: 'found', perKm2: 12_000 } }).reasons.find((r) => r.type === 'density');
    expect(levelOf()).toMatchObject({ level: 'urban' });
    expect(levelOf(withAdvanced({ density: { residential: 500, urban: 3000, dense: 10_000, veryDense: 30_000 } }))).toMatchObject({ level: 'dense' });
  });
});

describe('badge lines', () => {
  it('show each group always, behind "Show all" or never; status lines always; score unchanged', () => {
    const work = { id: 'w', name: 'Work', lngLat: [2.36, 48.86] as [number, number], maxDistanceKm: 5, dealBreaker: false, weight: 2 as const };
    const result = scoreListing({ ...listing, location: { ...listing.location!, approximate: true, source: 'district' } }, { ...context(), places: [work] }, {
      density: { status: 'found', perKm2: 12_000 },
    });
    expect(result.reasons.map(badgeLineGroup)).toEqual(['location', 'places', 'criteria', 'criteria', 'density']);
    const hidden = arrangeLines(result, { criteria: 'more', density: 'more' });
    expect(hidden.reasons.map((r) => r.type)).toEqual(['location-approximate', 'place']);
    expect(hidden.folded?.map((r) => r.type)).toEqual(['criterion', 'criterion', 'density']);
    // Each group on its own: behind "Show all", or not shown at all.
    const mixed = arrangeLines(result, { criteria: 'never', density: 'more', location: 'never' });
    expect(mixed.reasons.map((r) => r.type)).toEqual(['place']);
    expect(mixed.folded?.map((r) => r.type)).toEqual(['density']);
    expect(arrangeLines(result, { criteria: 'never', density: 'never' }).folded).toBeUndefined();
    expect(hidden).toMatchObject({ score: result.score, color: result.color });
    expect(badgeLineGroup({ type: 'location-pending' })).toBeNull();
  });
});

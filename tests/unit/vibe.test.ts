/**
 * Neighborhood vibe (DATA-18): the gradient map shipped with the extension
 * (website/data/v1/idf/vibe.png), the lookup at a listing, the calm / balanced / lively scale,
 * scoring and badge.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { describeReason } from '@/lib/badge';
import type { LngLat } from '@/lib/geo';
import type { Listing } from '@/lib/listing';
import { DEFAULT_THRESHOLDS, sanitizeProfile, type ListingCriteria } from '@/lib/profile';
import { gridCorners, loadGrid, type Grid } from '@/lib/raster';
import { needsLocation, scoreListing } from '@/lib/scoring';
import { classifyVibe, decodeLate, decodeVibe, vibeAt, vibeSubScore, type Vibe, type VibeLookup } from '@/lib/vibe';
// @ts-expect-error: plain JavaScript build helper, no types.
import { opensLate } from '../../scripts/lib/hours.mjs';

const DIR = resolve(import.meta.dirname, '../../website/data/v1/idf');
let grid: Grid;
let late: Grid;
beforeAll(async () => {
  const meta = JSON.parse(readFileSync(`${DIR}/vibe.json`, 'utf8'));
  grid = (await loadGrid(new Uint8Array(readFileSync(`${DIR}/vibe.png`)), meta))!;
  late = (await loadGrid(new Uint8Array(readFileSync(`${DIR}/vibe-late.png`)), meta))!;
});

describe('vibe map file', () => {
  it('is valid, light, and covers Île-de-France', () => {
    expect(readFileSync(`${DIR}/vibe.png`).length + readFileSync(`${DIR}/vibe-late.png`).length).toBeLessThan(400_000);
    expect(grid.width * grid.height).toBe(grid.data.length);
    expect(late.data.length).toBe(grid.data.length);
    const [nw, , se] = gridCorners(grid);
    // Mantes-la-Jolie to Provins, Nemours to Chantilly's edge.
    expect(nw[0]).toBeLessThan(1.6);
    expect(se[0]).toBeGreaterThan(3.4);
    expect(se[1]).toBeLessThan(48.2);
    expect(nw[1]).toBeGreaterThan(49.2);
  });

  it('stores bars × 16 + places to eat, as steps (exact up to 6, then at least)', () => {
    expect(decodeVibe(0)).toEqual({ bars: 0, food: 0 });
    expect(decodeVibe(0x3c)).toEqual({ bars: 3, food: 25 });
    expect(decodeVibe(255)).toEqual({ bars: 50, food: 50 });
    expect(decodeLate(9)).toBe(12);
  });
});

describe('vibe at a listing', () => {
  const vibe = (point: LngLat) => {
    const lookup = vibeAt(grid, late, point);
    return lookup.status === 'found' ? classifyVibe(lookup.bars, lookup.food, lookup.late) : lookup.status;
  };

  it('is lively in nightlife streets', () => {
    expect(vibe([2.3725, 48.8535])).toBe('lively'); // Rue de Lappe
    expect(vibe([2.3795, 48.8655])).toBe('lively'); // Rue Oberkampf
    expect(vibe([2.3375, 48.8825])).toBe('lively'); // Pigalle
    expect(vibe([2.3655, 48.8715])).toBe('lively'); // Canal Saint-Martin
    expect(vibe([2.3502, 48.8275])).toBe('lively'); // Butte-aux-Cailles, many bars open late
  });

  it('is balanced in shopping streets and town centers', () => {
    expect(vibe([2.296, 48.838])).toBe('balanced'); // Rue Lecourbe
    expect(vibe([2.439, 48.8475])).toBe('balanced'); // Vincennes
    expect(vibe([2.1301, 48.8049])).toBe('balanced'); // Versailles
  });

  it('is calm in parks, cemeteries and residential suburbs', () => {
    expect(vibe([2.4095, 48.8395])).toBe('calm'); // Bois de Vincennes, lake Daumesnil
    expect(vibe([2.3936, 48.8616])).toBe('calm'); // Père-Lachaise
    expect(vibe([2.0735, 48.9455])).toBe('calm'); // Houses in Poissy
    expect(vibe([2.2765, 48.8645])).toBe('calm'); // Rue de la Pompe
  });

  it('has no map outside Île-de-France', () => {
    expect(vibe([4.8357, 45.764])).toBe('outside'); // Lyon
  });
});

describe('places open late', () => {
  it('closes after midnight, around the clock, or opens in the evening with no end', () => {
    expect(opensLate('Mo-Su 18:00-02:00')).toBe(true);
    expect(opensLate('Tu-Sa 17:00-26:00')).toBe(true);
    expect(opensLate('24/7')).toBe(true);
    expect(opensLate('Mo-Fr 12:00-14:30,19:00-23:00; Fr,Sa 19:00-01:30')).toBe(true);
    expect(opensLate('Mo-Su 00:00-24:00')).toBe(true);
    expect(opensLate('Fr-Sa 22:00+')).toBe(true);
  });

  it('is not late at midnight exactly, in the daytime, or when unreadable', () => {
    expect(opensLate('Mo-Su 18:00-00:00')).toBe(false);
    expect(opensLate('Mo-Fr 08:00-19:00; Sa 09:00-13:00; Su off')).toBe(false);
    expect(opensLate('Mo-Fr 12:00+')).toBe(false);
    expect(opensLate('')).toBe(false);
    expect(opensLate(undefined)).toBe(false);
    expect(opensLate('sunset-sunrise')).toBe(false);
  });

  it('adds 2 points each', () => {
    expect(classifyVibe(0, 6, 0)).toBe('calm');
    expect(classifyVibe(0, 6, 3)).toBe('balanced');
    expect(classifyVibe(10, 20, 3)).toBe('balanced');
    expect(classifyVibe(10, 25, 3)).toBe('lively');
  });
});

describe('vibe scale', () => {
  it('weighs a bar twice a place to eat', () => {
    expect(classifyVibe(0, 10)).toBe('calm');
    expect(classifyVibe(2, 7)).toBe('balanced');
    expect(classifyVibe(0, 40)).toBe('balanced');
    expect(classifyVibe(25, 0)).toBe('lively');
    expect(classifyVibe(10, 30)).toBe('lively');
    expect(classifyVibe(10, 25)).toBe('balanced');
  });

  it('gives half the points next to the vibe wanted', () => {
    expect(vibeSubScore('calm', 'calm')).toBe(1);
    expect(vibeSubScore('balanced', 'calm')).toBe(0.5);
    expect(vibeSubScore('lively', 'calm')).toBe(0);
    expect(vibeSubScore('balanced', 'lively')).toBe(0.5);
  });
});

describe('vibe criterion', () => {
  const criteria = (value: Vibe = 'calm', dealBreaker = false): ListingCriteria => ({ vibe: { value, dealBreaker, weight: 2 } });
  const context = (c: ListingCriteria) => ({ places: [], zones: [], thresholds: DEFAULT_THRESHOLDS, criteria: c });
  const listing: Listing = { id: 'x', location: { lngLat: [2.35, 48.85], approximate: false, source: 'address' } };
  const at = (vibe: VibeLookup, value: Vibe = 'calm', dealBreaker = false) => scoreListing(listing, context(criteria(value, dealBreaker)), { vibe });

  it('is kept in the profile, with a known vibe as its value', () => {
    expect(sanitizeProfile({ criteria: { vibe: { value: 'lively', dealBreaker: true, weight: 3 } } }).criteria.vibe).toEqual({ value: 'lively', dealBreaker: true, weight: 3 });
    expect(sanitizeProfile({ criteria: { vibe: { value: 'wild', weight: 3 } } }).criteria.vibe).toBeUndefined();
  });

  it('needs the listing position', () => {
    expect(needsLocation(context(criteria()))).toBe(true);
  });

  it('scores the vibe wanted, half next to it, none at the other end', () => {
    expect(at({ status: 'found', bars: 0, food: 2, late: 0 })).toMatchObject({ color: 'green', score: 100 });
    expect(at({ status: 'found', bars: 1, food: 12, late: 0 })).toMatchObject({ color: 'yellow', score: 50 });
    expect(at({ status: 'found', bars: 30, food: 50, late: 0 })).toMatchObject({ color: 'red', score: 0 });
    expect(at({ status: 'found', bars: 30, food: 50, late: 0 }, 'lively')).toMatchObject({ color: 'green', score: 100 });
    expect(at({ status: 'found', bars: 1, food: 12, late: 0 }, 'calm', true).color).toBe('red');
  });

  it('is skipped where there is no map, never green as a deal-breaker', () => {
    const result = scoreListing({ ...listing, price: 900 }, context({ ...criteria('calm', true), maxPrice: { value: 1000, dealBreaker: false, weight: 2 } }), { vibe: { status: 'outside' } });
    expect(result).toMatchObject({ color: 'yellow', score: 100 });
  });

  it('explains the counts in the badge', () => {
    const reason = (vibe: VibeLookup, value: Vibe = 'calm', dealBreaker = false) => at(vibe, value, dealBreaker).reasons[0]!;
    expect(describeReason(reason({ status: 'found', bars: 0, food: 1, late: 0 }), 'en')).toBe('Calm neighborhood: no bar, 1 place to eat within 200 m');
    expect(describeReason(reason({ status: 'found', bars: 10, food: 30, late: 8 }, 'lively'), 'en')).toBe('Lively neighborhood: 10+ bars, 30+ places to eat within 200 m, 8+ open after midnight');
    expect(describeReason(reason({ status: 'found', bars: 10, food: 30, late: 3 }, 'lively'), 'fr')).toBe('Quartier animé : 10+ bars, 30+ restaurants et cafés à 200 m, dont 3 ouverts après minuit');
    expect(describeReason(reason({ status: 'found', bars: 50, food: 50, late: 0 }, 'lively'), 'en')).toBe('Lively neighborhood: 50+ bars, 50+ places to eat within 200 m');
    expect(describeReason(reason({ status: 'found', bars: 1, food: 12, late: 0 }, 'calm', true), 'en')).toBe(
      'Balanced neighborhood: 1 bar, 12+ places to eat within 200 m (you want calm) (deal-breaker)',
    );
    expect(describeReason(reason({ status: 'found', bars: 6, food: 40, late: 0 }), 'fr')).toBe('Quartier animé : 6 bars, 40+ restaurants et cafés à 200 m (souhaité : calme)');
    expect(describeReason(reason({ status: 'outside' }), 'en')).toBe('Neighborhood vibe: no map here (outside the chosen city)');
  });
});

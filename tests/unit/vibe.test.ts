/**
 * Neighborhood vibe (DATA-18): the gradient map shipped with the extension
 * (src/public/vibe/idf.png), the lookup at a listing, the calm / balanced / lively scale,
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
import { classifyVibe, decodeVibe, vibeAt, vibeSubScore, type Vibe, type VibeLookup } from '@/lib/vibe';

const DIR = resolve(import.meta.dirname, '../../src/public/vibe');
let grid: Grid;
beforeAll(async () => {
  grid = (await loadGrid(new Uint8Array(readFileSync(`${DIR}/idf.png`)), JSON.parse(readFileSync(`${DIR}/idf.json`, 'utf8'))))!;
});

describe('vibe map file', () => {
  it('is valid, light, and covers Île-de-France', () => {
    expect(readFileSync(`${DIR}/idf.png`).length).toBeLessThan(400_000);
    expect(grid.width * grid.height).toBe(grid.data.length);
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
  });
});

describe('vibe at a listing', () => {
  const vibe = (point: LngLat) => {
    const lookup = vibeAt(grid, point);
    return lookup.status === 'found' ? classifyVibe(lookup.bars, lookup.food) : lookup.status;
  };

  it('is lively in nightlife streets', () => {
    expect(vibe([2.3725, 48.8535])).toBe('lively'); // Rue de Lappe
    expect(vibe([2.3795, 48.8655])).toBe('lively'); // Rue Oberkampf
    expect(vibe([2.3375, 48.8825])).toBe('lively'); // Pigalle
    expect(vibe([2.3655, 48.8715])).toBe('lively'); // Canal Saint-Martin
  });

  it('is balanced in shopping streets and town centers', () => {
    expect(vibe([2.296, 48.838])).toBe('balanced'); // Rue Lecourbe
    expect(vibe([2.439, 48.8475])).toBe('balanced'); // Vincennes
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

describe('vibe scale', () => {
  it('weighs a bar twice a place to eat', () => {
    expect(classifyVibe(0, 10)).toBe('calm');
    expect(classifyVibe(2, 7)).toBe('balanced');
    expect(classifyVibe(0, 40)).toBe('balanced');
    expect(classifyVibe(23, 0)).toBe('lively');
    expect(classifyVibe(10, 25)).toBe('lively');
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
    expect(at({ status: 'found', bars: 0, food: 2 })).toMatchObject({ color: 'green', score: 100 });
    expect(at({ status: 'found', bars: 1, food: 12 })).toMatchObject({ color: 'yellow', score: 50 });
    expect(at({ status: 'found', bars: 30, food: 50 })).toMatchObject({ color: 'red', score: 0 });
    expect(at({ status: 'found', bars: 30, food: 50 }, 'lively')).toMatchObject({ color: 'green', score: 100 });
    expect(at({ status: 'found', bars: 1, food: 12 }, 'calm', true).color).toBe('red');
  });

  it('is skipped where there is no map, never green as a deal-breaker', () => {
    const result = scoreListing({ ...listing, price: 900 }, context({ ...criteria('calm', true), maxPrice: { value: 1000, dealBreaker: false, weight: 2 } }), { vibe: { status: 'outside' } });
    expect(result).toMatchObject({ color: 'yellow', score: 100 });
  });

  it('explains the counts in the badge', () => {
    const reason = (vibe: VibeLookup, value: Vibe = 'calm', dealBreaker = false) => at(vibe, value, dealBreaker).reasons[0]!;
    expect(describeReason(reason({ status: 'found', bars: 0, food: 1 }), 'en')).toBe('Calm neighborhood: no bar, 1 place to eat within 200 m');
    expect(describeReason(reason({ status: 'found', bars: 50, food: 50 }, 'lively'), 'en')).toBe('Lively neighborhood: 50+ bars, 50+ places to eat within 200 m');
    expect(describeReason(reason({ status: 'found', bars: 1, food: 12 }, 'calm', true), 'en')).toBe(
      'Balanced neighborhood: 1 bar, 12+ places to eat within 200 m (you want calm) (deal-breaker)',
    );
    expect(describeReason(reason({ status: 'found', bars: 4, food: 40 }), 'fr')).toBe('Quartier animé : 4 bars, 40+ restaurants et cafés à 200 m (souhaité : calme)');
    expect(describeReason(reason({ status: 'outside' }), 'en')).toBe('Neighborhood vibe: no map here (Île-de-France only)');
  });
});

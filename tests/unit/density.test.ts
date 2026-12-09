/**
 * Population density (information in the badge): the gradient map shipped with the extension
 * (website/data/v1/idf/density.png), the INSEE grid projection, the lookup, the badge line.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { describeReason } from '@/lib/badge';
import { densityAt, densityLevel } from '@/lib/density';
import type { LngLat } from '@/lib/geo';
import type { Listing } from '@/lib/listing';
import { DEFAULT_THRESHOLDS } from '@/lib/profile';
import { gridCorners, loadGrid, type Grid } from '@/lib/raster';
import { scoreListing } from '@/lib/scoring';
// @ts-expect-error: plain JavaScript build helper, no types.
import { fromLaea, toLaea } from '../../scripts/lib/laea.mjs';

const DIR = resolve(import.meta.dirname, '../../website/data/v1/idf');
let grid: Grid;
beforeAll(async () => {
  grid = (await loadGrid(new Uint8Array(readFileSync(`${DIR}/density.png`)), JSON.parse(readFileSync(`${DIR}/density.json`, 'utf8'))))!;
});

describe('INSEE grid projection (ETRS89-LAEA, EPSG:3035)', () => {
  it('matches the EPSG example and round-trips', () => {
    const [e, n] = toLaea(5, 50);
    expect(e).toBeCloseTo(3962799.45, 1);
    expect(n).toBeCloseTo(2999718.85, 1);
    const [lng, lat] = fromLaea(3760563.4, 2889103.8);
    expect(lng).toBeCloseTo(2.3499, 5);
    expect(lat).toBeCloseTo(48.853, 5);
  });
});

describe('density map file', () => {
  it('is valid, light, and covers Île-de-France', () => {
    expect(readFileSync(`${DIR}/density.png`).length).toBeLessThan(200_000);
    expect(grid.width * grid.height).toBe(grid.data.length);
    const [nw, , se] = gridCorners(grid);
    expect(nw[0]).toBeLessThan(1.6);
    expect(se[0]).toBeGreaterThan(3.4);
    expect(se[1]).toBeLessThan(48.2);
    expect(nw[1]).toBeGreaterThan(49.2);
  });
});

describe('density at a listing', () => {
  const level = (point: LngLat) => {
    const lookup = densityAt(grid, point);
    return lookup.status === 'found' ? densityLevel(lookup.perKm2) : lookup.status;
  };

  it('tells very dense Paris from towns, houses and woods', () => {
    expect(level([2.38, 48.858])).toBe('veryDense'); // Paris 11e
    expect(level([2.242, 48.838])).toBe('dense'); // Boulogne-Billancourt
    expect(level([2.1301, 48.8049])).toBe('urban'); // Versailles
    expect(level([2.133, 48.893])).toBe('residential'); // Le Vésinet
    expect(level([2.435, 48.832])).toBe('sparse'); // Bois de Vincennes
  });

  it('has no map outside Île-de-France', () => {
    expect(level([4.8357, 45.764])).toBe('outside'); // Lyon
  });
});

describe('density in the badge', () => {
  const context = { places: [], zones: [], thresholds: DEFAULT_THRESHOLDS, criteria: { maxPrice: { value: 1000, dealBreaker: false, weight: 2 as const } } };
  const listing: Listing = { id: 'x', price: 900, location: { lngLat: [2.35, 48.85], approximate: false, source: 'address' } };

  it('is a line at the end, with no effect on the score', () => {
    const without = scoreListing(listing, context);
    const result = scoreListing(listing, context, { density: { status: 'found', perKm2: 24_250 } });
    expect(result.score).toBe(without.score);
    expect(result.color).toBe(without.color);
    expect(result.reasons.at(-1)).toEqual({ type: 'density', perKm2: 24_250, level: 'dense' });
    expect(describeReason(result.reasons.at(-1)!, 'en')).toBe('Population density 24,300 inhab./km² (dense)');
    expect(describeReason(result.reasons.at(-1)!, 'fr')).toBe('Densité 24 300 hab./km² (dense)');
  });

  it('says there is no data where there is no map (coverage notice), shops around too', () => {
    const result = scoreListing(listing, context, { density: { status: 'outside' }, shopsSummary: { status: 'outside' } });
    expect(result.reasons.some((r) => r.type === 'density')).toBe(false);
    expect(result.reasons).toEqual(expect.arrayContaining([{ type: 'density-unknown' }, { type: 'around-unknown' }]));
    expect(describeReason({ type: 'density-unknown' }, 'en')).toBe('Population density: no data here (outside the chosen city)');
    expect(describeReason({ type: 'around-unknown' }, 'fr')).toBe('Commerces, parcs et activités autour : pas de données ici (hors de la ville choisie)');
  });
});

/**
 * Population density around a listing, shown as information in the badge (not a criterion: noise
 * and vibe say more about daily life, and a number of inhabitants per km² is hard to set as a
 * limit). From a gradient map shipped with the extension (src/public/density/idf.png, built by
 * scripts/build-density.mjs from INSEE Filosofi 2021 population on a 200 m grid, Licence Ouverte).
 *
 * Pixels are ~200 m; value = inhabitants per km² within 300 m ÷ DENSITY_STEP, capped at 255.
 * The whole Île-de-France box is counted (an absent grid cell has no inhabitants): outside it,
 * there is no map.
 */
import type { DataFile } from './data-pack';
import type { LngLat } from './geo';
import { pixelIndex, type Grid } from './raster';

export const DENSITY_PATH: DataFile = 'density.png';
export const DENSITY_META_PATH: DataFile = 'density.json';
/** Inhabitants per km² per pixel unit (same as scripts/build-density.mjs). */
export const DENSITY_STEP = 400;

export type DensityLookup = { status: 'found'; perKm2: number } | { status: 'outside' };

/**
 * From sparsely populated to very dense, with the lowest density of each level. Checked on known
 * places: Paris 11e 39,600, Boulogne 20,000, Versailles 12,000, Le Vésinet (houses) 6,800.
 */
export const DENSITY_LEVELS = ['sparse', 'residential', 'urban', 'dense', 'veryDense'] as const;
export type DensityLevel = (typeof DENSITY_LEVELS)[number];
/** Lowest density of each level above "sparse" (advanced settings), going up. */
export type DensityLevels = Record<Exclude<DensityLevel, 'sparse'>, number>;
export const DEFAULT_DENSITY_LEVELS: DensityLevels = { residential: 500, urban: 8_000, dense: 15_000, veryDense: 30_000 };

export function densityLevel(perKm2: number, levels: DensityLevels = DEFAULT_DENSITY_LEVELS): DensityLevel {
  let level: DensityLevel = 'sparse';
  for (const name of DENSITY_LEVELS) if (name !== 'sparse' && perKm2 >= levels[name]) level = name;
  return level;
}

export function decodeDensity(value: number): number {
  return value * DENSITY_STEP;
}

export function densityAt(grid: Grid, point: LngLat): DensityLookup {
  const index = pixelIndex(grid, point);
  return index < 0 ? { status: 'outside' } : { status: 'found', perKm2: decodeDensity(grid.data[index]!) };
}

/** Lookup cache key: the map has ~200 m pixels, ~10 m is plenty. */
export function densityKey(point: LngLat): string {
  return `${point[0].toFixed(4)},${point[1].toFixed(4)}`;
}

/**
 * Road and rail noise around a listing (DATA-05), from a "gradient map" shipped with the
 * extension: src/public/noise/idf-lden.png (scripts/build-noise.mjs), a grayscale image in
 * Web Mercator whose pixels (25 m) hold the Lden level of their 5 dB band.
 *
 * Source: strategic noise maps 2022 (cartes de bruit stratégiques, DRIEAT Île-de-France,
 * Licence Ouverte 2.0), roads, SNCF railways and RATP lines; covers the Métropole du Grand Paris.
 * Lden: average level over 24 h with evening and night weighted, modeled outside buildings at
 * 4 m height, street side. A flat on a courtyard or high up is often much quieter.
 *
 * Pixel values: 0 not mapped, 1 mapped and below 55 dB, 55 / 60 / 65 / 70 / 75 the band's lower
 * bound. A listing's level is the loudest pixel around it (its façades: zones exclude buildings).
 */
import type { LngLat } from './geo';
import { decodeGrayPng, fromMercator, gridCorners, loadGrid, sanitizeGridMeta, toMercator, type Grid, type GridMeta } from './raster';

export const NOISE_PATH = '/noise/idf-lden.png';
export const NOISE_META_PATH = '/noise/idf-lden.json';

/** Bands of the maps, quietest first; a limit is one of them. */
export const NOISE_LEVELS = [55, 60, 65, 70, 75] as const;
export const DEFAULT_MAX_NOISE = 65;
/** Below the first band. */
export const QUIET = 50;

export type NoiseLookup =
  /** `level`: lower bound of the band (55–75), or QUIET (50) below 55 dB. */
  | { status: 'found'; level: number }
  /** No map where the listing is. */
  | { status: 'outside' };

export type NoiseMeta = GridMeta;
export type NoiseGrid = Grid;
export { decodeGrayPng, fromMercator, gridCorners, toMercator };
export const sanitizeNoiseMeta = sanitizeGridMeta;
export const loadNoiseGrid = loadGrid;

/** Pixels around a point taken as its façades: 1 → the 3 × 3 block (about 25 m each way). */
const FACADE_RADIUS = 1;

/** Noise level at a listing: the loudest pixel around it. */
export function noiseAt(grid: NoiseGrid, point: LngLat): NoiseLookup {
  const [x, y] = toMercator(point);
  const col = Math.floor((x - grid.west) / grid.cell);
  const row = Math.floor((grid.north - y) / grid.cell);
  if (col < 0 || row < 0 || col >= grid.width || row >= grid.height || grid.data[row * grid.width + col] === 0) {
    return { status: 'outside' };
  }
  let loudest = 0;
  for (let r = Math.max(0, row - FACADE_RADIUS); r <= Math.min(grid.height - 1, row + FACADE_RADIUS); r++) {
    for (let c = Math.max(0, col - FACADE_RADIUS); c <= Math.min(grid.width - 1, col + FACADE_RADIUS); c++) {
      loudest = Math.max(loudest, grid.data[r * grid.width + c]!);
    }
  }
  return { status: 'found', level: loudest >= NOISE_LEVELS[0] ? loudest : QUIET };
}

/** Lookup cache key: position (≈1 m). */
export function noiseKey(point: LngLat): string {
  return `${point[0].toFixed(5)},${point[1].toFixed(5)}`;
}

export function sanitizeMaxNoise(value: unknown): number | null {
  return NOISE_LEVELS.includes(value as (typeof NOISE_LEVELS)[number]) ? (value as number) : null;
}

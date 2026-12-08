/**
 * Road, rail and air noise around a listing (DATA-05), from "gradient maps" shipped with the
 * extension (scripts/build-noise.mjs): grayscale images in Web Mercator whose pixels hold the
 * level of their 5 dB band.
 * - Métropole du Grand Paris: 25 m pixels (src/public/noise/idf-lden.png, idf-ln.png);
 * - the rest of Île-de-France: 50 m pixels (idf-outer-lden.png, idf-outer-ln.png), read where the
 *   Grand Paris maps have nothing.
 *
 * Sources (Licence Ouverte 2.0): strategic noise maps 2022 (DRIEAT Île-de-France for the Grand
 * Paris: roads, SNCF, RATP; Cerema and the DDT 77 / 95 elsewhere: main roads, toll motorways, SNCF
 * lines), and the DGAC noise exposure plans (PEB) of the airports. Lden: average level over 24 h
 * with evening and night weighted; Ln: night (22 h – 6 h). Modeled outside buildings at 4 m height,
 * street side: a flat on a courtyard or high up is often much quieter. Outside the Grand Paris
 * only the main roads and railways are mapped.
 *
 * Pixel values: 0 not mapped, 1 mapped and below the first band, else the band's lower bound
 * (Lden 55 … 75, Ln 50 … 70); band + 1 when the loudest source there is air traffic. A listing's
 * level is the loudest pixel around it (its façades: zones exclude buildings).
 */
import type { DataFile } from './data-pack';
import type { LngLat } from './geo';
import { decodeGrayPng, fromMercator, gridCorners, loadGrid, sanitizeGridMeta, toMercator, type Grid, type GridMeta } from './raster';

export const NOISE_PATH: DataFile = 'noise-lden.png';
export const NOISE_META_PATH: DataFile = 'noise-lden.json';
export const NOISE_NIGHT_PATH: DataFile = 'noise-ln.png';
export const NOISE_NIGHT_META_PATH: DataFile = 'noise-ln.json';
export const NOISE_OUTER_PATH: DataFile = 'noise-outer-lden.png';
export const NOISE_OUTER_META_PATH: DataFile = 'noise-outer-lden.json';
export const NOISE_OUTER_NIGHT_PATH: DataFile = 'noise-outer-ln.png';
export const NOISE_OUTER_NIGHT_META_PATH: DataFile = 'noise-outer-ln.json';

/** Bands of the maps, quietest first; a limit is one of them. */
export const NOISE_LEVELS = [55, 60, 65, 70, 75] as const;
/** Night bands (Ln). */
export const NIGHT_LEVELS = [50, 55, 60, 65, 70] as const;
export const DEFAULT_MAX_NOISE = 65;
/** Below the first band. */
export const QUIET = 50;
export const QUIET_NIGHT = 45;

export type NoiseLookup =
  /**
   * `level`: lower bound of the Lden band (55–75), or QUIET (50) below 55 dB; `night`: same for Ln
   * (50–70, QUIET_NIGHT below 50), when mapped; `air`: the loudest source is air traffic.
   */
  | { status: 'found'; level: number; night?: number; air?: true }
  /** No map where the listing is. */
  | { status: 'outside' };

export type NoiseMeta = GridMeta;
export type NoiseGrid = Grid;
export { decodeGrayPng, fromMercator, gridCorners, toMercator };
export const sanitizeNoiseMeta = sanitizeGridMeta;
export const loadNoiseGrid = loadGrid;

/** Pixels around a point taken as its façades on the 25 m maps: 1 → the 3 × 3 block (about 25 m each way). */
const FACADE_RADIUS = 1;

/** Band of a pixel value (null: not mapped), and whether it comes from air traffic. */
export function decodeNoise(value: number, quiet = QUIET): { level: number; air: boolean } | null {
  if (value === 0) return null;
  if (value < 50) return { level: quiet, air: false };
  return { level: value - (value % 5), air: value % 5 === 1 };
}

/** Loudest pixel value within `radius` pixels of a point; undefined when the point is not mapped. */
export function loudestAt(grid: NoiseGrid, point: LngLat, radius: number): number | undefined {
  const [x, y] = toMercator(point);
  const col = Math.floor((x - grid.west) / grid.cell);
  const row = Math.floor((grid.north - y) / grid.cell);
  if (col < 0 || row < 0 || col >= grid.width || row >= grid.height || grid.data[row * grid.width + col] === 0) return undefined;
  let loudest = 0;
  for (let r = Math.max(0, row - radius); r <= Math.min(grid.height - 1, row + radius); r++) {
    for (let c = Math.max(0, col - radius); c <= Math.min(grid.width - 1, col + radius); c++) {
      // Band first; between equal bands, air traffic (band + 1) wins.
      loudest = Math.max(loudest, grid.data[r * grid.width + c]!);
    }
  }
  return loudest;
}

/** Noise level at a listing on one map: the loudest pixel around it. */
export function noiseAt(grid: NoiseGrid, point: LngLat): NoiseLookup {
  const decoded = decodeNoise(loudestAt(grid, point, FACADE_RADIUS) ?? 0);
  return decoded ? { status: 'found', level: decoded.level, ...(decoded.air ? { air: true } : {}) } : { status: 'outside' };
}

/** The maps a lookup reads (null: not loaded). Fine: Grand Paris (25 m); outer: Île-de-France (50 m). */
export interface NoiseMaps {
  day: NoiseGrid | null;
  dayOuter: NoiseGrid | null;
  night?: NoiseGrid | null;
  nightOuter?: NoiseGrid | null;
}

/** Fine map first (its façades), else the outer one (its pixel already spans 50 m). */
const read = (fine: NoiseGrid | null | undefined, outer: NoiseGrid | null | undefined, point: LngLat) =>
  (fine ? loudestAt(fine, point, FACADE_RADIUS) : undefined) ?? (outer ? loudestAt(outer, point, 0) : undefined);

/** The point lies outside what the fine map covers: the Île-de-France maps are needed. */
export const needsOuterNoise = (fine: NoiseGrid | null, point: LngLat) => !fine || loudestAt(fine, point, FACADE_RADIUS) === undefined;

/** Day and night levels at a listing, from the Grand Paris maps or else the Île-de-France ones. */
export function noiseLookup(maps: NoiseMaps, point: LngLat): NoiseLookup {
  const day = decodeNoise(read(maps.day, maps.dayOuter, point) ?? 0);
  if (!day) return { status: 'outside' };
  const night = decodeNoise(read(maps.night, maps.nightOuter, point) ?? 0, QUIET_NIGHT);
  return { status: 'found', level: day.level, ...(night ? { night: night.level } : {}), ...(day.air ? { air: true } : {}) };
}

/** Lookup cache key: position (≈1 m). */
export function noiseKey(point: LngLat): string {
  return `${point[0].toFixed(5)},${point[1].toFixed(5)}`;
}

export function sanitizeMaxNoise(value: unknown): number | null {
  return NOISE_LEVELS.includes(value as (typeof NOISE_LEVELS)[number]) ? (value as number) : null;
}

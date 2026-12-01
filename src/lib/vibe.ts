/**
 * Neighborhood vibe around a listing (DATA-18): how many bars and places to eat lie within
 * 200 m, from a gradient map shipped with the extension (src/public/vibe/idf.png, built by
 * scripts/build-vibe.mjs from OpenStreetMap, © OpenStreetMap contributors, ODbL).
 *
 * Pixels are ~100 m; value = bars step × 16 + places to eat step (VIBE_STEPS: exact counts up to 6,
 * then "at least" 8, 10, 12, 15, 20, 25, 30, 40, 50).
 * - bars: bars, pubs, nightclubs, beer gardens;
 * - places to eat: restaurants, fast food, cafés, food courts.
 * The whole Île-de-France box is counted: outside it, there is no map.
 *
 * The scale (calm / balanced / lively) weighs a bar twice a place to eat: bars are what keeps a
 * street awake at night.
 */
import type { LngLat } from './geo';
import { pixelIndex, type Grid } from './raster';

export const VIBE_PATH = '/vibe/idf.png';
export const VIBE_META_PATH = '/vibe/idf.json';
/** Counting radius of the map, in meters (shown in the badge). */
export const VIBE_RADIUS = 200;
/** Counts stored in the map: exact up to VIBE_EXACT_MAX, then "at least" (same table as scripts/build-vibe.mjs). */
export const VIBE_STEPS = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50] as const;
export const VIBE_EXACT_MAX = 6;

export const VIBES = ['calm', 'balanced', 'lively'] as const;
export type Vibe = (typeof VIBES)[number];
export const DEFAULT_VIBE: Vibe = 'calm';

export type VibeLookup =
  /** Counts within VIBE_RADIUS (lower bounds above VIBE_EXACT_MAX). */
  | { status: 'found'; bars: number; food: number }
  /** No map where the listing is. */
  | { status: 'outside' };

/**
 * Activity points: a bar counts twice. Calm up to CALM_MAX, lively from LIVELY_MIN. Calibrated on
 * known places: Rue de Lappe 170, Canal Saint-Martin 50, Batignolles 48, Rue Lecourbe 22, a
 * Boulogne side street 18, Rue de la Pompe 5.
 */
export const CALM_MAX = 10;
export const LIVELY_MIN = 45;

export function activity(bars: number, food: number): number {
  return 2 * bars + food;
}

export function classifyVibe(bars: number, food: number): Vibe {
  const points = activity(bars, food);
  return points <= CALM_MAX ? 'calm' : points >= LIVELY_MIN ? 'lively' : 'balanced';
}

/** Bars and places to eat stored in a pixel value. */
export function decodeVibe(value: number): { bars: number; food: number } {
  return { bars: VIBE_STEPS[value >> 4]!, food: VIBE_STEPS[value & 0x0f]! };
}

export function vibeAt(grid: Grid, point: LngLat): VibeLookup {
  const index = pixelIndex(grid, point);
  if (index < 0) return { status: 'outside' };
  return { status: 'found', ...decodeVibe(grid.data[index]!) };
}

/** 1 for the vibe wanted, 0.5 next to it, 0 at the other end of the scale. */
export function vibeSubScore(actual: Vibe, wanted: Vibe): number {
  const distance = Math.abs(VIBES.indexOf(actual) - VIBES.indexOf(wanted));
  return distance === 0 ? 1 : distance === 1 ? 0.5 : 0;
}

/** Lookup cache key: the map has ~100 m pixels, ~10 m is plenty. */
export function vibeKey(point: LngLat): string {
  return `${point[0].toFixed(4)},${point[1].toFixed(4)}`;
}

export function sanitizeVibe(value: unknown): Vibe | null {
  return VIBES.includes(value as Vibe) ? (value as Vibe) : null;
}

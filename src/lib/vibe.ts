/**
 * Neighborhood vibe around a listing (DATA-18): how many bars and places to eat lie within
 * 200 m, from a gradient map shipped with the extension (src/public/vibe/idf.png, built by
 * scripts/build-vibe.mjs from OpenStreetMap, © OpenStreetMap contributors, ODbL).
 *
 * Pixels are ~100 m; value = bars step × 16 + places to eat step (VIBE_STEPS: exact counts up to 6,
 * then "at least" 8, 10, 12, 15, 20, 25, 30, 40, 50).
 * - bars: bars, pubs, nightclubs, beer gardens;
 * - places to eat: restaurants, fast food, cafés, food courts;
 * - open late, in a second map on the same grid (idf-late.png): any of them closing after midnight
 *   at least one day, open around the clock, or a nightclub (from OSM `opening_hours`).
 * The whole Île-de-France box is counted: outside it, there is no map.
 *
 * The scale (calm / balanced / lively) weighs a bar twice a place to eat, and a place open late
 * 2 more: they are what keeps a street awake at night.
 */
import type { DataFile } from './data-pack';
import type { LngLat } from './geo';
import { pixelIndex, type Grid } from './raster';

export const VIBE_PATH: DataFile = 'vibe.png';
export const VIBE_LATE_PATH: DataFile = 'vibe-late.png';
export const VIBE_META_PATH: DataFile = 'vibe.json';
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
  | { status: 'found'; bars: number; food: number; late: number }
  /** No map where the listing is. */
  | { status: 'outside' };

/** How activity points are counted and where calm and lively start (advanced settings). */
export interface VibeScale {
  barPoints: number;
  foodPoints: number;
  /** Added for each place open late. */
  latePoints: number;
  /** Calm up to this many points. */
  calmMax: number;
  /** Lively from this many points. */
  livelyMin: number;
}

/**
 * Default scale: a bar counts twice, a place open late 2 more; calm up to 10, lively from 50.
 * Calibrated on known places (exact counts): Rue de Lappe 234, Canal Saint-Martin 79,
 * Butte-aux-Cailles 51, Versailles center 46, Rue Lecourbe 29, a Boulogne side street 18,
 * Rue de la Pompe 5.
 */
export const DEFAULT_VIBE_SCALE: VibeScale = { barPoints: 2, foodPoints: 1, latePoints: 2, calmMax: 10, livelyMin: 50 };

export function activity(bars: number, food: number, late = 0, scale: VibeScale = DEFAULT_VIBE_SCALE): number {
  return scale.barPoints * bars + scale.foodPoints * food + scale.latePoints * late;
}

export function classifyVibe(bars: number, food: number, late = 0, scale: VibeScale = DEFAULT_VIBE_SCALE): Vibe {
  const points = activity(bars, food, late, scale);
  return points <= scale.calmMax ? 'calm' : points >= scale.livelyMin ? 'lively' : 'balanced';
}

/** Bars and places to eat stored in a pixel value. */
export function decodeVibe(value: number): { bars: number; food: number } {
  return { bars: VIBE_STEPS[value >> 4]!, food: VIBE_STEPS[value & 0x0f]! };
}

/** Places open late stored in a pixel value of the late map. */
export function decodeLate(value: number): number {
  return VIBE_STEPS[value & 0x0f]!;
}

/** `late`: the late map (same grid), or null when it could not be loaded (counted as none). */
export function vibeAt(grid: Grid, late: Grid | null, point: LngLat): VibeLookup {
  const index = pixelIndex(grid, point);
  if (index < 0) return { status: 'outside' };
  const lateCount = late && late.data.length === grid.data.length ? decodeLate(late.data[index]!) : 0;
  return { status: 'found', ...decodeVibe(grid.data[index]!), late: lateCount };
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

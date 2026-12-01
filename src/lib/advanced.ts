/**
 * Advanced settings (advanced settings page): values that tune the scoring and the badges, which
 * most users never need to change. Part of the profile (so they are backed up and reach the
 * content scripts live), always complete: anything missing or invalid falls back to its default.
 *
 * Rule for new tunable values (thresholds, points, scales): add them here, with a default equal to
 * the current behavior, a sanitizer and a control on the advanced settings page.
 *
 * Every save stores the whole object, defaults included: to change a default later, bump
 * ADVANCED_VERSION and say in `sanitizeAdvanced` which stored values an older version gives up.
 */
import { DEFAULT_DENSITY_LEVELS, type DensityLevels } from './density';
import type { Profile } from './profile';
import { DEFAULT_VIBE_SCALE, type VibeScale } from './vibe';

/** Groups of badge lines that can be hidden on the portals (the score does not change). */
export const BADGE_LINE_GROUPS = ['location', 'zones', 'places', 'criteria', 'shops', 'noise', 'vibe', 'density'] as const;
export type BadgeLineGroup = (typeof BADGE_LINE_GROUPS)[number];

/** Format of the stored settings; see `sanitizeAdvanced`. */
export const ADVANCED_VERSION = 2;

export interface AdvancedSettings {
  version: typeof ADVANCED_VERSION;
  /** Points of the importance levels low, medium and high in the weighted average. */
  weights: [number, number, number];
  vibe: VibeScale;
  density: DensityLevels;
  /** Badge lines not among the main ones on the portals. */
  hiddenLines: BadgeLineGroup[];
  /** Those lines: folded behind the badge's "Show all" button, or not shown at all. */
  unselectedLines: 'fold' | 'hide';
}

export const MAX_WEIGHT_POINTS = 100;

export function defaultAdvanced(): AdvancedSettings {
  return {
    version: ADVANCED_VERSION,
    weights: [1, 2, 3],
    vibe: { ...DEFAULT_VIBE_SCALE },
    density: { ...DEFAULT_DENSITY_LEVELS },
    // Context lines, folded by default: the badge stays short; everything that scores stays.
    hiddenLines: ['location', 'density'],
    unselectedLines: 'fold',
  };
}

const asRecord = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/** A number within [min, max], or the fallback. */
const num = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

export function sanitizeAdvanced(input: unknown): AdvancedSettings {
  const a = asRecord(input);
  const defaults = defaultAdvanced();
  if (!a) return defaults;

  const w = Array.isArray(a.weights) ? a.weights : [];
  const weights = defaults.weights.map((fallback, i) => num(w[i], 0, MAX_WEIGHT_POINTS, fallback)) as AdvancedSettings['weights'];

  const v = asRecord(a.vibe) ?? {};
  const d = defaults.vibe;
  const calmMax = num(v.calmMax, 0, 500, d.calmMax);
  const vibe: VibeScale = {
    barPoints: num(v.barPoints, 0, 10, d.barPoints),
    foodPoints: num(v.foodPoints, 0, 10, d.foodPoints),
    latePoints: num(v.latePoints, 0, 10, d.latePoints),
    calmMax,
    // Lively starts above calm.
    livelyMin: Math.max(calmMax + 1, num(v.livelyMin, 1, 1000, d.livelyMin)),
  };

  // Levels must go up: each one at least the previous one + 1.
  const l = asRecord(a.density) ?? {};
  const density = { ...defaults.density };
  let previous = 0;
  for (const key of Object.keys(density) as (keyof DensityLevels)[]) {
    density[key] = Math.max(previous + 1, Math.round(num(l[key], 1, 200_000, density[key])));
    previous = density[key];
  }

  // The default lines changed in unreleased builds (version 1 and before) and every save stores
  // them: those stored lists are not a choice, the current defaults apply.
  const current = a.version === ADVANCED_VERSION;
  const hidden = current && Array.isArray(a.hiddenLines) ? a.hiddenLines : defaults.hiddenLines;
  const hiddenLines = BADGE_LINE_GROUPS.filter((group) => hidden.includes(group));
  const unselectedLines = a.unselectedLines === 'hide' ? 'hide' : 'fold';
  return { version: ADVANCED_VERSION, weights, vibe, density, hiddenLines, unselectedLines };
}

/** Points of an importance level (1 low, 2 medium, 3 high). */
export function weightPoints(level: 1 | 2 | 3, advanced: AdvancedSettings | undefined): number {
  return (advanced?.weights ?? defaultAdvanced().weights)[level - 1]!;
}

/** One item of the weighted average: a place or a criterion, with its share of the 100 points. */
export interface WeightShare {
  kind: 'place' | 'criterion';
  /** Place name, or criterion key. */
  name: string;
  level: 1 | 2 | 3;
  /** Share of the score, in points out of 100 (rounded). */
  points: number;
}

/**
 * How the 100 points of the score are shared between the places and criteria set, with the
 * current importance points. When a listing gives nothing for a criterion, it is left out and the
 * others share its points.
 */
export function weightShares(profile: Pick<Profile, 'places' | 'criteria' | 'advanced'>): WeightShare[] {
  const items: Omit<WeightShare, 'points'>[] = [
    ...profile.places.map((place) => ({ kind: 'place' as const, name: place.name, level: place.weight })),
    ...Object.entries(profile.criteria)
      .filter(([, criterion]) => criterion !== undefined)
      .map(([key, criterion]) => ({ kind: 'criterion' as const, name: key, level: criterion!.weight })),
  ];
  const total = items.reduce((sum, item) => sum + weightPoints(item.level, profile.advanced), 0);
  return items.map((item) => ({ ...item, points: total > 0 ? Math.round((weightPoints(item.level, profile.advanced) / total) * 100) : 0 }));
}

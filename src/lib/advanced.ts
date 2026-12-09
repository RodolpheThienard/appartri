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
export const BADGE_LINE_GROUPS = ['location', 'zones', 'places', 'criteria', 'shops', 'noise', 'vibe', 'amenities', 'stations', 'nearbyShops', 'markets', 'nearbyAmenities', 'energy', 'market', 'risks', 'density'] as const;
export type BadgeLineGroup = (typeof BADGE_LINE_GROUPS)[number];
/** Where a group of lines shows: always, behind the badge's "Show all", or never. */
export const LINE_DISPLAYS = ['main', 'more', 'never'] as const;
export type LineDisplay = (typeof LINE_DISPLAYS)[number];

/** Format of the stored settings; see `sanitizeAdvanced`. */
export const ADVANCED_VERSION = 5;

export interface AdvancedSettings {
  version: typeof ADVANCED_VERSION;
  /** Points of the importance levels low, medium and high in the weighted average. */
  weights: [number, number, number];
  vibe: VibeScale;
  density: DensityLevels;
  /** Where each group of badge lines shows on the portals. */
  lines: Record<BadgeLineGroup, LineDisplay>;
  /** Lines a result card shows before "Show all", the most important first (the listing page shows all). */
  cardLines: number;
  /** Average cycling speed (km/h) for places measured by cycling time. */
  bikeKmh: number;
}

export const DEFAULT_CARD_LINES = 3;
export const DEFAULT_BIKE_KMH = 15;
export const MIN_BIKE_KMH = 5;
export const MAX_BIKE_KMH = 35;
export const MAX_CARD_LINES = 30;

export const MAX_WEIGHT_POINTS = 100;

export function defaultAdvanced(): AdvancedSettings {
  return {
    version: ADVANCED_VERSION,
    weights: [1, 2, 3],
    vibe: { ...DEFAULT_VIBE_SCALE },
    density: { ...DEFAULT_DENSITY_LEVELS },
    // Short badges by default: context lines behind "Show all", density and risks (information only) never.
    // Groups added later get their default here, also for settings saved before them.
    lines: {
      ...Object.fromEntries(BADGE_LINE_GROUPS.map((group) => [group, 'main'])),
      location: 'more',
      noise: 'more',
      vibe: 'more',
      nearbyShops: 'more',
      markets: 'more',
      nearbyAmenities: 'more',
      energy: 'more',
      market: 'more',
      risks: 'never',
      density: 'never',
    } as AdvancedSettings['lines'],
    cardLines: DEFAULT_CARD_LINES,
    bikeKmh: DEFAULT_BIKE_KMH,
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

  // Lines: a choice per group since version 3. Version 3 (unreleased) only stored its own defaults,
  // as did version 1; version 2 (unreleased) had a list of non-main groups and one choice for all.
  const lines = { ...defaults.lines };
  const stored = asRecord(a.lines);
  if ((a.version === ADVANCED_VERSION || a.version === 4) && stored) {
    for (const group of BADGE_LINE_GROUPS) if (LINE_DISPLAYS.includes(stored[group] as LineDisplay)) lines[group] = stored[group] as LineDisplay;
    // Version 4 showed the risks behind "Show all" by default (v0.27–0.28): that default became "never".
    if (a.version === 4 && stored.risks === 'more') lines.risks = 'never';
  } else if (a.version === 2 && Array.isArray(a.hiddenLines)) {
    for (const group of BADGE_LINE_GROUPS) lines[group] = a.hiddenLines.includes(group) ? (a.unselectedLines === 'hide' ? 'never' : 'more') : 'main';
  }
  const cardLines = Math.round(num(a.cardLines, 1, MAX_CARD_LINES, DEFAULT_CARD_LINES));
  const bikeKmh = Math.round(num(a.bikeKmh, MIN_BIKE_KMH, MAX_BIKE_KMH, DEFAULT_BIKE_KMH) * 2) / 2;
  return { version: ADVANCED_VERSION, weights, vibe, density, lines, cardLines, bikeKmh };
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

/**
 * Listings placed on the map by the user (GEO-04): when a portal hides the address, the user
 * can drop the listing where they know it is. A placement beats every other position source,
 * is never evicted like the caches, and is saved in settings backups.
 */
import { isValidLngLat, type LngLat } from './geo';

export interface ListingPlacement {
  lngLat: LngLat;
  /** What the user saw ("Appartement 2 pièces · Paris 16e (Chaillot)"), to recognize it later. */
  label: string;
  url?: string;
  /** Epoch milliseconds. */
  at: number;
}

/** Listing to place, sent by a content script to the settings page. */
export interface PlacementTarget {
  id: string;
  label: string;
  url?: string;
  /** Current (approximate) position, to start the map there. */
  near?: LngLat;
}

export const MAX_PLACEMENTS = 500;

const PLACE_HASH = '#place=';
const AROUND_HASH = '#around=';

function sanitizeText(v: unknown, max: number): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function sanitizeUrl(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  try {
    const url = new URL(v);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href.slice(0, 500) : undefined;
  } catch {
    return undefined;
  }
}

/** Validates stored placements (possibly corrupted, or from an imported file). */
export function sanitizePlacements(input: unknown): Record<string, ListingPlacement> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return {};
  const result: Record<string, ListingPlacement> = {};
  for (const [id, value] of Object.entries(input).slice(0, MAX_PLACEMENTS)) {
    const item = value as Partial<ListingPlacement> | null;
    if (!id || id.length > 200 || !item || !isValidLngLat(item.lngLat)) continue;
    const url = sanitizeUrl(item.url);
    result[id] = {
      lngLat: [item.lngLat[0], item.lngLat[1]],
      label: sanitizeText(item.label, 200) || id,
      ...(url ? { url } : {}),
      at: typeof item.at === 'number' && Number.isFinite(item.at) ? item.at : 0,
    };
  }
  return result;
}

/** Adds or moves a placement, keeping the most recent ones only. */
export function addPlacement(
  placements: Record<string, ListingPlacement>,
  id: string,
  placement: ListingPlacement,
): Record<string, ListingPlacement> {
  const next = { ...placements, [id]: placement };
  const ids = Object.keys(next);
  if (ids.length <= MAX_PLACEMENTS) return next;
  ids.sort((a, b) => next[a]!.at - next[b]!.at);
  for (const old of ids.slice(0, ids.length - MAX_PLACEMENTS)) delete next[old];
  return next;
}

/** Settings page URL hash carrying the listing to place. */
export function placementHash(target: PlacementTarget): string {
  return PLACE_HASH + encodeURIComponent(JSON.stringify(target));
}

export function parsePlacementHash(hash: string): PlacementTarget | null {
  if (!hash.startsWith(PLACE_HASH)) return null;
  let value: Partial<PlacementTarget>;
  try {
    value = JSON.parse(decodeURIComponent(hash.slice(PLACE_HASH.length)));
  } catch {
    return null;
  }
  return sanitizeTarget(value);
}

export function sanitizeTarget(value: unknown): PlacementTarget | null {
  const v = value as Partial<PlacementTarget> | null;
  if (!v || typeof v.id !== 'string' || !v.id || v.id.length > 200) return null;
  const url = sanitizeUrl(v.url);
  return {
    id: v.id,
    label: sanitizeText(v.label, 200) || v.id,
    ...(url ? { url } : {}),
    ...(isValidLngLat(v.near) ? { near: [v.near[0], v.near[1]] as LngLat } : {}),
  };
}

/** Settings page URL hash carrying a listing whose surroundings to show (it needs a position). */
export function aroundHash(target: PlacementTarget): string {
  return AROUND_HASH + encodeURIComponent(JSON.stringify(target));
}

export function parseAroundHash(hash: string): (PlacementTarget & { near: LngLat }) | null {
  if (!hash.startsWith(AROUND_HASH)) return null;
  let value: unknown;
  try {
    value = JSON.parse(decodeURIComponent(hash.slice(AROUND_HASH.length)));
  } catch {
    return null;
  }
  const target = sanitizeTarget(value);
  return target?.near ? { ...target, near: target.near } : null;
}

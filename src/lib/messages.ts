/** Messages between content scripts and the background script. */
import type { LngLat } from './geo';
import type { DistrictQuery, LocateResult } from './locate';
import type { PlacementTarget } from './placements';
import type { StoreLookup, SupermarketRule } from './supermarkets';

export type Message =
  | { type: 'open-options' }
  | { type: 'locate-district'; query: DistrictQuery }
  /** Opens the settings map to place a listing by hand. */
  | { type: 'place-listing'; target: PlacementTarget }
  /** Opens the settings map around a listing, with the shops nearby. */
  | { type: 'view-around'; target: PlacementTarget }
  /** Nearest grocery store matching the rule (the store list lives in the background). */
  | { type: 'nearest-store'; lngLat: LngLat; rule: SupermarketRule };

export type LocateDistrictResponse = LocateResult;
/** Null when the store list could not be loaded. */
export type NearestStoreResponse = StoreLookup | null;

export function isMessage(value: unknown): value is Message {
  if (typeof value !== 'object' || value === null) return false;
  const message = value as { type?: unknown; query?: unknown; target?: unknown };
  switch (message.type) {
    case 'open-options':
      return true;
    case 'locate-district':
      return typeof message.query === 'object' && message.query !== null;
    case 'place-listing':
    case 'view-around':
      return typeof message.target === 'object' && message.target !== null;
    case 'nearest-store':
      return Array.isArray((value as { lngLat?: unknown }).lngLat) && typeof (value as { rule?: unknown }).rule === 'object';
    default:
      return false;
  }
}

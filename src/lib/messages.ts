/** Messages between content scripts and the background script. */
import type { DistrictQuery, LocateResult } from './locate';
import type { PlacementTarget } from './placements';

export type Message =
  | { type: 'open-options' }
  | { type: 'locate-district'; query: DistrictQuery }
  /** Opens the settings map to place a listing by hand. */
  | { type: 'place-listing'; target: PlacementTarget };

export type LocateDistrictResponse = LocateResult;

export function isMessage(value: unknown): value is Message {
  if (typeof value !== 'object' || value === null) return false;
  const message = value as { type?: unknown; query?: unknown; target?: unknown };
  switch (message.type) {
    case 'open-options':
      return true;
    case 'locate-district':
      return typeof message.query === 'object' && message.query !== null;
    case 'place-listing':
      return typeof message.target === 'object' && message.target !== null;
    default:
      return false;
  }
}

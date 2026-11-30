/** Messages between content scripts and the background script. */
import type { DistrictPoint, DistrictQuery } from './locate';

export type Message = { type: 'open-options' } | { type: 'locate-district'; query: DistrictQuery };

export type LocateDistrictResponse = DistrictPoint | null;

export function isMessage(value: unknown): value is Message {
  if (typeof value !== 'object' || value === null) return false;
  const type = (value as { type?: unknown }).type;
  return type === 'open-options' || (type === 'locate-district' && typeof (value as { query?: unknown }).query === 'object');
}

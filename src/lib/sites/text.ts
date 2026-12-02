/** Text helpers shared by the portal adapters. */
import type { Listing } from '../listing';

/** Description text kept per listing (street names come early). */
export const MAX_DESCRIPTION = 4000;

/** Collapsed, trimmed text content ("" for a missing element). */
export const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** First number of a price text ("1 850 € Prix: 1 850 €." → 1850). */
export function parsePrice(raw: string | undefined): number | undefined {
  const match = /(\d[\d\s  ]*)(?:[.,]\d+)?\s*€/.exec(raw ?? '');
  const n = match ? Number(match[1]!.replace(/\D/g, '')) : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** Rooms and surface from "Appartement · 2 pièces · 42m²" or "Appartement, 3 pièces, 87 mètres carrés." */
export function parseRoomsAndSurface(raw: string | undefined): Pick<Listing, 'rooms' | 'surface'> {
  const result: Pick<Listing, 'rooms' | 'surface'> = {};
  const rooms = /(\d+)\s*pi[eè]ces?/i.exec(raw ?? '');
  if (rooms) result.rooms = Number(rooms[1]);
  const surface = /(\d+(?:[.,]\d+)?)\s*(?:m²|m2|mètres? carrés?)/i.exec(raw ?? '');
  if (surface) result.surface = Number(surface[1]!.replace(',', '.'));
  return result;
}

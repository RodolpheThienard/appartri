/**
 * Leboncoin adapter.
 *
 * Leboncoin pages carry no coordinates: neither the result cards nor the listing page (whose
 * map is loaded later). Both show "Town postcode district" ("Paris 75002 Opéra", or on the
 * listing page "Paris 75007 · Quartier Invalides"), so listings are placed at their district
 * center (geocoded like SeLoger search results) and shown as approximate.
 *
 * Markup is read through Leboncoin's `data-qa-id` markers (more stable than class names).
 * Only real-estate categories are scored: other ads (cars, furniture…) get no badge.
 */
import type { Listing } from '../listing';

export const LEBONCOIN_MATCHES = ['*://*.leboncoin.fr/*'];
export const LEBONCOIN_ORIGINS = ['*://*.leboncoin.fr/*'];

/** Listing IDs are prefixed to never collide with another portal's. */
const ID_PREFIX = 'lbc:';
const REAL_ESTATE_CATEGORIES = new Set(['locations', 'ventes_immobilieres', 'colocations', 'locations_saisonnieres']);
const CARD_SELECTOR = '[data-qa-id="aditem_container"]';

const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** "/ad/locations/3318643430" → { category, id }; null for other URLs. */
export function parseAdUrl(url: string | null | undefined): { category: string; id: string } | null {
  const match = /\/ad\/([a-z_]+)\/(\d+)/.exec(url ?? '');
  return match ? { category: match[1]!, id: match[2]! } : null;
}

/**
 * "Paris 75002 Opéra", "Garches 92380 Porte Jaune - Petit Garches",
 * "Paris 75007 · Quartier Invalides · Voir le plan" → town, postcode, district.
 */
export function parseLocationText(raw: string): Pick<Listing, 'city' | 'postalCode' | 'district'> {
  const clean = raw
    .replace(/^Située à\s*/i, '')
    .replace(/Voir le plan/i, '')
    .split('·')
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\.$/, '')
    .trim();
  const match = /^(.+?)\s+(\d{5})(?:\s+(.+))?$/.exec(clean);
  if (!match) return clean ? { city: clean } : {};
  const district = match[3]?.replace(/^Quartier\s+/i, '').trim();
  return { city: match[1]!, postalCode: match[2]!, ...(district ? { district } : {}) };
}

/** First number of a price text ("1 850 € Prix: 1 850 €." → 1850). */
export function parsePrice(raw: string | undefined): number | undefined {
  const match = /(\d[\d\s  ]*)(?:[.,]\d+)?\s*€/.exec(raw ?? '');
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

/** Result cards (search pages, "similar ads" on listing pages), real-estate ads only. */
export function parseLeboncoinSearch(doc: Document): { listing: Listing; card: HTMLElement }[] {
  return [...doc.querySelectorAll<HTMLElement>(CARD_SELECTOR)].flatMap((card) => {
    const link = card.querySelector<HTMLAnchorElement>('a[href*="/ad/"]');
    const ad = parseAdUrl(link?.getAttribute('href'));
    if (!ad || !REAL_ESTATE_CATEGORIES.has(ad.category)) return [];
    const listing: Listing = { id: ID_PREFIX + ad.id, url: `https://www.leboncoin.fr/ad/${ad.category}/${ad.id}` };

    // Accessible sentences: "Située à Paris 75002 Opéra." and "Prix: 1 850 €.".
    const sentences = [...card.querySelectorAll('p')].map(text);
    const locationText = sentences.find((t) => /^Située à /i.test(t));
    if (locationText) Object.assign(listing, parseLocationText(locationText));

    const title = card.querySelector('[title^="Voir l’annonce"], [title^="Voir l\'annonce"]')?.getAttribute('title');
    if (title) {
      listing.title = title.replace(/^Voir l[’']annonce:\s*/, '');
      Object.assign(listing, parseRoomsAndSurface(listing.title));
    }
    const priceText = sentences.find((t) => /^Prix\s*:/i.test(t)) ?? text(card.querySelector('[data-qa-id="aditem_price"]'));
    const price = parsePrice(priceText);
    if (price !== undefined) listing.price = price;
    return [{ listing, card }];
  });
}

/** Listing page ("/ad/<category>/<id>"), real-estate ads only. No coordinates: see above. */
export function parseLeboncoinDetail(doc: Document): Listing | null {
  const canonical = doc.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.getAttribute('href');
  const ad = parseAdUrl(canonical) ?? parseAdUrl(doc.location?.pathname);
  if (!ad || !REAL_ESTATE_CATEGORIES.has(ad.category)) return null;
  if (!doc.querySelector('[data-qa-id="adview_title"]')) return null;

  const listing: Listing = { id: ID_PREFIX + ad.id, url: `https://www.leboncoin.fr/ad/${ad.category}/${ad.id}` };
  const title = text(doc.querySelector('[data-qa-id="adview_title"] h1') ?? doc.querySelector('[data-qa-id="adview_title"]'));
  if (title) listing.title = title.replace(/\s*\d[\d\s  ]*€.*$/, '').trim();

  // "Paris 75007 · Quartier Invalides · Voir le plan": the paragraph holding the map link.
  const mapLink = doc.querySelector('a[href="#map"]');
  const locationText = text(mapLink?.closest('p') ?? mapLink?.parentElement);
  if (locationText) Object.assign(listing, parseLocationText(locationText));

  const price = parsePrice(text(doc.querySelector('[data-qa-id="adview_price"]')));
  if (price !== undefined) listing.price = price;
  const rooms = /(\d+)/.exec(text(doc.querySelector('[data-qa-id="criteria_item_rooms"]')).replace(/^\D*pièces?/i, ''));
  if (rooms) listing.rooms = Number(rooms[1]);
  const surface = parseRoomsAndSurface(text(doc.querySelector('[data-qa-id="criteria_item_square"]'))).surface;
  if (surface !== undefined) listing.surface = surface;
  else Object.assign(listing, { ...parseRoomsAndSurface(listing.title), ...(listing.rooms ? { rooms: listing.rooms } : {}) });
  return listing;
}

function touchesListings(node: Node, ownTags: readonly string[]): boolean {
  if (node.nodeType !== 1) return false;
  const element = node as Element;
  if (ownTags.includes(element.localName)) return true;
  return (
    element.matches(CARD_SELECTOR) ||
    element.querySelector(CARD_SELECTOR) !== null ||
    element.matches('[data-qa-id="adview_title"], a[href="#map"]') ||
    element.querySelector('[data-qa-id="adview_title"], a[href="#map"]') !== null
  );
}

/** True when DOM changes may affect the listings (see the SeLoger adapter). */
export function affectsLeboncoinListings(records: readonly MutationRecord[], ownTags: readonly string[] = []): boolean {
  for (const record of records) {
    for (const node of record.addedNodes) if (touchesListings(node, ownTags)) return true;
    for (const node of record.removedNodes) if (touchesListings(node, ownTags)) return true;
  }
  return false;
}

export const leboncoinAdapter = {
  name: 'leboncoin',
  parseDetail: parseLeboncoinDetail,
  parseSearch: parseLeboncoinSearch,
  affectsListings: affectsLeboncoinListings,
} satisfies import('./types').SiteAdapter;

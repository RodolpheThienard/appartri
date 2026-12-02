/**
 * Bien'ici adapter.
 *
 * Bien'ici pages carry no coordinates in their markup (the map loads them separately). Cards
 * and listing pages both show "Postcode Town (District)" ("75016 Paris 16e (Chaillot)"), so
 * listings are placed at their district center, like Leboncoin's, and shown as approximate.
 *
 * Bien'ici is a single-page app: the listing page opens over the results, which stay in the DOM.
 * Cards are `.adOverview[data-realestateadid]`; the listing page is `.detailedSheetContainer`.
 */
import type { Listing } from '../listing';
import { MAX_DESCRIPTION, parsePrice, parseRoomsAndSurface, text } from './text';
import { affectsListings as affectsAnyListing } from './observe';

export const BIENICI_MATCHES = ['*://*.bienici.com/*'];
export const BIENICI_ORIGINS = ['*://*.bienici.com/*'];

/** Listing IDs are prefixed to never collide with another portal's. */
const ID_PREFIX = 'bienici:';
const CARD_SELECTOR = '.adOverview[data-realestateadid]';
const DETAIL_SELECTOR = '.detailedSheetContainer';

/** ".../annonce/location/paris-16e/appartement/2pieces/apimo-87516115" → "apimo-87516115". */
export function parseAnnonceUrl(url: string | null | undefined): string | null {
  const match = /\/annonce\/(?:[^/?#]+\/)*([^/?#]+)\/?(?:[?#]|$)/.exec(url ?? '');
  return match ? decodeURIComponent(match[1]!) : null;
}

/** "75016 Paris 16e (Chaillot)", "92380 Garches", "Paris 16e" → town, postcode, district. */
export function parseAddress(raw: string): Pick<Listing, 'city' | 'postalCode' | 'district'> {
  const clean = raw.replace(/\s+/g, ' ').trim();
  const match = /^(?:(\d{5}) )?([^()]+?)(?: \((.+)\))?$/.exec(clean);
  if (!match) return clean ? { city: clean } : {};
  const [, postalCode, city, district] = match;
  return {
    city: city!.trim(),
    ...(postalCode ? { postalCode } : {}),
    ...(district?.trim() ? { district: district.trim() } : {}),
  };
}

const listingUrl = (href: string | null | undefined) => {
  if (!href) return undefined;
  try {
    const url = new URL(href, 'https://www.bienici.com');
    return url.origin + url.pathname;
  } catch {
    return undefined;
  }
};

/** Result cards (search pages, also present under an open listing page). */
export function parseBieniciSearch(doc: Document): { listing: Listing; card: HTMLElement }[] {
  return [...doc.querySelectorAll<HTMLElement>(CARD_SELECTOR)].flatMap((card) => {
    const id = card.dataset.realestateadid;
    if (!id) return [];
    const listing: Listing = { id: ID_PREFIX + id };
    const url = listingUrl(card.querySelector('a.detailedSheetLink, a[href*="/annonce/"]')?.getAttribute('href'));
    if (url) listing.url = url;

    const title = text(card.querySelector('.real-estate-main-info__title'));
    if (title) {
      listing.title = title;
      Object.assign(listing, parseRoomsAndSurface(title));
    }
    const address = text(card.querySelector('.real-estate-main-info__address'));
    if (address) Object.assign(listing, parseAddress(address));
    const price = parsePrice(text(card.querySelector('.ad-price__the-price')));
    if (price !== undefined) listing.price = price;
    return [{ listing, card }];
  });
}

/** Open listing page ("/annonce/…/<id>"). No coordinates: see above. */
export function parseBieniciDetail(doc: Document): Listing | null {
  const sheet = doc.querySelector(DETAIL_SELECTOR);
  const heading = sheet?.querySelector('h1');
  if (!sheet || !heading) return null;
  // The sheet's own elements first (always current in the single-page app), then the URL.
  const id =
    sheet.querySelector<HTMLElement>('[data-realestateadid]')?.dataset.realestateadid ||
    parseAnnonceUrl(doc.location?.pathname) ||
    parseAnnonceUrl(doc.querySelector('link[rel="canonical"]')?.getAttribute('href'));
  if (!id) return null;

  const listing: Listing = { id: ID_PREFIX + id };
  const canonical = doc.querySelector('link[rel="canonical"]')?.getAttribute('href');
  if (parseAnnonceUrl(canonical) === id) listing.url = listingUrl(canonical);

  // <h1>Location appartement 2 pièces 38 m²<span class="fullAddress">75016 Paris 16e (Chaillot)</span></h1>
  const addressEl = heading.querySelector('.fullAddress');
  const address = text(addressEl);
  if (address) Object.assign(listing, parseAddress(address));
  const title = text(heading).slice(0, text(heading).length - address.length).trim();
  if (title) {
    listing.title = title;
    Object.assign(listing, parseRoomsAndSurface(title));
  }
  // Exact figures from the details list ("37,60 m²", "2 pièces").
  for (const info of sheet.querySelectorAll('.allDetails .labelInfo')) {
    const value = text(info);
    if (/^\d+(?:[.,]\d+)? ?m²$/.test(value)) listing.surface = parseRoomsAndSurface(value).surface;
    else if (/^\d+ ?pièces?$/i.test(value)) listing.rooms = parseRoomsAndSurface(value).rooms;
  }
  const price = parsePrice(text(sheet.querySelector('.detailedSheetPrice .ad-price__the-price')));
  if (price !== undefined) listing.price = price;
  // Energy class (DPE): the highlighted line of the scale.
  const energy = text(sheet.querySelector('.dpe .dpe-line.active .dpe-line__classification')).charAt(0);
  if (/^[A-G]$/.test(energy)) listing.energyClass = energy;
  // Its consumption figure (kWh/m²/year), shown on the same line.
  const value = Number(text(sheet.querySelector('.dpe .dpe-line.active .dpe-data .value')).replace(/\s/g, '').replace(',', '.'));
  if (value > 0) listing.energyValue = value;
  // Description, for the street it may name (GEO-02).
  const description = text(sheet.querySelector('.description.vue-description') ?? sheet.querySelector('.see-more-description__content'));
  if (description) listing.description = description.slice(0, MAX_DESCRIPTION);
  return listing;
}

const WATCHED = `${CARD_SELECTOR}, ${DETAIL_SELECTOR}, .fullAddress`;

function touchesListings(element: Element): boolean {
  return element.matches(WATCHED) || element.querySelector(WATCHED) !== null;
}

/** True when DOM changes may affect the listings (see the SeLoger adapter). */
export function affectsBieniciListings(records: readonly MutationRecord[], ownTags: readonly string[] = []): boolean {
  return affectsAnyListing(records, ownTags, touchesListings);
}

export const bieniciAdapter = {
  name: 'bienici',
  parseDetail: parseBieniciDetail,
  parseSearch: parseBieniciSearch,
  affectsListings: affectsBieniciListings,
} satisfies import('./types').SiteAdapter;

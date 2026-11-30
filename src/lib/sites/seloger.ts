/**
 * SeLoger adapter.
 *
 * Listing pages embed their data as JSON in
 * `<script id="__UFRN_LIFECYCLE_SERVERREQUEST__">window["…"]=JSON.parse("…")</script>`.
 * We read that JSON (more stable than the generated CSS class names) and never execute page code.
 *
 * Location: `sections.location.geometry` is a Point when the address is published, otherwise
 * a (Multi)Polygon of the area: we then use its centroid and mark the location as approximate.
 *
 * Search result pages embed the first results in `__UFRN_FETCHER__` (classified-serp-data)
 * but WITHOUT coordinates: only town, postcode and district. Results loaded later (scroll,
 * pagination) are read from the card markup instead.
 */
import type { LngLat } from '../geo';
import type { Listing } from '../listing';

export const SELOGER_MATCHES = ['*://*.seloger.com/*'];
export const SELOGER_ORIGINS = ['*://*.seloger.com/*'];

const STATE_SCRIPT_ID = '__UFRN_LIFECYCLE_SERVERREQUEST__';
const SEARCH_SCRIPT_ID = '__UFRN_FETCHER__';
const CARD_PREFIX = 'classified-card-mfe-';

type Json = Record<string, unknown>;

function get(obj: unknown, ...path: (string | number)[]): unknown {
  let current: unknown = obj;
  for (const key of path) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = (current as Json)[key as string];
  }
  return current;
}

const asNumber = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
};
const asString = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/** Reads embedded page state (`window["…"]=JSON.parse("…")`), or null if absent/unreadable. */
export function readPageState(doc: Document, scriptId = STATE_SCRIPT_ID): Json | null {
  const text = doc.getElementById(scriptId)?.textContent;
  if (!text) return null;
  // window["…"]=JSON.parse("<escaped JSON string>");
  const match = /JSON\.parse\(("(?:[^"\\]|\\.)*")\)/s.exec(text);
  if (!match) return null;
  try {
    const value: unknown = JSON.parse(JSON.parse(match[1]!) as string);
    return typeof value === 'object' && value !== null ? (value as Json) : null;
  } catch {
    return null;
  }
}

function isLngLat(v: unknown): v is LngLat {
  return Array.isArray(v) && v.length >= 2 && asNumber(v[0]) !== undefined && asNumber(v[1]) !== undefined;
}

/** Average of the vertices of every outer ring (good enough for small areas). */
function centroid(rings: LngLat[][]): LngLat | undefined {
  const points = rings.flatMap((ring) => {
    const closed = ring.length > 1 && ring[0]![0] === ring.at(-1)![0] && ring[0]![1] === ring.at(-1)![1];
    return closed ? ring.slice(0, -1) : ring;
  });
  if (points.length === 0) return undefined;
  const [lng, lat] = points.reduce(([a, b], [x, y]) => [a + x, b + y], [0, 0]);
  return [lng / points.length, lat / points.length];
}

export function geometryToLocation(
  geometry: unknown,
  addressPublished: boolean,
): Listing['location'] | undefined {
  const type = get(geometry, 'type');
  const coordinates = get(geometry, 'coordinates');
  if (type === 'Point' && isLngLat(coordinates)) {
    return {
      lngLat: [Number(coordinates[0]), Number(coordinates[1])],
      approximate: !addressPublished,
      source: addressPublished ? 'address' : 'area',
    };
  }
  let outerRings: LngLat[][] = [];
  if (type === 'Polygon' && Array.isArray(coordinates)) outerRings = [coordinates[0]];
  if (type === 'MultiPolygon' && Array.isArray(coordinates)) outerRings = coordinates.map((poly) => poly?.[0]);
  outerRings = outerRings.filter((ring) => Array.isArray(ring) && ring.every(isLngLat));
  const center = centroid(outerRings);
  return center ? { lngLat: center, approximate: true, source: 'area' } : undefined;
}

/** Parses a SeLoger listing page ("annonce"). Returns null on other pages. */
export function parseSelogerDetail(doc: Document): Listing | null {
  const classified = get(readPageState(doc), 'app_cldp', 'data', 'classified');
  const id = asString(get(classified, 'id'));
  if (!id) return null;

  const location = get(classified, 'sections', 'location');
  const product = get(classified, 'legacyTracking', 'products', 0);
  const item = get(classified, 'tracking', 'av_items', 0);
  const canonical = doc.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;

  const listing: Listing = { id };
  const url = asString(canonical);
  const price = asNumber(get(item, 'price')) ?? asNumber(get(product, 'price'));
  const energyClass = asString(get(item, 'energy_certificate')) ?? asString(get(product, 'energy_letter'));
  const district = asString(get(location, 'address', 'district'));
  const surface = asNumber(get(product, 'space'));
  const rooms = asNumber(get(product, 'nb_rooms'));
  const city = asString(get(location, 'address', 'city'));
  const postalCode = asString(get(location, 'address', 'zipCode'));
  const geo = geometryToLocation(get(location, 'geometry'), get(location, 'isAddressPublished') === true);
  if (url) listing.url = url;
  if (price !== undefined) listing.price = price;
  if (surface !== undefined) listing.surface = surface;
  if (rooms !== undefined) listing.rooms = rooms;
  if (city) listing.city = city;
  if (postalCode) listing.postalCode = postalCode;
  if (district) listing.district = district;
  if (energyClass && /^[A-G]$/.test(energyClass)) listing.energyClass = energyClass;
  if (geo) listing.location = geo;
  return listing;
}

// ---- Search result pages -----------------------------------------------------

/** Listings embedded in a search page (first results only), without location. */
export function parseSelogerSearchData(doc: Document): Listing[] {
  const serp = get(readPageState(doc, SEARCH_SCRIPT_ID), 'data', 'classified-serp-data');
  const data = get(serp, 'classifiedsData');
  if (typeof data !== 'object' || data === null) return [];
  return Object.values(data as Json).flatMap((classified): Listing[] => {
    const id = asString(get(classified, 'id'));
    if (!id) return [];
    const listing: Listing = { id };
    const url = asString(get(classified, 'url'));
    const price = asNumber(get(classified, 'rawData', 'price')) ?? asNumber(get(classified, 'tracking', 'price'));
    const surface = asNumber(get(classified, 'rawData', 'surface', 'main'));
    const rooms = asNumber(get(classified, 'rawData', 'nbroom'));
    const city = asString(get(classified, 'location', 'address', 'city'));
    const postalCode = asString(get(classified, 'location', 'address', 'zipCode'));
    const district = asString(get(classified, 'location', 'address', 'district'));
    const energyClass = asString(get(classified, 'energyClass'));
    if (url) listing.url = url;
    if (price !== undefined) listing.price = price;
    if (surface !== undefined) listing.surface = surface;
    if (rooms !== undefined) listing.rooms = rooms;
    if (city) listing.city = city;
    if (postalCode) listing.postalCode = postalCode;
    if (district) listing.district = district;
    if (energyClass && /^[A-G]$/.test(energyClass)) listing.energyClass = energyClass;
    return [listing];
  });
}

/** Result cards of a search page, by listing ID. */
export function findSelogerCards(root: ParentNode): Map<string, HTMLElement> {
  const cards = new Map<string, HTMLElement>();
  for (const card of root.querySelectorAll<HTMLElement>(`[data-testid^="${CARD_PREFIX}"]`)) {
    const id = card.dataset.testid!.slice(CARD_PREFIX.length);
    if (/^[A-Z0-9]+$/i.test(id)) cards.set(id, card);
  }
  return cards;
}

/** "Gros Caillou, Paris 7ème arrondissement (75007)" → district, city, postcode. */
export function parseCardAddress(text: string): Pick<Listing, 'district' | 'city' | 'postalCode'> {
  const clean = text.replace(/\s+/g, ' ').trim();
  const match = /^(?:(.*?),\s*)?(.+?)\s*\((\d{5})\)$/.exec(clean);
  if (!match) return clean ? { city: clean } : {};
  const [, district, city, postalCode] = match;
  return { ...(district ? { district } : {}), city: city!, postalCode: postalCode! };
}

const digits = (text: string | null | undefined): number | undefined => {
  const n = Number((text ?? '').replace(/[^\d,]/g, '').replace(',', '.'));
  return text && Number.isFinite(n) && n > 0 ? n : undefined;
};

/** Reads a result card's own markup (for results not in the embedded data). */
export function parseSelogerCard(id: string, card: Element): Listing {
  const listing: Listing = { id };
  const link = card.querySelector<HTMLAnchorElement>('a[data-testid="card-mfe-covering-link-testid"]');
  if (link?.href) listing.url = link.href.split('?')[0]!;
  const address = card.querySelector('[data-testid="cardmfe-description-box-address"]')?.textContent;
  if (address) Object.assign(listing, parseCardAddress(address));
  const price = digits(card.querySelector('[data-testid="cardmfe-price-testid"]')?.textContent);
  if (price !== undefined) listing.price = price;
  const rooms = /(\d+)\s*pi[eè]ce/i.exec(card.querySelector('[data-testid="cardmfe-keyfacts-testid"]')?.textContent ?? '');
  if (rooms) listing.rooms = Number(rooms[1]);
  return listing;
}

/** Every result card of a search page with its listing: embedded data first, card markup otherwise. */
export function parseSelogerSearch(doc: Document): { listing: Listing; card: HTMLElement }[] {
  const embedded = new Map(parseSelogerSearchData(doc).map((listing) => [listing.id, listing]));
  return [...findSelogerCards(doc)].map(([id, card]) => ({
    listing: embedded.get(id) ?? parseSelogerCard(id, card),
    card,
  }));
}

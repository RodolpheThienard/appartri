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
import { affectsListings as affectsAnyListing } from './observe';
import { MAX_DESCRIPTION, text } from './text';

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

// Parsed embedded states, per document and script ID. A state is parsed again only when the
// portal replaces the script's text node: the JSON can weigh hundreds of kB.
const stateCache = new WeakMap<Document, Map<string, { node: Node | null; value: Json | null }>>();

/** Reads embedded page state (`window["…"]=JSON.parse("…")`), or null if absent/unreadable. */
export function readPageState(doc: Document, scriptId = STATE_SCRIPT_ID): Json | null {
  const node = doc.getElementById(scriptId)?.firstChild ?? null;
  let cache = stateCache.get(doc);
  const cached = cache?.get(scriptId);
  if (cached && cached.node === node) return cached.value;
  const value = parseState(node?.textContent);
  if (!cache) stateCache.set(doc, (cache = new Map()));
  cache.set(scriptId, { node, value });
  return value;
}

function parseState(text: string | null | undefined): Json | null {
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

const SCRIPT_IDS = new Set([STATE_SCRIPT_ID, SEARCH_SCRIPT_ID]);
const CARD_SELECTOR = `[data-testid^="${CARD_PREFIX}"]`;

function touchesListings(element: Element): boolean {
  if (element.localName === 'script') return SCRIPT_IDS.has(element.id);
  return element.matches(CARD_SELECTOR) || element.querySelector(CARD_SELECTOR) !== null;
}

/**
 * True when DOM changes may affect the listings: cards or embedded data added / replaced,
 * or one of our badges removed by the portal. Everything else (carousels, ads, animations)
 * is ignored, so the content script stays idle on busy pages.
 */
export function affectsListings(records: readonly MutationRecord[], ownTags: readonly string[] = []): boolean {
  return affectsAnyListing(records, ownTags, touchesListings);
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

/**
 * Consumption figure of the listing's DPE (kWh/m²/year, primary energy), from the page's energy
 * certificates; left out for a DPE made before July 2021 (another method, not in the ADEME records).
 */
export function selogerEnergyValue(energy: unknown): number | undefined {
  const certificates = get(energy, 'certificates');
  for (const certificate of Array.isArray(certificates) ? certificates : []) {
    const scales = get(certificate, 'scales');
    for (const scale of Array.isArray(scales) ? scales : []) {
      const type = asString(get(scale, 'type')) ?? '';
      if (!/ENERGY/i.test(type) || /BEFORE/i.test(type)) continue;
      const values = get(scale, 'values');
      for (const value of Array.isArray(values) ? values : []) {
        const match = /^(\d+(?:[.,]\d+)?)\s*kWh/i.exec(asString(get(value, 'value')) ?? '');
        if (match) return Number(match[1]!.replace(',', '.'));
      }
    }
  }
  return undefined;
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
  const energyValue = selogerEnergyValue(get(classified, 'sections', 'energy'));
  if (energyValue !== undefined) listing.energyValue = energyValue;
  if (geo) listing.location = geo;
  // Description, for the street it may name (GEO-02); the page's text as a fallback.
  const description =
    asString(get(classified, 'sections', 'mainDescription', 'description')) ?? text(doc.querySelector('[data-testid="cdp-main-description-expandable-text"]'));
  if (description) listing.description = description.slice(0, MAX_DESCRIPTION);
  return listing;
}

// ---- Search result pages -----------------------------------------------------

const searchListingsCache = new WeakMap<object, Listing[]>();

/** Listings embedded in a search page (first results only), without location. */
export function parseSelogerSearchData(doc: Document): Listing[] {
  const state = readPageState(doc, SEARCH_SCRIPT_ID);
  if (!state) return [];
  const cached = searchListingsCache.get(state);
  if (cached) return cached;
  const listings = readSearchListings(state);
  searchListingsCache.set(state, listings);
  return listings;
}

function readSearchListings(state: Json): Listing[] {
  const serp = get(state, 'data', 'classified-serp-data');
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

/**
 * Postcode of a Paris / Lyon / Marseille arrondissement written as a town name
 * ("Paris 7ème arrondissement" → 75007, "Lyon 3e" → 69003, "Marseille 13ème" → 13013).
 */
export function arrondissementPostcode(city: string | undefined): string | undefined {
  const match = /^(paris|lyon|marseille)\s+(\d{1,2})\s*(?:er|e|ème|eme|è)?\b/i.exec(city?.trim() ?? '');
  if (!match) return undefined;
  const n = Number(match[2]);
  const town = match[1]!.toLowerCase();
  if (town === 'paris' && n >= 1 && n <= 20) return `750${String(n).padStart(2, '0')}`;
  if (town === 'lyon' && n >= 1 && n <= 9) return `6900${n}`;
  if (town === 'marseille' && n >= 1 && n <= 16) return `130${String(n).padStart(2, '0')}`;
  return undefined;
}

/** Town from the card link title: "Appartement à louer - Paris 7ème arrondissement - 2 500 € - …". */
export function cityFromCardTitle(title: string | null | undefined): string | undefined {
  const parts = (title ?? '').split(' - ').map((part) => part.trim());
  const city = parts[1];
  return city && !/€|\d+\s*m²/.test(city) ? city : undefined;
}

/** Town slug and postcode from a listing URL: ".../boulogne-billancourt-92/boulogne-billancourt-92100/ID". */
export function locationFromListingUrl(url: string | undefined): Pick<Listing, 'city' | 'postalCode'> {
  const match = /\/annonce\/[^/]+\/[^/]+\/[^/]+\/([a-z0-9-]+?)-(\d{5})\/[^/]+$/i.exec(url?.split(/[?#]/)[0] ?? '');
  if (!match) return {};
  const city = match[1]!.replace(/-/g, ' ');
  // "paris-75000" is the whole city, not a real postcode.
  return /^(75000|69000|13000)$/.test(match[2]!) ? { city } : { city, postalCode: match[2]! };
}

/**
 * Reads a result card's own markup (results not in the embedded data, e.g. loaded later or
 * after navigating from another page). Location, from most to least precise: the address line,
 * the town in the link title, the town in the listing URL.
 */
export function parseSelogerCard(id: string, card: Element): Listing {
  const listing: Listing = { id };
  const link = card.querySelector<HTMLAnchorElement>('a[data-testid="card-mfe-covering-link-testid"]') ?? card.querySelector<HTMLAnchorElement>('a[href*="/annonce/"]');
  if (link?.href) listing.url = link.href.split('?')[0]!;
  const address = card.querySelector('[data-testid="cardmfe-description-box-address"]')?.textContent;
  if (address) Object.assign(listing, parseCardAddress(address));
  if (!listing.city) {
    const fromTitle = cityFromCardTitle(link?.getAttribute('title'));
    if (fromTitle) listing.city = fromTitle;
  }
  if (!listing.city || !listing.postalCode) {
    const fromUrl = locationFromListingUrl(listing.url);
    if (!listing.city && fromUrl.city) listing.city = fromUrl.city;
    if (!listing.postalCode && fromUrl.postalCode) listing.postalCode = fromUrl.postalCode;
  }
  if (!listing.postalCode) {
    const postalCode = arrondissementPostcode(listing.city);
    if (postalCode) listing.postalCode = postalCode;
  }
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

export const selogerAdapter = {
  name: 'seloger',
  parseDetail: parseSelogerDetail,
  parseSearch: parseSelogerSearch,
  affectsListings,
} satisfies import('./types').SiteAdapter;

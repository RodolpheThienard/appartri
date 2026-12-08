/**
 * Grocery stores near a listing (DATA-21): size (convenience / supermarket / hypermarket) and
 * price range (hard-discount → high), from the store's brand.
 *
 * Data: Île-de-France stores from OpenStreetMap (© OpenStreetMap contributors, ODbL), shipped
 * with the extension in `src/public/shops/idf.json` (scripts/build-shops.mjs), the file shared
 * with the food shops (shops.ts): nothing is sent anywhere. The background script loads it once and answers lookups from content scripts.
 *
 * Walking time: straight-line distance × 1.25 (detours) at 1.25 m/s, i.e. 60 m of straight line
 * per minute — the same walking model as the public transport estimate (transit.ts).
 *
 * Price ranges are our own reading of public price surveys of French chains, by brand: an
 * indication, not a measure. Unknown brands have no price range.
 */
import type { DataFile } from './data-pack';
import { distanceKm, type LngLat } from './geo';

export const STORES_PATH: DataFile = 'shops.json';

/** Smallest first. */
export const STORE_SIZES = ['convenience', 'supermarket', 'hypermarket'] as const;
export type StoreSize = (typeof STORE_SIZES)[number];

/** Cheapest first. */
export const PRICE_LEVELS = ['discount', 'low', 'mid', 'high'] as const;
export type PriceLevel = (typeof PRICE_LEVELS)[number];

/** What the user wants nearby: a store of at least `size`, in one of `prices`, within `minutes` on foot. */
export interface SupermarketRule {
  minutes: number;
  size: StoreSize;
  /** Accepted price ranges; all of them also accept stores of unknown price. */
  prices: PriceLevel[];
}

export const DEFAULT_SUPERMARKET_RULE: SupermarketRule = { minutes: 10, size: 'supermarket', prices: [...PRICE_LEVELS] };
export const MAX_SUPERMARKET_MINUTES = 30;

/** Straight-line meters walked per minute (1.25 m/s, 1.25 detour factor). */
export const WALK_METERS_PER_MINUTE = 60;

export interface StoreClass {
  size: StoreSize;
  price?: PriceLevel;
}

/**
 * Brand table, first match wins on the normalized brand / name (accents, case and punctuation
 * ignored), as a prefix. `size` absent: taken from the OSM tag (supermarket or convenience).
 */
const BRANDS: [prefix: string, size: StoreSize | null, price: PriceLevel | null][] = [
  // Hard-discount.
  ['lidl', 'supermarket', 'discount'],
  ['aldi', 'supermarket', 'discount'],
  ['netto', 'supermarket', 'discount'],
  ['leader price', 'supermarket', 'discount'],
  ['norma', 'supermarket', 'discount'],
  ['le mutant', 'supermarket', 'discount'],
  ['primaprix', null, 'discount'],
  ['nous anti gaspi', 'convenience', 'low'],
  // E.Leclerc.
  ['e leclerc express', 'supermarket', 'low'],
  ['centre commercial e leclerc', 'hypermarket', 'low'],
  ['e leclerc', 'hypermarket', 'low'],
  ['leclerc', 'hypermarket', 'low'],
  // Auchan.
  ['auchan supermarche', 'supermarket', 'low'],
  ['my auchan', 'convenience', 'mid'],
  ['auchan pieton', 'convenience', 'mid'],
  ['auchan', 'hypermarket', 'low'],
  // Intermarché.
  ['intermarche express', 'convenience', 'mid'],
  ['intermarche contact', 'convenience', 'mid'],
  ['intermarche hyper', 'hypermarket', 'low'],
  ['intermarche', 'supermarket', 'low'],
  // Système U.
  ['hyper u', 'hypermarket', 'mid'],
  ['super u', 'supermarket', 'mid'],
  ['u express', 'convenience', 'mid'],
  ['utile', 'convenience', 'mid'],
  // Carrefour.
  ['carrefour market', 'supermarket', 'mid'],
  ['carrefour city', 'convenience', 'high'],
  ['carrefour express', 'convenience', 'high'],
  ['carrefour contact', 'convenience', 'mid'],
  ['carrefour bio', 'convenience', 'high'],
  ['carrefour', 'hypermarket', 'mid'],
  // Casino and others.
  ['geant casino', 'hypermarket', 'mid'],
  ['casino shop', 'convenience', 'high'],
  ['petit casino', 'convenience', 'high'],
  ['le petit casino', 'convenience', 'high'],
  ['casino', 'supermarket', 'mid'],
  ['cora', 'hypermarket', 'mid'],
  ['match', 'supermarket', 'mid'],
  ['grand frais', 'supermarket', 'mid'],
  ['marche frais', 'supermarket', 'mid'],
  // City stores.
  ['monoprix', 'supermarket', 'high'],
  ['monop', 'convenience', 'high'],
  ['franprix', 'convenience', 'high'],
  ['g20', null, 'high'],
  ['diagonal', null, 'high'],
  ['diago', null, 'high'],
  ['sitis', null, 'high'],
  ['coccimarket', 'convenience', 'high'],
  ['cocci market', 'convenience', 'high'],
  ['coccinelle supermarche', 'supermarket', 'mid'],
  ['coccinelle', 'convenience', 'high'],
  ['proxi', 'convenience', 'high'],
  ['spar', 'convenience', 'high'],
  ['vival', 'convenience', 'high'],
  ['8 a huit', 'convenience', 'high'],
  ['epi service', 'convenience', 'high'],
  ['panier sympa', 'convenience', 'high'],
  ['votre marche', 'convenience', 'high'],
  ['le marche d a cote', 'convenience', 'high'],
  ['bonjour', 'convenience', 'high'],
  ['day by day', 'convenience', 'high'],
  // Organic and delicatessen.
  ['naturalia', null, 'high'],
  ['biocoop', null, 'high'],
  ['la vie claire', null, 'high'],
  ['bio c bon', null, 'high'],
  ['natureo', null, 'high'],
  ['so bio', null, 'high'],
  ['les comptoirs de la bio', null, 'high'],
  ['l eau vive', null, 'high'],
  ['la grande epicerie', null, 'high'],
];

export const normalizeBrand = (text: string): string =>
  text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Size and price range of a store from its brand / name and its OSM tag (0 convenience, 1 supermarket). */
export function classifyStore(label: string, kind: number): StoreClass {
  const name = normalizeBrand(label);
  const tagSize: StoreSize = kind === 1 ? 'supermarket' : 'convenience';
  for (const [prefix, size, price] of BRANDS) {
    if (name === prefix || name.startsWith(`${prefix} `)) return { size: size ?? tagSize, ...(price ? { price } : {}) };
  }
  return { size: tagSize };
}

export function matchesRule(store: StoreClass, rule: SupermarketRule): boolean {
  if (STORE_SIZES.indexOf(store.size) < STORE_SIZES.indexOf(rule.size)) return false;
  if (!store.price) return PRICE_LEVELS.every((level) => rule.prices.includes(level));
  return rule.prices.includes(store.price);
}

/**
 * Kinds of shops in the file (src/lib/shops.ts for the food shops). Grocery stores first: their
 * index is the OSM tag (0 convenience, 1 supermarket) `classifyStore` takes.
 */
export const POI_CATEGORIES = [
  'convenience',
  'supermarket',
  'greengrocer',
  'bakery',
  'butcher',
  'cheese',
  'seafood',
  'deli',
  'market',
  // Places besides shops (amenities.ts).
  'park',
  'pharmacy',
  'doctor',
  'sport',
  'pool',
  'cinema',
  'library',
  'theatre',
] as const;
export type PoiCategory = (typeof POI_CATEGORIES)[number];
/** Kinds that are grocery stores (size and price range). */
const isStoreKind = (kind: number) => kind <= 1;

export interface StoreData {
  date: string;
  names: string[];
  /** [lng, lat, name index, kind (index in POI_CATEGORIES), …] */
  shops: number[];
  /** Markets (DATA-22), by shop index: days held (bit 0 Monday … bit 6 Sunday, 0 unknown) and hours as published. */
  markets?: Map<number, MarketDays>;
  /** Parks (DATA-13), by shop index: radius in meters of a circle of about their size (distances go to the edge). */
  radii?: Map<number, number>;
  /** Largest of `radii`, in meters. */
  maxRadius?: number;
}

export interface MarketDays {
  days: number;
  hours: string;
}

/**
 * Validates the shipped shop file (null when unusable). Version 2 (DATA-20): `categories` names
 * the kinds, positions are integers in 1e-5 degrees from `origin`; kinds this build does not know
 * are skipped. Version 1: grocery stores only, absolute positions.
 */
export function sanitizeStores(input: unknown): StoreData | null {
  const data = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : null;
  if (!data || !Array.isArray(data.names)) return null;
  const list = data.v === 2 ? data.pois : data.v === 1 ? data.shops : null;
  if (!Array.isArray(list) || list.length % 4 !== 0 || !list.every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  const names = data.names.map(String);
  if (data.v === 1) return { date: String(data.date ?? ''), names, shops: list as number[] };
  const origin = data.origin;
  if (!Array.isArray(origin) || typeof origin[0] !== 'number' || typeof origin[1] !== 'number' || !Array.isArray(data.categories)) return null;
  const kinds = data.categories.map((name) => POI_CATEGORIES.indexOf(name as PoiCategory));
  const [x0, y0] = [Math.round(origin[0] * 1e5), Math.round(origin[1] * 1e5)];
  const shops: number[] = [];
  // File index → index here (kinds skipped shift them).
  const kept = new Map<number, number>();
  // `delta`: each x is from the previous shop's (west to east), not from the origin.
  const delta = data.delta === true;
  let x = x0;
  for (let i = 0; i < list.length; i += 4) {
    x = delta ? x + list[i]! : x0 + list[i]!;
    const kind = kinds[list[i + 3]!] ?? -1;
    if (kind < 0) continue;
    kept.set(i / 4, shops.length / 4);
    shops.push(x / 1e5, (y0 + list[i + 1]!) / 1e5, list[i + 2]!, kind);
  }
  // Markets: [file index, days mask, hours text].
  const markets = new Map<number, MarketDays>();
  for (const entry of Array.isArray(data.markets) ? data.markets : []) {
    if (!Array.isArray(entry) || typeof entry[1] !== 'number') continue;
    const index = kept.get(entry[0]);
    if (index !== undefined) markets.set(index, { days: entry[1] & 127, hours: typeof entry[2] === 'string' ? entry[2].slice(0, 120) : '' });
  }
  // Parks: [file index, radius in meters].
  const radii = new Map<number, number>();
  for (const entry of Array.isArray(data.parks) ? data.parks : []) {
    if (!Array.isArray(entry) || typeof entry[1] !== 'number' || !Number.isFinite(entry[1])) continue;
    const index = kept.get(entry[0]);
    if (index !== undefined) radii.set(index, Math.min(3000, Math.max(0, entry[1])));
  }
  return { date: String(data.date ?? ''), names, shops, ...(markets.size ? { markets } : {}), ...(radii.size ? { radii, maxRadius: Math.max(...radii.values()) } : {}) };
}

/** Grid cell size, in degrees (about 1.1 km north–south, 0.7 km east–west around Paris). */
const CELL = 0.01;

interface StoreIndex {
  /** Null for shops that are not grocery stores. */
  classes: (StoreClass | null)[];
  cells: Map<string, number[]>;
  bbox: [minLng: number, minLat: number, maxLng: number, maxLat: number];
}

const indexes = new WeakMap<StoreData, StoreIndex>();

function indexOf(data: StoreData): StoreIndex {
  let index = indexes.get(data);
  if (index) return index;
  const classes: (StoreClass | null)[] = [];
  const cells = new Map<string, number[]>();
  const bbox: StoreIndex['bbox'] = [Infinity, Infinity, -Infinity, -Infinity];
  const shops = data.shops;
  for (let i = 0; i < shops.length; i += 4) {
    const lng = shops[i]!;
    const lat = shops[i + 1]!;
    const kind = shops[i + 3]!;
    classes.push(isStoreKind(kind) ? classifyStore(data.names[shops[i + 2]!] ?? '', kind) : null);
    const key = `${Math.floor(lng / CELL)}|${Math.floor(lat / CELL)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key)!.push(i / 4);
    bbox[0] = Math.min(bbox[0], lng);
    bbox[1] = Math.min(bbox[1], lat);
    bbox[2] = Math.max(bbox[2], lng);
    bbox[3] = Math.max(bbox[3], lat);
  }
  index = { classes, cells, bbox };
  indexes.set(data, index);
  return index;
}

/** Result of a lookup around a listing. */
export type StoreLookup =
  | { status: 'found'; name: string; size: StoreSize; price?: PriceLevel; meters: number }
  /** No matching store within the search radius. */
  | { status: 'none' }
  /** The listing is outside the area the store data covers. */
  | { status: 'outside' };

/** Walking minutes for a straight-line distance. */
export const walkMinutes = (meters: number): number => meters / WALK_METERS_PER_MINUTE;

/** Radius searched for a rule: twice its time, so a slightly-too-far store still scores a bit. */
export const searchMeters = (rule: SupermarketRule): number => 2 * rule.minutes * WALK_METERS_PER_MINUTE;

/** The nearest shop `accept`s (by index), within `maxMeters`; 'outside' beyond the data's area. */
export function nearestPoi(data: StoreData, point: LngLat, accept: (index: number) => boolean, maxMeters: number): { index: number; meters: number } | 'none' | 'outside' {
  const { cells, bbox } = indexOf(data);
  const [lng, lat] = point;
  // About 2 km of margin around the data: beyond it, no data rather than "no store".
  const margin = 0.03;
  if (lng < bbox[0] - margin || lng > bbox[2] + margin || lat < bbox[1] - margin || lat > bbox[3] + margin) return 'outside';
  const dLat = maxMeters / 111_320;
  const dLng = dLat / Math.cos((lat * Math.PI) / 180);
  let best = -1;
  let bestMeters = maxMeters;
  for (let x = Math.floor((lng - dLng) / CELL); x <= Math.floor((lng + dLng) / CELL); x++) {
    for (let y = Math.floor((lat - dLat) / CELL); y <= Math.floor((lat + dLat) / CELL); y++) {
      for (const i of cells.get(`${x}|${y}`) ?? []) {
        if (!accept(i)) continue;
        const meters = distanceKm(point, [data.shops[i * 4]!, data.shops[i * 4 + 1]!]) * 1000;
        if (meters <= bestMeters) {
          best = i;
          bestMeters = meters;
        }
      }
    }
  }
  return best < 0 ? 'none' : { index: best, meters: Math.round(bestMeters) };
}

/**
 * The nearest shop of each kind given (by kind index), within `maxMeters`, in one pass over the
 * grid cells; 'outside' beyond the data's area. Candidates are compared on a flat-earth distance
 * (exact enough within a few km), the winners measured exactly.
 */
export function nearestPerKind(data: StoreData, point: LngLat, kinds: readonly number[], maxMeters: number): Map<number, { index: number; meters: number }> | 'outside' {
  const { cells, bbox } = indexOf(data);
  const [lng, lat] = point;
  const margin = 0.03;
  if (lng < bbox[0] - margin || lng > bbox[2] + margin || lat < bbox[1] - margin || lat > bbox[3] + margin) return 'outside';
  const dLat = maxMeters / 111_320;
  const cosLat = Math.cos((lat * Math.PI) / 180);
  const dLng = dLat / cosLat;
  const maxSquared = dLat * dLat;
  // Best squared distance (in degrees of latitude) and index, per wanted kind.
  const best = new Map<number, { index: number; squared: number }>(kinds.map((kind) => [kind, { index: -1, squared: maxSquared }]));
  const shops = data.shops;
  const radii = data.radii;
  // Parks are measured to their edge: they may lie farther than the search radius.
  const reach = (data.maxRadius ?? 0) / 111_320;
  const wantsParks = radii !== undefined && kinds.includes(POI_CATEGORIES.indexOf('park'));
  const spanLat = dLat + (wantsParks ? reach : 0);
  const spanLng = spanLat / cosLat;
  for (let x = Math.floor((lng - spanLng) / CELL); x <= Math.floor((lng + spanLng) / CELL); x++) {
    for (let y = Math.floor((lat - spanLat) / CELL); y <= Math.floor((lat + spanLat) / CELL); y++) {
      for (const i of cells.get(`${x}|${y}`) ?? []) {
        const slot = best.get(shops[i * 4 + 3]!);
        if (!slot) continue;
        const dx = (shops[i * 4]! - lng) * cosLat;
        const dy = shops[i * 4 + 1]! - lat;
        let squared = dx * dx + dy * dy;
        const radius = radii?.get(i);
        if (radius) {
          const edge = Math.max(0, Math.sqrt(squared) - radius / 111_320);
          squared = edge * edge;
        }
        if (squared <= slot.squared) {
          slot.index = i;
          slot.squared = squared;
        }
      }
    }
  }
  const found = new Map<number, { index: number; meters: number }>();
  for (const [kind, { index }] of best) {
    if (index < 0) continue;
    const meters = distanceKm(point, [shops[index * 4]!, shops[index * 4 + 1]!]) * 1000 - (radii?.get(index) ?? 0);
    found.set(kind, { index, meters: Math.max(0, Math.round(meters)) });
  }
  return found;
}

/** Kind (index in POI_CATEGORIES) of the shop at `index`. */
export const poiKind = (data: StoreData, index: number): number => data.shops[index * 4 + 3]!;
/** Name of the shop at `index` ('' when unnamed). */
export const poiName = (data: StoreData, index: number): string => data.names[data.shops[index * 4 + 2]!] ?? '';

/** Nearest store matching the rule, within `maxMeters` of the point. */
export function nearestStore(data: StoreData, point: LngLat, rule: SupermarketRule, maxMeters = searchMeters(rule)): StoreLookup {
  const { classes } = indexOf(data);
  const found = nearestPoi(data, point, (i) => classes[i] !== null && matchesRule(classes[i]!, rule), maxMeters);
  if (found === 'outside' || found === 'none') return { status: found };
  const { size, price } = classes[found.index]!;
  return { status: 'found', name: poiName(data, found.index), size, ...(price ? { price } : {}), meters: found.meters };
}

export interface NearbyStore extends StoreClass {
  name: string;
  lngLat: LngLat;
  meters: number;
}

/** Every store within `maxMeters` of the point, nearest first (at most `limit`). */
export function storesAround(data: StoreData, point: LngLat, maxMeters: number, limit = 12): NearbyStore[] {
  const { classes, cells } = indexOf(data);
  const [lng, lat] = point;
  const dLat = maxMeters / 111_320;
  const dLng = dLat / Math.cos((lat * Math.PI) / 180);
  const found: NearbyStore[] = [];
  for (let x = Math.floor((lng - dLng) / CELL); x <= Math.floor((lng + dLng) / CELL); x++) {
    for (let y = Math.floor((lat - dLat) / CELL); y <= Math.floor((lat + dLat) / CELL); y++) {
      for (const i of cells.get(`${x}|${y}`) ?? []) {
        if (!classes[i]) continue;
        const at: LngLat = [data.shops[i * 4]!, data.shops[i * 4 + 1]!];
        const meters = distanceKm(point, at) * 1000;
        if (meters <= maxMeters) found.push({ name: poiName(data, i), lngLat: at, meters: Math.round(meters), ...classes[i] });
      }
    }
  }
  return found.sort((a, b) => a.meters - b.meters).slice(0, limit);
}

/** Every grocery store with its class, for the settings map. */
export function allStores(data: StoreData): (StoreClass & { name: string; lngLat: LngLat })[] {
  const { classes } = indexOf(data);
  return classes.flatMap((store, i) => (store ? [{ ...store, name: poiName(data, i), lngLat: [data.shops[i * 4]!, data.shops[i * 4 + 1]!] as LngLat }] : []));
}

/** Every shop of the kinds given, nearest first, within `maxMeters` (at most `limit`). */
export function poisAround(data: StoreData, point: LngLat, kinds: readonly number[], maxMeters: number, limit = Infinity): { index: number; lngLat: LngLat; meters: number }[] {
  const { cells } = indexOf(data);
  const [lng, lat] = point;
  const dLat = maxMeters / 111_320;
  const dLng = dLat / Math.cos((lat * Math.PI) / 180);
  const found: { index: number; lngLat: LngLat; meters: number }[] = [];
  for (let x = Math.floor((lng - dLng) / CELL); x <= Math.floor((lng + dLng) / CELL); x++) {
    for (let y = Math.floor((lat - dLat) / CELL); y <= Math.floor((lat + dLat) / CELL); y++) {
      for (const i of cells.get(`${x}|${y}`) ?? []) {
        if (!kinds.includes(poiKind(data, i))) continue;
        const at: LngLat = [data.shops[i * 4]!, data.shops[i * 4 + 1]!];
        const meters = distanceKm(point, at) * 1000;
        if (meters <= maxMeters) found.push({ index: i, lngLat: at, meters: Math.round(meters) });
      }
    }
  }
  return found.sort((a, b) => a.meters - b.meters).slice(0, limit);
}

/** Lookup cache key: position (≈1 m) and rule. */
export function lookupKey(point: LngLat, rule: SupermarketRule): string {
  return `${point[0].toFixed(5)},${point[1].toFixed(5)}|${rule.minutes}|${rule.size}|${[...rule.prices].sort().join(',')}`;
}

export function sanitizeSupermarketRule(input: unknown): SupermarketRule | null {
  const r = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : null;
  if (!r || typeof r.minutes !== 'number' || !Number.isFinite(r.minutes)) return null;
  if (!STORE_SIZES.includes(r.size as StoreSize) || !Array.isArray(r.prices)) return null;
  const prices = PRICE_LEVELS.filter((level) => (r.prices as unknown[]).includes(level));
  if (prices.length === 0) return null;
  return { minutes: Math.min(MAX_SUPERMARKET_MINUTES, Math.max(1, Math.round(r.minutes))), size: r.size as StoreSize, prices };
}

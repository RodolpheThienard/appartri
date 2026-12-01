/**
 * Grocery stores near a listing (DATA-21): size (convenience / supermarket / hypermarket) and
 * price range (hard-discount → high), from the store's brand.
 *
 * Data: Île-de-France stores from OpenStreetMap (© OpenStreetMap contributors, ODbL), shipped
 * with the extension in `src/public/shops/idf.json` (scripts/build-supermarkets.mjs): nothing is
 * sent anywhere. The background script loads it once and answers lookups from content scripts.
 *
 * Walking time: straight-line distance × 1.25 (detours) at 1.25 m/s, i.e. 60 m of straight line
 * per minute — the same walking model as the public transport estimate (transit.ts).
 *
 * Price ranges are our own reading of public price surveys of French chains, by brand: an
 * indication, not a measure. Unknown brands have no price range.
 */
import { distanceKm, type LngLat } from './geo';

export const STORES_PATH = '/shops/idf.json';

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

export interface StoreData {
  date: string;
  names: string[];
  /** [lng, lat, name index, kind, …] */
  shops: number[];
}

/** Validates the shipped store file (null when unusable). */
export function sanitizeStores(input: unknown): StoreData | null {
  const data = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : null;
  if (!data || data.v !== 1 || !Array.isArray(data.names) || !Array.isArray(data.shops)) return null;
  if (data.shops.length % 4 !== 0 || !data.shops.every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  return { date: String(data.date ?? ''), names: data.names.map(String), shops: data.shops as number[] };
}

/** Grid cell size, in degrees (about 1.1 km north–south, 0.7 km east–west around Paris). */
const CELL = 0.01;

interface StoreIndex {
  classes: StoreClass[];
  cells: Map<string, number[]>;
  bbox: [minLng: number, minLat: number, maxLng: number, maxLat: number];
}

const indexes = new WeakMap<StoreData, StoreIndex>();

function indexOf(data: StoreData): StoreIndex {
  let index = indexes.get(data);
  if (index) return index;
  const classes: StoreClass[] = [];
  const cells = new Map<string, number[]>();
  const bbox: StoreIndex['bbox'] = [Infinity, Infinity, -Infinity, -Infinity];
  const shops = data.shops;
  for (let i = 0; i < shops.length; i += 4) {
    const lng = shops[i]!;
    const lat = shops[i + 1]!;
    classes.push(classifyStore(data.names[shops[i + 2]!] ?? '', shops[i + 3]!));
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

/** Nearest store matching the rule, within `maxMeters` of the point. */
export function nearestStore(data: StoreData, point: LngLat, rule: SupermarketRule, maxMeters = searchMeters(rule)): StoreLookup {
  const { classes, cells, bbox } = indexOf(data);
  const [lng, lat] = point;
  // About 2 km of margin around the data: beyond it, no data rather than "no store".
  const margin = 0.03;
  if (lng < bbox[0] - margin || lng > bbox[2] + margin || lat < bbox[1] - margin || lat > bbox[3] + margin) {
    return { status: 'outside' };
  }
  const dLat = maxMeters / 111_320;
  const dLng = dLat / Math.cos((lat * Math.PI) / 180);
  let best = -1;
  let bestMeters = maxMeters;
  for (let x = Math.floor((lng - dLng) / CELL); x <= Math.floor((lng + dLng) / CELL); x++) {
    for (let y = Math.floor((lat - dLat) / CELL); y <= Math.floor((lat + dLat) / CELL); y++) {
      for (const i of cells.get(`${x}|${y}`) ?? []) {
        if (!matchesRule(classes[i]!, rule)) continue;
        const meters = distanceKm(point, [data.shops[i * 4]!, data.shops[i * 4 + 1]!]) * 1000;
        if (meters <= bestMeters) {
          best = i;
          bestMeters = meters;
        }
      }
    }
  }
  if (best < 0) return { status: 'none' };
  const { size, price } = classes[best]!;
  return { status: 'found', name: data.names[data.shops[best * 4 + 2]!] ?? '', size, ...(price ? { price } : {}), meters: Math.round(bestMeters) };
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
        const at: LngLat = [data.shops[i * 4]!, data.shops[i * 4 + 1]!];
        const meters = distanceKm(point, at) * 1000;
        if (meters <= maxMeters) found.push({ name: data.names[data.shops[i * 4 + 2]!] ?? '', lngLat: at, meters: Math.round(meters), ...classes[i]! });
      }
    }
  }
  return found.sort((a, b) => a.meters - b.meters).slice(0, limit);
}

/** Every store with its class, for the settings map. */
export function allStores(data: StoreData): (StoreClass & { name: string; lngLat: LngLat })[] {
  const { classes } = indexOf(data);
  return classes.map((store, i) => ({ ...store, name: data.names[data.shops[i * 4 + 2]!] ?? '', lngLat: [data.shops[i * 4]!, data.shops[i * 4 + 1]!] }));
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

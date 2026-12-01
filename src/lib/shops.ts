/**
 * Food shops near a listing (DATA-20): bakery, greengrocer, butcher, cheese shop, fishmonger,
 * delicatessen. One criterion: every kind picked within N minutes on foot.
 *
 * Data: the Île-de-France shop file shared with the grocery stores (supermarkets.ts), from
 * OpenStreetMap (© OpenStreetMap contributors, ODbL), shipped with the extension; looked up in the
 * background script. Walking time: same straight-line model as the grocery stores.
 */
import type { LngLat } from './geo';
import { POI_CATEGORIES, WALK_METERS_PER_MINUTE, nearestPerKind, poiName, type StoreData } from './supermarkets';

/** Food shop kinds, in the order shown. */
export const FOOD_SHOPS = ['bakery', 'greengrocer', 'butcher', 'cheese', 'seafood', 'deli'] as const;
export type FoodShop = (typeof FOOD_SHOPS)[number];

/** Each kind picked within `minutes` on foot. */
export interface ShopsRule {
  minutes: number;
  kinds: FoodShop[];
}

export const DEFAULT_SHOPS_RULE: ShopsRule = { minutes: 10, kinds: ['bakery'] };
export const MAX_SHOP_MINUTES = 30;

/** Index of a food shop kind in the shop file's kinds. */
export const foodShopKind = (shop: FoodShop): number => POI_CATEGORIES.indexOf(shop);

/** Nearest shop of each kind picked; absent: none within twice the time. */
export type ShopsLookup =
  | { status: 'found'; shops: Partial<Record<FoodShop, { name: string; meters: number }>> }
  /** The listing is outside the area the shop data covers. */
  | { status: 'outside' };

export function nearestShops(data: StoreData, point: LngLat, rule: ShopsRule): ShopsLookup {
  // Twice the time, so a slightly-too-far shop still scores a bit.
  const found = nearestPerKind(data, point, rule.kinds.map(foodShopKind), 2 * rule.minutes * WALK_METERS_PER_MINUTE);
  if (found === 'outside') return { status: 'outside' };
  const shops: Partial<Record<FoodShop, { name: string; meters: number }>> = {};
  for (const shop of rule.kinds) {
    const nearest = found.get(foodShopKind(shop));
    if (nearest) shops[shop] = { name: poiName(data, nearest.index), meters: nearest.meters };
  }
  return { status: 'found', shops };
}

/** What the summary line covers: the nearest grocery store, then each food shop kind. */
export type SummaryKind = 'grocery' | FoodShop;
/** Walking time the summary line looks within. */
export const SUMMARY_MINUTES = 20;

/** Nearest grocery store and food shop of each kind, in meters (information line of the badge). */
export type ShopsSummary = { status: 'found'; meters: Partial<Record<SummaryKind, number>> } | { status: 'outside' };

export function shopsSummary(data: StoreData, point: LngLat): ShopsSummary {
  // Grocery stores are two kinds (convenience, supermarket): the nearer one counts.
  const grocery = [POI_CATEGORIES.indexOf('convenience'), POI_CATEGORIES.indexOf('supermarket')];
  const found = nearestPerKind(data, point, [...grocery, ...FOOD_SHOPS.map(foodShopKind)], SUMMARY_MINUTES * WALK_METERS_PER_MINUTE);
  if (found === 'outside') return { status: 'outside' };
  const meters: Partial<Record<SummaryKind, number>> = {};
  const groceries = grocery.flatMap((kind) => (found.has(kind) ? [found.get(kind)!.meters] : []));
  if (groceries.length) meters.grocery = Math.min(...groceries);
  for (const shop of FOOD_SHOPS) {
    const nearest = found.get(foodShopKind(shop));
    if (nearest) meters[shop] = nearest.meters;
  }
  return { status: 'found', meters };
}

/** Lookup cache key: position (≈1 m) and rule. */
export function shopsKey(point: LngLat, rule: ShopsRule): string {
  return `${point[0].toFixed(5)},${point[1].toFixed(5)}|${rule.minutes}|${rule.kinds.join(',')}`;
}

export function sanitizeShopsRule(input: unknown): ShopsRule | null {
  const r = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : null;
  if (!r || typeof r.minutes !== 'number' || !Number.isFinite(r.minutes) || !Array.isArray(r.kinds)) return null;
  const kinds = FOOD_SHOPS.filter((shop) => (r.kinds as unknown[]).includes(shop));
  if (kinds.length === 0) return null;
  return { minutes: Math.min(MAX_SHOP_MINUTES, Math.max(1, Math.round(r.minutes))), kinds };
}

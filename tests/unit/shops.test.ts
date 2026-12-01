/**
 * Food shops near a listing (DATA-20): the shared shop file (version 2), the nearest shop of each
 * kind, the criterion in the profile, scoring and badge lines.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { badgeLineGroup, describeReason } from '@/lib/badge';
import type { LngLat } from '@/lib/geo';
import type { Listing } from '@/lib/listing';
import { DEFAULT_THRESHOLDS, sanitizeProfile } from '@/lib/profile';
import { needsLocation, scoreListing, type ScoringContext } from '@/lib/scoring';
import { arrangeLines } from '@/lib/badge';
import { defaultAdvanced } from '@/lib/advanced';
import { FOOD_SHOPS, foodShopKind, nearestShops, sanitizeShopsRule, shopsKey, shopsSummary, type ShopsRule } from '@/lib/shops';
import { allStores, nearestStore, PRICE_LEVELS, sanitizeStores, storesAround, type SupermarketRule } from '@/lib/supermarkets';

const FILE = resolve(import.meta.dirname, '../../src/public/shops/idf.json');
const data = sanitizeStores(JSON.parse(readFileSync(FILE, 'utf8')))!;

const CHATELET: LngLat = [2.347, 48.8583];
const LYON: LngLat = [4.8357, 45.764];

describe('shop file', () => {
  it('has every food shop kind, positioned in Île-de-France', () => {
    const kinds = data.shops.filter((_, i) => i % 4 === 3);
    for (const shop of FOOD_SHOPS) expect(kinds.filter((k) => k === foodShopKind(shop)).length, shop).toBeGreaterThan(100);
    for (let i = 0; i < data.shops.length; i += 4) {
      expect(data.shops[i]).toBeGreaterThan(1.4);
      expect(data.shops[i]).toBeLessThan(3.6);
      expect(data.shops[i + 1]).toBeGreaterThan(48.1);
      expect(data.shops[i + 1]).toBeLessThan(49.3);
    }
  });

  it('decodes version 2 positions from the origin and skips unknown kinds', () => {
    const file = { v: 2, categories: ['supermarket', 'bakery', 'laundry'], names: ['Lidl', 'Chez Paul'], origin: [2.3, 48.8], pois: [100, 200, 0, 0, 5, 6, 1, 1, 7, 8, 1, 2] };
    expect(sanitizeStores(file)?.shops).toEqual([2.301, 48.802, 0, 1, 2.30005, 48.80006, 1, foodShopKind('bakery')]);
    expect(sanitizeStores({ ...file, origin: 'x' })).toBeNull();
    expect(sanitizeStores({ ...file, pois: [1, 2, 3] })).toBeNull();
  });

  it('keeps grocery store lookups to grocery stores', () => {
    const all: SupermarketRule = { minutes: 10, size: 'convenience', prices: [...PRICE_LEVELS] };
    const store = nearestStore(data, CHATELET, all);
    expect(store.status).toBe('found');
    expect(storesAround(data, CHATELET, 600).every((s) => s.size !== undefined)).toBe(true);
    expect(allStores(data).length).toBeLessThan(data.shops.length / 4);
  });
});

describe('nearest food shops', () => {
  const rule: ShopsRule = { minutes: 10, kinds: ['bakery', 'butcher', 'cheese'] };

  it('finds the nearest shop of each kind, fast', () => {
    const found = nearestShops(data, CHATELET, rule);
    expect(found.status).toBe('found');
    if (found.status !== 'found') return;
    expect(found.shops.bakery!.meters).toBeLessThan(400);
    expect(Object.keys(found.shops).sort()).toEqual(['bakery', 'butcher', 'cheese']);
    nearestShops(data, [2.35, 48.86], rule); // index built
    const start = performance.now();
    for (let i = 0; i < 100; i++) nearestShops(data, [2.3 + i / 1000, 48.85], rule);
    expect((performance.now() - start) / 100).toBeLessThan(1);
  });

  it('is outside the data in Lyon', () => {
    expect(nearestShops(data, LYON, rule)).toEqual({ status: 'outside' });
  });

  it('sanitizes the rule and keys the cache by it', () => {
    expect(sanitizeShopsRule({ minutes: 99.4, kinds: ['deli', 'bogus', 'bakery'] })).toEqual({ minutes: 30, kinds: ['bakery', 'deli'] });
    expect(sanitizeShopsRule({ minutes: 5, kinds: [] })).toBeNull();
    expect(shopsKey(CHATELET, rule)).not.toBe(shopsKey(CHATELET, { ...rule, minutes: 5 }));
    const profile = sanitizeProfile({ criteria: { shops: { value: { minutes: 8, kinds: ['cheese'] }, weight: 3, dealBreaker: true } } });
    expect(profile.criteria.shops).toEqual({ value: { minutes: 8, kinds: ['cheese'] }, weight: 3, dealBreaker: true });
    expect(sanitizeProfile({ criteria: { shops: { value: { minutes: 8, kinds: [] } } } }).criteria.shops).toBeUndefined();
  });
});

describe('food shop criterion', () => {
  const listing: Listing = { id: 'x', price: 1000, location: { lngLat: CHATELET, approximate: false, source: 'address' } };
  const context = (rule: ShopsRule, dealBreaker = false): ScoringContext => ({
    places: [],
    zones: [],
    thresholds: DEFAULT_THRESHOLDS,
    criteria: { shops: { value: rule, dealBreaker, weight: 2 } },
  });

  it('needs the position and scores the average of the kinds', () => {
    const rule: ShopsRule = { minutes: 10, kinds: ['bakery', 'seafood'] };
    expect(needsLocation(context(rule))).toBe(true);
    // Bakery at 3 min (1), fishmonger at 15 min with a 10 min limit (0.5): 75.
    const result = scoreListing(listing, context(rule), { shops: { status: 'found', shops: { bakery: { name: 'Chez Paul', meters: 180 }, seafood: { name: '', meters: 900 } } } });
    expect(result.score).toBe(75);
    expect(result.reasons).toEqual([
      { type: 'shop', kind: 'bakery', limit: 10, shop: { name: 'Chez Paul', minutes: 3 }, ok: true, dealBreaker: false },
      { type: 'shop', kind: 'seafood', limit: 10, shop: { name: '', minutes: 15 }, ok: false, dealBreaker: false },
    ]);
    expect(result.reasons.map(badgeLineGroup)).toEqual(['shops', 'shops']);
    expect(describeReason(result.reasons[0]!, 'en')).toBe('Chez Paul (bakery): 3 min on foot (max 10)');
    expect(describeReason(result.reasons[1]!, 'fr')).toContain('poissonnerie');
  });

  it('fails a deal-breaker when a kind is missing; no data is uncertain', () => {
    const rule: ShopsRule = { minutes: 10, kinds: ['cheese'] };
    const none = scoreListing(listing, context(rule, true), { shops: { status: 'found', shops: {} } });
    expect(none).toMatchObject({ color: 'red', score: 0 });
    expect(describeReason(none.reasons[0]!, 'en')).toContain('No cheese shop within 10 min');
    const outside = scoreListing(listing, context(rule, true), { shops: { status: 'outside' } });
    expect(outside.reasons).toEqual([{ type: 'shops-unknown', dealBreaker: true }]);
    expect(outside.color).toBe('yellow');
  });
});

describe('shops around (information line)', () => {
  const listing: Listing = { id: 'x', price: 1000, location: { lngLat: CHATELET, approximate: false, source: 'address' } };
  const base: ScoringContext = { places: [], zones: [], thresholds: DEFAULT_THRESHOLDS, criteria: { maxPrice: { value: 2000, dealBreaker: false, weight: 2 } } };

  it('finds the nearest grocery store and food shop of each kind', () => {
    const summary = shopsSummary(data, CHATELET);
    expect(summary.status).toBe('found');
    if (summary.status === 'found') expect(Object.keys(summary.meters)).toEqual(expect.arrayContaining(['grocery', 'bakery', 'butcher']));
    expect(shopsSummary(data, LYON)).toEqual({ status: 'outside' });
  });

  it('is one line, nearest first, without the kinds a criterion checks, in "Show all" by default', () => {
    const shopsSummaryLookup = { status: 'found' as const, meters: { grocery: 120, bakery: 300, cheese: 700 } };
    const result = scoreListing(listing, base, { shopsSummary: shopsSummaryLookup });
    expect(result.score).toBe(100);
    const line = result.reasons.find((r) => r.type === 'shops-around')!;
    expect(describeReason(line, 'en')).toBe('Shops on foot: grocery store 2 min, bakery 5 min, cheese shop 12 min');
    expect(describeReason(line, 'fr')).toBe('Commerces à pied : supermarché 2 min, boulangerie 5 min, fromagerie 12 min');
    const arranged = arrangeLines(result, defaultAdvanced().lines);
    expect(arranged.reasons.some((r) => r.type === 'shops-around')).toBe(false);
    expect(arranged.folded?.map((r) => r.type)).toContain('shops-around');

    const withCriterion = scoreListing(listing, { ...base, criteria: { ...base.criteria, shops: { value: { minutes: 10, kinds: ['bakery'] }, dealBreaker: false, weight: 2 } } }, {
      shopsSummary: shopsSummaryLookup,
      shops: { status: 'found', shops: { bakery: { name: 'B', meters: 300 } } },
    });
    expect(withCriterion.reasons.find((r) => r.type === 'shops-around')).toEqual({ type: 'shops-around', items: [{ kind: 'grocery', minutes: 2 }, { kind: 'cheese', minutes: 12 }] });
  });
});

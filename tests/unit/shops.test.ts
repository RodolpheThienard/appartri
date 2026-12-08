/**
 * Food shops near a listing (DATA-20): the shared shop file (version 2), the nearest shop of each
 * kind, the criterion in the profile, scoring and badge lines.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { badgeLineGroup, describeReason, marketDaysText } from '@/lib/badge';
// @ts-expect-error JavaScript build helper, no types
import { marketDays } from '../../scripts/lib/hours.mjs';
import type { LngLat } from '@/lib/geo';
import type { Listing } from '@/lib/listing';
import { DEFAULT_THRESHOLDS, sanitizeProfile } from '@/lib/profile';
import { needsLocation, scoreListing, type ScoringContext } from '@/lib/scoring';
import { arrangeLines } from '@/lib/badge';
import { defaultAdvanced } from '@/lib/advanced';
import { FOOD_SHOPS, foodShopKind, nearestShops, sanitizeShopsRule, shopsKey, shopsSummary, type ShopsRule } from '@/lib/shops';
import { allStores, nearestStore, PRICE_LEVELS, sanitizeStores, storesAround, type SupermarketRule } from '@/lib/supermarkets';

const FILE = resolve(import.meta.dirname, '../../website/data/v1/idf/shops.json');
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
    // Best of 5 batches: the other test files run alongside.
    const batch = () => {
      const start = performance.now();
      for (let i = 0; i < 100; i++) nearestShops(data, [2.3 + i / 1000, 48.85], rule);
      return (performance.now() - start) / 100;
    };
    expect(Math.min(...Array.from({ length: 5 }, batch))).toBeLessThan(1);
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

describe('markets (DATA-22)', () => {
  it('reads the days from OSM opening hours', () => {
    const bits = (hours: string) => (marketDays(hours) as number).toString(2).padStart(7, '0');
    expect(bits('We,Sa 07:00-13:30')).toBe('0100100');
    expect(bits('Tu,Fr 08:00-13:00; Su 08:00-14:00')).toBe('1010010');
    expect(bits('Fr-Mo 08:00-12:00')).toBe('1110001');
    expect(bits('Mo-Su 08:00-13:00; Tu off')).toBe('1111101');
    expect(bits('Tu,Fr,Su 07:00-14:00, We,Th,Sa 11:00-19:00')).toBe('1111110');
    // Selectors it cannot read: unknown rather than wrong.
    expect(marketDays('We[1] 08:00-12:00')).toBe(0);
    expect(marketDays('Apr-Oct: Sa 08:00-13:00')).toBe(0);
    expect(marketDays(undefined)).toBe(0);
  });

  it('ships markets with their days, Paris ones from the city', () => {
    const markets = [...(data.markets ?? new Map()).entries()];
    expect(data.shops.filter((_, i) => i % 4 === 3 && _ === foodShopKind('market')).length).toBeGreaterThan(400);
    expect(markets.filter(([, m]) => m.days).length).toBeGreaterThan(250);
    // Marché Monge (Paris 5e): Wednesday, Friday, Sunday.
    const monge = markets.find(([i]) => /monge/i.test(data.names[data.shops[i * 4 + 2]!]!));
    expect(monge?.[1].days).toBe(0b1010100);
  });

  it('shows the days of the nearest market in the badge', () => {
    expect(marketDaysText(0b1010100, 'en')).toBe('Wed, Fri, Sun');
    expect(marketDaysText(0b1010100, 'fr')).toBe('mer., ven., dim.');
    expect(marketDaysText(127, 'en')).toBe('every day');
    const listing: Listing = { id: 'x', price: 1000, location: { lngLat: [2.352, 48.843], approximate: false, source: 'address' } };
    const context: ScoringContext = { places: [], zones: [], thresholds: DEFAULT_THRESHOLDS, criteria: { shops: { value: { minutes: 10, kinds: ['market'] }, dealBreaker: false, weight: 2 } } };
    const found = nearestShops(data, listing.location!.lngLat, context.criteria!.shops!.value);
    const result = scoreListing(listing, context, { shops: found, shopsSummary: shopsSummary(data, listing.location!.lngLat) });
    expect(describeReason(result.reasons[0]!, 'en')).toMatch(/\(market, (Mon|Tue|Wed|Thu|Fri|Sat|Sun)[^)]*\): \d+ min on foot/);
    expect(badgeLineGroup(result.reasons[0]!)).toBe('markets');
    // The criterion already shows it: no market line of its own.
    expect(result.reasons.some((r) => r.type === 'market-nearby')).toBe(false);
  });

  it('has a line of its own, in "Show all" by default, apart from the other shops', () => {
    const listing: Listing = { id: 'x', price: 1000, location: { lngLat: [2.352, 48.843], approximate: false, source: 'address' } };
    const context: ScoringContext = { places: [], zones: [], thresholds: DEFAULT_THRESHOLDS, criteria: { maxPrice: { value: 2000, dealBreaker: false, weight: 2 } } };
    const summary = { status: 'found' as const, meters: { bakery: 120 }, market: { name: 'Marché Monge', meters: 360, days: 0b1010100 } };
    const result = scoreListing(listing, context, { shopsSummary: summary });
    const market = result.reasons.find((r) => r.type === 'market-nearby')!;
    expect(describeReason(market, 'en')).toBe('Nearest market: Marché Monge (Wed, Fri, Sun), 6 min on foot');
    expect(describeReason(market, 'fr')).toBe('Marché le plus proche : Marché Monge (mer., ven., dim.), 6 min à pied');
    expect(describeReason(result.reasons.find((r) => r.type === 'shops-around')!, 'en')).toBe('Shops on foot: bakery 2 min');
    expect(badgeLineGroup(market)).toBe('markets');
    const arranged = arrangeLines(result, defaultAdvanced().lines);
    expect(arranged.folded?.map((r) => r.type)).toEqual(expect.arrayContaining(['shops-around', 'market-nearby']));
    // Days unknown: the market only.
    const noDays = scoreListing(listing, context, { shopsSummary: { ...summary, market: { name: '', meters: 360 } } });
    expect(describeReason(noDays.reasons.find((r) => r.type === 'market-nearby')!, 'en')).toBe('Nearest market: market, 6 min on foot');
  });
});

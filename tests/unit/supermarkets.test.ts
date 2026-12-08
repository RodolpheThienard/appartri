/**
 * Grocery stores near a listing (DATA-21): the shipped store list (website/data/v1/idf/shops.json),
 * brand classification, nearest-store lookup, the criterion in the profile, scoring and badge.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { describeReason } from '@/lib/badge';
import { aroundHash, parseAroundHash, parsePlacementHash } from '@/lib/placements';
import type { LngLat } from '@/lib/geo';
import type { Listing } from '@/lib/listing';
import { DEFAULT_THRESHOLDS, sanitizeProfile, type ListingCriteria } from '@/lib/profile';
import { needsLocation, scoreListing } from '@/lib/scoring';
import {
  classifyStore,
  lookupKey,
  matchesRule,
  nearestStore,
  PRICE_LEVELS,
  sanitizeStores,
  sanitizeSupermarketRule,
  storesAround,
  walkMinutes,
  type StoreData,
  type SupermarketRule,
} from '@/lib/supermarkets';

const FILE = resolve(import.meta.dirname, '../../website/data/v1/idf/shops.json');
const stores = sanitizeStores(JSON.parse(readFileSync(FILE, 'utf8')))!;

const CHATELET: LngLat = [2.347, 48.8583];
const LYON: LngLat = [4.8357, 45.764];
const ALL: SupermarketRule = { minutes: 10, size: 'convenience', prices: [...PRICE_LEVELS] };

describe('store list file', () => {
  it('is valid, small and covers Île-de-France', () => {
    expect(stores.shops.filter((_, i) => i % 4 === 3).filter((kind) => kind <= 1).length).toBeGreaterThan(3000);
    // Grocery stores, food shops, markets, parks, health, sport, culture: under 700 KB.
    expect(readFileSync(FILE).length).toBeLessThan(700_000);
    for (const brand of ['Lidl', 'Monoprix', 'Franprix', 'Carrefour Market']) expect(stores.names).toContain(brand);
  });

  it('rejects broken files', () => {
    expect(sanitizeStores(null)).toBeNull();
    expect(sanitizeStores({ v: 2, names: [], shops: [] })).toBeNull();
    expect(sanitizeStores({ v: 1, names: ['a'], shops: [2.3, 48.8, 0] })).toBeNull();
    expect(sanitizeStores({ v: 1, names: ['a'], shops: [2.3, 48.8, 0, 'x'] })).toBeNull();
  });

  it('has no fuel station shops or drives', () => {
    expect(stores.names.some((name) => /^(total|esso)\b|\bdrive\b/i.test(name))).toBe(false);
  });

  it('knows the price range of most stores', () => {
    let known = 0;
    let count = 0;
    for (let i = 0; i < stores.shops.length; i += 4) {
      if (stores.shops[i + 3]! > 1) continue; // food shops
      count++;
      if (classifyStore(stores.names[stores.shops[i + 2]!]!, stores.shops[i + 3]!).price) known++;
    }
    expect(known / count).toBeGreaterThan(0.8);
  });
});

describe('brand classification', () => {
  it('reads size and price range from the brand', () => {
    expect(classifyStore('Lidl', 1)).toEqual({ size: 'supermarket', price: 'discount' });
    expect(classifyStore('E.Leclerc', 1)).toEqual({ size: 'hypermarket', price: 'low' });
    expect(classifyStore('E. Leclerc Express', 1)).toEqual({ size: 'supermarket', price: 'low' });
    expect(classifyStore('Carrefour', 1)).toEqual({ size: 'hypermarket', price: 'mid' });
    expect(classifyStore('Carrefour Market', 0)).toEqual({ size: 'supermarket', price: 'mid' });
    expect(classifyStore('Carrefour City', 1)).toEqual({ size: 'convenience', price: 'high' });
    expect(classifyStore("Monop'", 0)).toEqual({ size: 'convenience', price: 'high' });
    expect(classifyStore('Monoprix', 1)).toEqual({ size: 'supermarket', price: 'high' });
    expect(classifyStore('Intermarché Express', 1)).toEqual({ size: 'convenience', price: 'mid' });
    expect(classifyStore('Bio c’ Bon', 1)).toEqual({ size: 'supermarket', price: 'high' });
  });

  it('falls back on the OSM tag for unknown brands', () => {
    expect(classifyStore('Tang Frères', 1)).toEqual({ size: 'supermarket' });
    expect(classifyStore('Épicerie du coin', 0)).toEqual({ size: 'convenience' });
    // A prefix must be a whole word.
    expect(classifyStore('Lidlville', 1)).toEqual({ size: 'supermarket' });
  });

  it('matches a rule: minimum size, accepted prices, unknown price only when all are accepted', () => {
    const rule: SupermarketRule = { minutes: 10, size: 'supermarket', prices: ['discount', 'low'] };
    expect(matchesRule({ size: 'supermarket', price: 'discount' }, rule)).toBe(true);
    expect(matchesRule({ size: 'hypermarket', price: 'low' }, rule)).toBe(true);
    expect(matchesRule({ size: 'convenience', price: 'low' }, rule)).toBe(false);
    expect(matchesRule({ size: 'supermarket', price: 'high' }, rule)).toBe(false);
    expect(matchesRule({ size: 'supermarket' }, rule)).toBe(false);
    expect(matchesRule({ size: 'supermarket' }, { ...rule, prices: [...PRICE_LEVELS] })).toBe(true);
  });
});

describe('nearest store', () => {
  const tiny: StoreData = {
    date: '',
    names: ['Lidl', 'Franprix', 'Monoprix'],
    // Lidl ~550 m east, Franprix ~110 m north, Monoprix ~1.1 km west of the origin.
    shops: [2.3075, 48.85, 0, 1, 2.3, 48.851, 1, 0, 2.285, 48.85, 2, 1],
  };
  const origin: LngLat = [2.3, 48.85];

  it('finds the closest store that matches', () => {
    expect(nearestStore(tiny, origin, ALL)).toMatchObject({ status: 'found', name: 'Franprix', size: 'convenience', price: 'high' });
    const supermarket = nearestStore(tiny, origin, { ...ALL, size: 'supermarket' });
    expect(supermarket).toMatchObject({ status: 'found', name: 'Lidl', price: 'discount' });
    expect(walkMinutes((supermarket as { meters: number }).meters)).toBeCloseTo(9.2, 0);
  });

  it('searches up to twice the walking time, then says none', () => {
    const premium: SupermarketRule = { minutes: 10, size: 'supermarket', prices: ['high'] };
    expect(nearestStore(tiny, origin, premium)).toMatchObject({ name: 'Monoprix' });
    expect(nearestStore(tiny, origin, { ...premium, minutes: 5 })).toEqual({ status: 'none' });
  });

  it('says "outside" far from the data', () => {
    expect(nearestStore(tiny, LYON, ALL)).toEqual({ status: 'outside' });
    expect(nearestStore(stores, LYON, ALL)).toEqual({ status: 'outside' });
  });

  it('finds stores in central Paris, quickly', () => {
    const start = performance.now();
    for (let i = 0; i < 1000; i++) nearestStore(stores, [CHATELET[0] + i * 1e-5, CHATELET[1]], ALL);
    expect(performance.now() - start).toBeLessThan(500);
    const found = nearestStore(stores, CHATELET, ALL);
    expect(found.status).toBe('found');
    expect((found as { meters: number }).meters).toBeLessThan(500);
  });

  it('lists every store around a point, nearest first', () => {
    expect(storesAround(tiny, origin, 1000).map((s) => s.name)).toEqual(['Franprix', 'Lidl']);
    expect(storesAround(tiny, origin, 2000, 2).map((s) => s.name)).toEqual(['Franprix', 'Lidl']);
    expect(storesAround(tiny, origin, 2000)[2]).toMatchObject({ name: 'Monoprix', size: 'supermarket', price: 'high', lngLat: [2.285, 48.85] });
    expect(storesAround(tiny, LYON, 2000)).toEqual([]);
    expect(storesAround(stores, CHATELET, 600, Infinity).length).toBeGreaterThan(5);
  });

  it('keys lookups by position and rule', () => {
    expect(lookupKey(origin, ALL)).toBe(lookupKey([2.300001, 48.850001], { ...ALL, prices: [...PRICE_LEVELS].reverse() }));
    expect(lookupKey(origin, ALL)).not.toBe(lookupKey(origin, { ...ALL, minutes: 11 }));
  });
});

describe('supermarket criterion in the profile', () => {
  it('is kept, clamped and validated', () => {
    const value = { minutes: 99, size: 'supermarket', prices: ['low', 'nope', 'discount'] };
    const profile = sanitizeProfile({ criteria: { supermarket: { value, dealBreaker: true, weight: 3 } } });
    expect(profile.criteria.supermarket).toEqual({ value: { minutes: 30, size: 'supermarket', prices: ['discount', 'low'] }, dealBreaker: true, weight: 3 });
    expect(sanitizeSupermarketRule({ minutes: 10, size: 'mall', prices: ['low'] })).toBeNull();
    expect(sanitizeSupermarketRule({ minutes: 10, size: 'supermarket', prices: [] })).toBeNull();
    // Profiles without it are unchanged.
    expect(sanitizeProfile({}).criteria).toEqual({});
  });
});

describe('scoring with a grocery store nearby', () => {
  const criteria = (dealBreaker = false): ListingCriteria => ({
    supermarket: { value: { minutes: 10, size: 'supermarket', prices: [...PRICE_LEVELS] }, dealBreaker, weight: 2 },
  });
  const context = (c: ListingCriteria) => ({ places: [], zones: [], thresholds: DEFAULT_THRESHOLDS, criteria: c });
  const listing: Listing = { id: 'x', location: { lngLat: CHATELET, approximate: false, source: 'address' } };
  const lidl = (meters: number) => ({ status: 'found' as const, name: 'Lidl', size: 'supermarket' as const, price: 'discount' as const, meters });

  it('needs the listing position', () => {
    expect(needsLocation(context(criteria()))).toBe(true);
    expect(scoreListing({ id: 'x' }, context(criteria())).reasons).toEqual([{ type: 'location-unknown' }]);
  });

  it('is met within the walking time, then degrades to 0 at twice the time', () => {
    expect(scoreListing(listing, context(criteria()), { store: lidl(400) })).toMatchObject({ color: 'green', score: 100 });
    expect(scoreListing(listing, context(criteria()), { store: lidl(900) })).toMatchObject({ color: 'yellow', score: 50 });
    expect(scoreListing(listing, context(criteria()), { store: { status: 'none' } })).toMatchObject({ color: 'red', score: 0 });
    expect(scoreListing(listing, context(criteria(true)), { store: lidl(660) }).color).toBe('red');
  });

  it('skips the criterion where there is no data, but never shows green for a deal-breaker', () => {
    const withPrice: ListingCriteria = { ...criteria(true), maxPrice: { value: 1000, dealBreaker: false, weight: 2 } };
    const result = scoreListing({ ...listing, price: 900 }, context(withPrice), { store: { status: 'outside' } });
    expect(result).toMatchObject({ color: 'yellow', score: 100 });
    expect(result.reasons).toContainEqual({ type: 'supermarket-unknown', dealBreaker: true });
  });

  it('explains the store in the badge', () => {
    const [reason] = scoreListing(listing, context(criteria()), { store: lidl(400) }).reasons;
    expect(describeReason(reason!, 'en')).toBe('Lidl (supermarket, hard-discount): 7 min on foot (max 10)');
    expect(describeReason(reason!, 'fr')).toBe('Lidl (supermarché, hard-discount) : 7 min à pied (max 10)');
    const [far] = scoreListing(listing, context(criteria(true)), { store: lidl(900) }).reasons;
    expect(describeReason(far!, 'en')).toBe('Nearest matching store Lidl (supermarket, hard-discount): 15 min on foot, over 10 (deal-breaker)');
    const [none] = scoreListing(listing, context(criteria()), { store: { status: 'none' } }).reasons;
    expect(describeReason(none!, 'en')).toBe('No matching grocery store within 10 min on foot');
  });
});

describe('"Shops around" link from a badge', () => {
  it('carries the listing and its position to the settings page', () => {
    const target = { id: 'lbc:1', label: 'Appartement · Paris 5e', url: 'https://www.leboncoin.fr/ad/1', near: CHATELET };
    expect(parseAroundHash(aroundHash(target))).toEqual(target);
    // Not a placement, and useless without a position.
    expect(parsePlacementHash(aroundHash(target))).toBeNull();
    expect(parseAroundHash(aroundHash({ id: 'lbc:1', label: 'x' }))).toBeNull();
    expect(parseAroundHash('#around=%7Bbroken')).toBeNull();
  });
});

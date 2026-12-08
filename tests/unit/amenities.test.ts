/**
 * Parks, health, sport and culture near a listing (DATA-13, DATA-19): in the shop file, parks
 * measured to their edge, the criterion, scoring and badge lines.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultAdvanced } from '@/lib/advanced';
import { AMENITIES, amenityKind, nearestAmenities, sanitizeAmenitiesRule, type AmenitiesRule } from '@/lib/amenities';
import { arrangeLines, badgeLineGroup, describeReason } from '@/lib/badge';
import type { LngLat } from '@/lib/geo';
import type { Listing } from '@/lib/listing';
import { DEFAULT_THRESHOLDS, sanitizeProfile } from '@/lib/profile';
import { needsLocation, scoreListing, type ScoringContext } from '@/lib/scoring';
import { shopsSummary } from '@/lib/shops';
import { nearestPerKind, poiName, sanitizeStores } from '@/lib/supermarkets';

const data = sanitizeStores(JSON.parse(readFileSync(resolve(import.meta.dirname, '../../website/data/v1/idf/shops.json'), 'utf8')))!;
const kinds = data.shops.filter((_, i) => i % 4 === 3);
const LYON: LngLat = [4.8357, 45.764];

describe('places in the shop file', () => {
  it('has every kind, parks with their size', () => {
    for (const amenity of AMENITIES) expect(kinds.filter((k) => k === amenityKind(amenity)).length, amenity).toBeGreaterThan(30);
    expect(data.radii!.size).toBeGreaterThan(2000);
    // Bois de Vincennes: a large park, well over 500 m.
    const vincennes = [...data.radii!.entries()].find(([i]) => /^Bois de Vincennes$/.test(poiName(data, i)));
    expect(vincennes?.[1]).toBeGreaterThan(500);
  });

  it('measures parks to their edge', () => {
    // Avenue Daumesnil, on the edge of the Bois de Vincennes: next to the park, far from its center.
    const found = nearestPerKind(data, [2.4185, 48.8385], [amenityKind('park')], 1200);
    expect(found).not.toBe('outside');
    if (found === 'outside') return;
    expect(found.get(amenityKind('park'))!.meters).toBeLessThan(250);
  });

  it('keeps no names for pharmacies, doctors and sports facilities', () => {
    for (let i = 0; i < kinds.length; i++) {
      if ([amenityKind('pharmacy'), amenityKind('doctor'), amenityKind('sport')].includes(kinds[i]!)) expect(poiName(data, i)).toBe('');
    }
  });
});

describe('places criterion', () => {
  const listing: Listing = { id: 'x', price: 1000, location: { lngLat: [2.352, 48.843], approximate: false, source: 'address' } };
  const context = (rule: AmenitiesRule): ScoringContext => ({ places: [], zones: [], thresholds: DEFAULT_THRESHOLDS, criteria: { amenities: { value: rule, dealBreaker: false, weight: 2 } } });

  it('scores each kind picked, one line each, in the "amenities" group', () => {
    const rule: AmenitiesRule = { minutes: 10, kinds: ['park', 'pharmacy', 'pool'] };
    expect(needsLocation(context(rule))).toBe(true);
    const lookup = nearestAmenities(data, listing.location!.lngLat, rule);
    expect(lookup.status).toBe('found');
    const result = scoreListing(listing, context(rule), { amenities: lookup });
    const lines = result.reasons.filter((r) => r.type === 'amenity');
    expect(lines.map((r) => r.type === 'amenity' && r.kind)).toEqual(['park', 'pharmacy', 'pool']);
    expect(lines.map(badgeLineGroup)).toEqual(['amenities', 'amenities', 'amenities']);
    expect(describeReason(lines[1]!, 'en')).toMatch(/^pharmacy \(pharmacy\): \d+ min on foot \(max 10\)$/);
    expect(nearestAmenities(data, LYON, rule)).toEqual({ status: 'outside' });
    expect(describeReason({ type: 'amenity', kind: 'theatre', limit: 5, ok: false, dealBreaker: false }, 'fr')).toContain('théâtre : rien à moins de 5 min à pied');
  });

  it('sanitizes the rule in the profile', () => {
    expect(sanitizeAmenitiesRule({ minutes: 45, kinds: ['library', 'nope', 'park'] })).toEqual({ minutes: 30, kinds: ['park', 'library'] });
    expect(sanitizeAmenitiesRule({ minutes: 5, kinds: [] })).toBeNull();
    expect(sanitizeProfile({ criteria: { amenities: { value: { minutes: 8, kinds: ['pool'] }, weight: 3 } } }).criteria.amenities).toEqual({
      value: { minutes: 8, kinds: ['pool'] },
      dealBreaker: false,
      weight: 3,
    });
  });

  it('shows the places around as information, in "Show all" by default, without the kinds the criterion checks', () => {
    const summary = shopsSummary(data, listing.location!.lngLat);
    expect(summary.status === 'found' && Object.keys(summary.amenities ?? {})).toEqual(expect.arrayContaining(['park', 'pharmacy', 'doctor', 'library']));
    const base: ScoringContext = { places: [], zones: [], thresholds: DEFAULT_THRESHOLDS, criteria: { maxPrice: { value: 2000, dealBreaker: false, weight: 2 } } };
    const info = scoreListing(listing, base, { shopsSummary: summary }).reasons.find((r) => r.type === 'amenities-around')!;
    expect(describeReason(info, 'en')).toMatch(/^Around on foot: .*park \d+ min/);
    expect(badgeLineGroup(info)).toBe('nearbyAmenities');
    expect(arrangeLines(scoreListing(listing, base, { shopsSummary: summary }), defaultAdvanced().lines).folded?.some((r) => r.type === 'amenities-around')).toBe(true);
    const withPark = scoreListing(listing, { ...base, criteria: { ...base.criteria, amenities: { value: { minutes: 10, kinds: ['park'] }, dealBreaker: false, weight: 2 } } }, { shopsSummary: summary });
    expect(describeReason(withPark.reasons.find((r) => r.type === 'amenities-around')!, 'en')).not.toMatch(/park/);
  });
});

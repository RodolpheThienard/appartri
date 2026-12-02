import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { describeReason } from '@/lib/badge';
import { dpeUrl, parseDpe, sanitizeBuilding, summarizeDpe, type BuildingDpe } from '@/lib/energy';
import type { LngLat } from '@/lib/geo';
import { scoreListing } from '@/lib/scoring';
import { DEFAULT_THRESHOLDS } from '@/lib/profile';

// ADEME "DPE Logements existants" around 66 rue de Rivoli (Licence Ouverte 2.0).
const answer = JSON.parse(readFileSync('tests/fixtures/api/ademe-dpe-rivoli.json', 'utf8'));
const RIVOLI: LngLat = [2.352225, 48.857443];

describe('recorded energy ratings (DATA-02)', () => {
  it('asks ADEME for the records within the building radius', () => {
    const url = new URL(dpeUrl(RIVOLI));
    expect(url.host).toBe('data.ademe.fr');
    expect(url.searchParams.get('geo_distance')).toBe('2.352225,48.857443,40');
    expect(url.searchParams.get('select')).toContain('etiquette_dpe');
  });

  it('keeps the nearest building: its address, construction period and records, latest first', () => {
    const building = parseDpe(answer, RIVOLI)!;
    expect(building.address).toBe('66 Rue de Rivoli 75004 Paris');
    expect(building.meters).toBeLessThan(5);
    expect(building.period).toBe('avant 1948');
    expect(building.records).toHaveLength(6);
    expect(building.records.every(([cls]) => cls === 'D')).toBe(true);
    expect(building.records[0]![2]).toBeGreaterThanOrEqual(building.records.at(-1)![2]);
  });

  it('says "no data" for an empty answer, and rejects an unexpected one', () => {
    expect(parseDpe({ total: 0, results: [] }, RIVOLI)).toBeNull();
    expect(() => parseDpe({ error: 'x' }, RIVOLI)).toThrow();
  });

  const building: BuildingDpe = {
    address: '1 rue X 75005 Paris',
    meters: 3,
    period: '1948-1974',
    records: [
      ['E', 42.3, 2024],
      ['D', 60, 2023],
      ['D', 31, 2022],
      ['C', 75, 2022],
    ],
  };

  it('sums up the building and finds the flat with the listing surface (± 1 m²)', () => {
    expect(summarizeDpe(building, { surface: 42, energyClass: 'D' })).toEqual({
      address: '1 rue X 75005 Paris',
      count: 4,
      usual: 'D',
      best: 'C',
      worst: 'E',
      period: '1948-1974',
      match: { cls: 'E', surface: 42.3, year: 2024 },
      listed: 'D',
    });
    expect(summarizeDpe(building, { surface: 42, energyClass: 'E' })?.listed).toBeUndefined();
    expect(summarizeDpe(building, { surface: 50 })?.match).toBeUndefined();
  });

  it('checks what the cache holds', () => {
    expect(sanitizeBuilding({ address: 'a', meters: 1, records: [['D', 40, 2022], ['Z', 1, 1], 'x'] })).toEqual({ address: 'a', meters: 1, records: [['D', 40, 2022]] });
    expect(sanitizeBuilding(null)).toBeNull();
  });

  it('adds an information line for exact positions only, in the badge language', () => {
    const profile = { places: [], zones: [], thresholds: DEFAULT_THRESHOLDS, criteria: { maxPrice: { value: 2000, dealBreaker: false, weight: 2 as const } } };
    const listing = { id: 'x', price: 1500, surface: 42, energyClass: 'D', location: { lngLat: RIVOLI, approximate: false, source: 'address' as const } };
    const result = scoreListing(listing, profile, { energy: { status: 'found', building } });
    const line = result.reasons.find((reason) => reason.type === 'energy-records')!;
    expect(describeReason(line, 'en')).toBe(
      'Energy ratings (DPE) at 1 rue X 75005 Paris: 4 recorded, mostly D (C to E). Built in 1948–1974. 42.3 m² flat: E (2024), the listing says D.',
    );
    expect(describeReason(line, 'fr')).toContain('l’annonce indique D');
    const approximate = scoreListing({ ...listing, location: { ...listing.location, approximate: true, source: 'area' as const } }, profile, { energy: { status: 'found', building } });
    expect(approximate.reasons.some((reason) => reason.type === 'energy-records')).toBe(false);
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { describeReason } from '@/lib/badge';
import { dpeMatchUrl, dpeSearchRadius, dpeUrl, parseDpe, parseDpeMatch, sanitizeBuilding, sanitizeDpeAddresses, summarizeDpe, type BuildingDpe } from '@/lib/energy';
import { selogerEnergyValue } from '@/lib/sites/seloger';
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

describe('address from a matching energy rating (GEO-03)', () => {
  const match = JSON.parse(readFileSync('tests/fixtures/api/ademe-dpe-match-225.json', 'utf8'));

  it('asks for the listing surface and consumption figure, in its postcode, near the estimate', () => {
    const url = new URL(dpeMatchUrl({ surface: 87.6, energyValue: 225, postalCode: '75004', near: [2.357, 48.855], radius: 1000 }));
    expect(url.searchParams.get('qs')).toBe('surface_habitable_logement:[87.45 TO 87.75] AND conso_5_usages_par_m2_ep:[224.4 TO 225.6] AND code_postal_ban:"75004"');
    expect(url.searchParams.get('geo_distance')).toBe('2.35700,48.85500,1000');
    // A surface rounded by the portal: a wider tolerance; the class when there is no figure.
    const byClass = new URL(dpeMatchUrl({ surface: 42, energyClass: 'D', near: [2.357, 48.855], radius: 400 }));
    expect(byClass.searchParams.get('qs')).toBe('surface_habitable_logement:[41.4 TO 42.6] AND etiquette_dpe:"D"');
  });

  it('lists the distinct addresses that match (several: no answer)', () => {
    const addresses = parseDpeMatch(match);
    expect(addresses.map((a) => a.address)).toEqual([
      '66 Rue de Rivoli 75004 Paris',
      '12 Rue de Pontoise 75005 Paris',
      '91 Boulevard Beaumarchais 75003 Paris',
      '15 Rue Chapon 75003 Paris',
    ]);
    expect(addresses[0]!.lngLat[0]).toBeCloseTo(2.3522, 3);
    expect(sanitizeDpeAddresses([...addresses, { address: 1 }])).toEqual(addresses);
    expect(() => parseDpeMatch({})).toThrow();
  });

  it('searches nearer a street than a district', () => {
    expect(dpeSearchRadius('street')).toBeLessThan(dpeSearchRadius('district'));
  });

  it('says in the badge where the address comes from, approximate unless matched on the figure', () => {
    expect(describeReason({ type: 'location-dpe', address: '66 Rue de Rivoli 75004 Paris', exact: true }, 'en')).toBe(
      "Address found from the listing's energy rating: 66 Rue de Rivoli 75004 Paris.",
    );
    const context = { places: [], zones: [], thresholds: DEFAULT_THRESHOLDS, criteria: { maxPrice: { value: 2000, dealBreaker: false, weight: 2 as const } } };
    const located = (approximate: boolean) =>
      scoreListing({ id: 'x', price: 1000, location: { lngLat: RIVOLI, approximate, source: 'dpe', label: '66 Rue de Rivoli 75004 Paris' } }, { ...context, zones: [], places: [{ id: 'w', name: 'W', lngLat: RIVOLI, maxDistanceKm: 5, dealBreaker: false, weight: 2 }] });
    expect(located(false).color).toBe('green');
    expect(located(true).color).toBe('yellow');
    expect(located(true).reasons[0]).toEqual({ type: 'location-dpe', address: '66 Rue de Rivoli 75004 Paris', exact: false });
  });

  it('reads the consumption figure SeLoger gives, not for a DPE made before July 2021', () => {
    const scale = (type: string) => ({ certificates: [{ scales: [{ type, values: [{ value: '394 kWh/m².an', label: 'Consommation' }] }] }] });
    expect(selogerEnergyValue(scale('FR_ENERGY'))).toBe(394);
    expect(selogerEnergyValue(scale('FR_ENERGY_BEFORE_2021'))).toBeUndefined();
    expect(selogerEnergyValue(undefined)).toBeUndefined();
  });
});

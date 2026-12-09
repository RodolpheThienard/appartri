import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  parseAddressResults,
  parseIdfmStops,
  parseStationResults,
  sanitizeLocalStops,
  sanitizeQuery,
  searchAddresses,
  searchLocalStops,
  searchStops,
} from '@/lib/search';

// Real API responses (public open data), saved in tests/fixtures/api/.
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(resolve(import.meta.dirname, '../fixtures/api', name), 'utf8'));

describe('parsers', () => {
  it('reads Géoplateforme addresses', () => {
    const [first] = parseAddressResults(fixture('geopf-address-rue-monge.json'));
    expect(first).toMatchObject({ name: '20 Rue Monge', detail: '75005 Paris', kind: 'address' });
    expect(first?.lngLat[0]).toBeCloseTo(2.35, 2);
    expect(first?.lngLat[1]).toBeCloseTo(48.848, 2);
  });

  it('keeps only transit stations among Géoplateforme points of interest', () => {
    const results = parseStationResults(fixture('geopf-poi-gare-de-lyon.json'));
    expect(results[0]).toMatchObject({ name: 'Gare de Lyon', kind: 'rail', detail: 'Paris 12e Arrondissement' });
    expect(results.every((r) => ['metro', 'rail', 'tram', 'station'].includes(r.kind))).toBe(true);
    // "gare fret uniquement" (freight only) is not a passenger stop.
    expect(results.some((r) => r.name === 'Gare de Lyon-Guillotière')).toBe(false);
  });

  it('merges IDFM platforms into one stop per name, type and town', () => {
    const results = parseIdfmStops(fixture('idfm-stops-censier.json'));
    const censier = results.filter((r) => r.name === 'Censier - Daubenton' && r.detail === 'Paris 5e');
    expect(censier.map((r) => r.kind).sort()).toEqual(['bus', 'metro']);
    for (const stop of censier) {
      expect(stop.lngLat[0]).toBeCloseTo(2.352, 2);
      expect(stop.lngLat[1]).toBeCloseTo(48.84, 2);
    }
  });

  it('ignores malformed responses', () => {
    for (const bad of [null, {}, { features: 'x' }, { results: [{ arrname: 'x' }] }]) {
      expect(parseAddressResults(bad)).toEqual([]);
      expect(parseStationResults(bad)).toEqual([]);
      expect(parseIdfmStops(bad)).toEqual([]);
    }
  });

  it('sanitizes queries for the IDFM search expression', () => {
    expect(sanitizeQuery('  Gare "du" \\ Nord  ')).toBe('Gare du Nord');
  });
});

describe('search requests', () => {
  afterEach(() => vi.unstubAllGlobals());

  const stubFetch = (responses: Record<string, unknown>) => {
    const fetchMock = vi.fn(async (url: URL) => {
      const key = Object.keys(responses).find((k) => url.href.includes(k));
      return new Response(JSON.stringify(key ? responses[key] : {}), { status: key ? 200 : 500 });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  it('does not call the APIs for short queries', async () => {
    const fetchMock = stubFetch({});
    expect(await searchAddresses('ab')).toEqual([]);
    expect(await searchStops('  x ')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('ranks addresses near the map center', async () => {
    const fetchMock = stubFetch({ 'geocodage/search': fixture('geopf-address-rue-monge.json') });
    await searchAddresses('20 rue monge', [2.35, 48.85]);
    const url = fetchMock.mock.calls[0]![0] as URL;
    expect(url.searchParams.get('index')).toBe('address');
    expect(url.searchParams.get('lon')).toBe('2.35');
    expect(url.searchParams.get('lat')).toBe('48.85');
  });

  it('combines IDFM stops and IGN stations, metro first, without duplicates', async () => {
    stubFetch({
      'iledefrance-mobilites': fixture('idfm-stops-censier.json'),
      'index=poi': fixture('geopf-poi-gare-de-lyon.json'),
    });
    const results = await searchStops('censier');
    expect(results[0]?.kind).toBe('metro');
    expect(results.length).toBeLessThanOrEqual(8);
  });

  it('still answers when one of the two stop sources fails', async () => {
    stubFetch({ 'iledefrance-mobilites': fixture('idfm-stops-censier.json') }); // IGN → HTTP 500
    expect((await searchStops('censier')).length).toBeGreaterThan(0);
  });
});

describe('stop search outside Île-de-France', () => {
  it('asks IGN only, never IDFM', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (input: string | URL) => {
      asked.push(String(input));
      return new Response(JSON.stringify({ type: 'FeatureCollection', features: [] }));
    });
    await searchStops('Gare Saint-Jean', undefined, false);
    expect(asked.some((url) => url.includes('iledefrance-mobilites'))).toBe(false);
    expect(asked.length).toBe(1);
    vi.unstubAllGlobals();
  });

  const bordeaux = sanitizeLocalStops(JSON.parse(readFileSync(resolve(import.meta.dirname, '../../website/data/v1/bordeaux/stops.json'), 'utf8')))!;

  it("searches the city pack's stops in the extension: names first, accents and case ignored", () => {
    expect(bordeaux.length).toBeGreaterThan(1000);
    const quinconces = searchLocalStops(bordeaux, 'quinconces');
    expect(quinconces[0]).toMatchObject({ name: 'Quinconces', kind: 'tram' });
    expect(quinconces.map((r) => r.kind)).toContain('boat');
    expect(searchLocalStops(bordeaux, 'gare st jean')[0]).toMatchObject({ name: 'Gare St Jean (Hall 3)', kind: 'bus' });
    expect(searchLocalStops(bordeaux, 'GARE saint-jéan')[0]).toMatchObject({ name: 'Gare Saint-Jean', kind: 'tram' });
    // Every word typed starts a word of the name.
    expect(searchLocalStops(bordeaux, 'jaures quinc')[0]!.name).toBe('Quinconces (Jean Jaurès)');
    expect(searchLocalStops(bordeaux, 'qu')).toEqual([]);
    expect(sanitizeLocalStops({ v: 2, stops: [] })).toBeNull();
  });

  it('puts the local stops before the IGN stations, without duplicates, and sends nothing to IDFM', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (input: string | URL) => {
      asked.push(String(input));
      return new Response(JSON.stringify({ type: 'FeatureCollection', features: [] }));
    });
    const results = await searchStops('Victoire', undefined, false, async () => bordeaux);
    expect(results[0]).toMatchObject({ name: 'Victoire', kind: 'tram' });
    expect(asked.every((url) => !url.includes('iledefrance-mobilites'))).toBe(true);
    vi.unstubAllGlobals();
  });
});

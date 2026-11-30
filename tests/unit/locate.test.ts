import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  MAX_REMEMBERED_LISTINGS,
  districtKey,
  geocodeDistrict,
  isFresh,
  pickDistrictPoint,
  pickTownPoint,
  rememberLocation,
  resolveListingLocation,
  type RememberedLocation,
} from '@/lib/locate';

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(resolve(import.meta.dirname, '../fixtures/api', name), 'utf8'));

describe('district geocoding', () => {
  it('prefers the IGN "quartier" with the right postcode', () => {
    const point = pickDistrictPoint(fixture('geopf-district-gros-caillou.json'), '75007');
    expect(point?.[0]).toBeCloseTo(2.3018, 3);
    expect(point?.[1]).toBeCloseTo(48.8574, 3);
  });

  it('falls back to the best street of the right postcode', () => {
    const point = pickDistrictPoint(fixture('geopf-district-louis-blanc-aqueduc.json'), '75010');
    expect(point?.[0]).toBeCloseTo(2.3646, 3); // Rue Louis Blanc
  });

  it('ignores results from another postcode', () => {
    expect(pickDistrictPoint(fixture('geopf-district-gros-caillou.json'), '13001')).toBeUndefined();
  });

  it('reads the town / arrondissement center', () => {
    const point = pickTownPoint(fixture('geopf-municipality-75014.json'), '75014');
    expect(point?.[1]).toBeCloseTo(48.83, 1);
  });

  it('queries the district first, then the town', async () => {
    const fetchMock = vi.fn(async (url: URL) =>
      new Response(JSON.stringify(url.searchParams.get('type') === 'municipality' ? fixture('geopf-municipality-75014.json') : { features: [] })),
    );
    const result = await geocodeDistrict(
      { district: 'Mouton-Duvernet', city: 'Paris 14ème arrondissement', postalCode: '75014' },
      fetchMock as unknown as typeof fetch,
    );
    expect(result?.level).toBe('town');
    const [first, second] = fetchMock.mock.calls.map(([url]) => url as URL);
    expect(first?.searchParams.get('q')).toBe('Mouton Duvernet 75014');
    expect(first?.searchParams.get('index')).toBe('poi,address');
    expect(second?.searchParams.get('postcode')).toBe('75014');
  });

  it('builds stable cache keys', () => {
    expect(districtKey({ district: 'Gros-Caillou ', postalCode: '75007' })).toBe(districtKey({ district: 'gros caillou', postalCode: '75007' }));
    expect(districtKey({ city: 'Vincennes', postalCode: '94300' })).toBe('94300|vincennes');
  });
});

describe('remembered locations', () => {
  it('keeps exact positions from listing pages, never district guesses', () => {
    const cache = rememberLocation({}, 'A', { lngLat: [2.35, 48.84], approximate: false, source: 'address' }, 1);
    expect(cache.A).toEqual({ lngLat: [2.35, 48.84], source: 'address', at: 1 });
    expect(rememberLocation(cache, 'B', { lngLat: [2, 48], approximate: true, source: 'district' })).toBe(cache);
  });

  it('forgets the oldest entries beyond the limit', () => {
    let cache: Record<string, RememberedLocation> = {};
    for (let i = 0; i <= MAX_REMEMBERED_LISTINGS; i++) {
      cache = rememberLocation(cache, `L${i}`, { lngLat: [2, 48], approximate: false, source: 'address' }, i);
    }
    expect(Object.keys(cache)).toHaveLength(MAX_REMEMBERED_LISTINGS);
    expect(cache.L0).toBeUndefined();
  });

  it('resolves a search result: remembered position first, then district', () => {
    const remembered = { A: { lngLat: [2.35, 48.84] as [number, number], source: 'address' as const, at: 1 } };
    const district = { lngLat: [2.3, 48.85] as [number, number], level: 'district' as const };
    expect(resolveListingLocation({ id: 'A' }, remembered, district)).toEqual({ lngLat: [2.35, 48.84], approximate: false, source: 'address' });
    expect(resolveListingLocation({ id: 'B' }, remembered, district)).toEqual({ lngLat: [2.3, 48.85], approximate: true, source: 'district' });
    expect(resolveListingLocation({ id: 'B' }, remembered, null)).toBeUndefined();
  });

  it('expires geocoding results after 90 days', () => {
    const day = 24 * 3600 * 1000;
    expect(isFresh(0, 89 * day)).toBe(true);
    expect(isFresh(0, 91 * day)).toBe(false);
  });
});

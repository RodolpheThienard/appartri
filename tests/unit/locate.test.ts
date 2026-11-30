import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  MAX_REMEMBERED_LISTINGS,
  createDistrictLocator,
  departmentOf,
  districtKey,
  geocodeDistrict,
  isFresh,
  pickDistrictPoint,
  pickTownPoint,
  rememberLocation,
  resolveListingLocation,
  retryDelayMs,
  type DistrictPoint,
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

  it('tries district + postcode, district + town, then the town', async () => {
    const fetchMock = vi.fn(async (url: URL) =>
      new Response(JSON.stringify(url.searchParams.get('type') === 'municipality' ? fixture('geopf-municipality-75014.json') : { features: [] })),
    );
    const result = await geocodeDistrict(
      { district: 'Mouton-Duvernet', city: 'Paris 14ème arrondissement', postalCode: '75014' },
      fetchMock as unknown as typeof fetch,
    );
    expect(result?.level).toBe('town');
    const urls = fetchMock.mock.calls.map(([url]) => url as URL);
    expect(urls.map((u) => u.searchParams.get('q'))).toEqual([
      'Mouton Duvernet 75014',
      'Mouton Duvernet Paris 14ème arrondissement',
      'Paris 14ème arrondissement',
    ]);
    expect(urls[0]?.searchParams.get('index')).toBe('poi,address');
    expect(urls[2]?.searchParams.get('postcode')).toBe('75014');
  });

  it('finds a district listed with a wrong postcode through its town (same département)', async () => {
    // Real case: "Saint Vincent de Paul-Lariboisière" (10e) listed by the portal under 75015.
    const fetchMock = vi.fn(async (url: URL) => {
      const q = url.searchParams.get('q') ?? '';
      const body = q.endsWith('75015')
        ? fixture('geopf-district-lariboisiere-wrong-postcode.json')
        : fixture('geopf-district-lariboisiere-by-town.json');
      return new Response(JSON.stringify(body));
    });
    const result = await geocodeDistrict(
      { district: 'Saint Vincent de Paul-Lariboisière', city: 'Paris 10ème arrondissement', postalCode: '75015' },
      fetchMock as unknown as typeof fetch,
    );
    expect(result?.level).toBe('district');
    // The IGN "quartier" Saint-Vincent de Paul (10e).
    expect(result?.lngLat[0]).toBeCloseTo(2.3593, 3);
    expect(result?.lngLat[1]).toBeCloseTo(48.8816, 3);
  });

  it('falls back to the postcode town when there is no town name', async () => {
    const fetchMock = vi.fn(async (_url: URL) => new Response(JSON.stringify(fixture('geopf-municipality-75014.json'))));
    const result = await geocodeDistrict({ postalCode: '75014' }, fetchMock as unknown as typeof fetch);
    expect(result?.level).toBe('town');
    expect(fetchMock.mock.calls[0]![0].searchParams.get('q')).toBe('75014');
  });

  it('extracts the département of a postcode', () => {
    expect(departmentOf('75010')).toBe('75');
    expect(departmentOf('97411')).toBe('974');
    expect(departmentOf('2A004')).toBeUndefined();
    expect(departmentOf(undefined)).toBeUndefined();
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

describe('district locator (background)', () => {
  const point: DistrictPoint = { lngLat: [2.3, 48.85], level: 'district' };

  const setup = (geocode: (q: unknown) => Promise<DistrictPoint | null>, maxConcurrent = 2) => {
    const cache = new Map<string, DistrictPoint | null>();
    const locate = createDistrictLocator({
      getCached: async (key) => (cache.has(key) ? cache.get(key) : undefined),
      setCached: async (key, value) => void cache.set(key, value),
      geocode: geocode as never,
      maxConcurrent,
    });
    return { locate, cache };
  };

  it('answers from the cache, including "not found"', async () => {
    const geocode = vi.fn(async () => point);
    const { locate, cache } = setup(geocode);
    cache.set(districtKey({ district: 'A', postalCode: '75001' }), null);
    expect(await locate({ district: 'A', postalCode: '75001' })).toEqual({ status: 'not-found' });
    expect(await locate({ district: 'B', postalCode: '75001' })).toEqual({ status: 'found', point });
    expect(await locate({ district: 'B', postalCode: '75001' })).toEqual({ status: 'found', point });
    expect(geocode).toHaveBeenCalledTimes(1);
  });

  it('sends one request per district even when asked twice at once', async () => {
    const geocode = vi.fn(async () => point);
    const { locate } = setup(geocode);
    await Promise.all([locate({ district: 'C' }), locate({ district: 'C' })]);
    expect(geocode).toHaveBeenCalledTimes(1);
  });

  it('limits simultaneous requests', async () => {
    let active = 0;
    let peak = 0;
    const geocode = vi.fn(async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active--;
      return point;
    });
    const { locate } = setup(geocode, 2);
    await Promise.all(Array.from({ length: 8 }, (_, i) => locate({ district: `D${i}` })));
    expect(geocode).toHaveBeenCalledTimes(8);
    expect(peak).toBe(2);
  });

  it('reports network errors without caching them', async () => {
    const geocode = vi.fn().mockRejectedValueOnce(new Error('HTTP 429')).mockResolvedValueOnce(point);
    const { locate, cache } = setup(geocode);
    expect(await locate({ district: 'E' })).toEqual({ status: 'error' });
    expect(cache.size).toBe(0);
    expect(await locate({ district: 'E' })).toEqual({ status: 'found', point });
  });

  it('retries a few times, then gives up', () => {
    expect([1, 2, 3, 4].map(retryDelayMs)).toEqual([5_000, 20_000, 60_000, null]);
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { CITIES, CITY_IDS, cityById } from '@/lib/cities';
import { defaultProfile, sanitizeProfile, switchCity, type Place, type Profile } from '@/lib/profile';
import { parseSettingsFile, serializeSettings } from '@/lib/settings-file';
import { loadProfile, saveCity, savePlaces } from '@/lib/storage';

const WORK: Place = { id: 'w', name: 'Work', lngLat: [2.35, 48.85], maxDistanceKm: 3, dealBreaker: false, weight: 2 };

/** A Paris profile as saved by v1.1 (no city fields). */
const V1_1_PROFILE = {
  schemaVersion: 1,
  language: 'fr',
  mapView: { center: [2.3, 48.8], zoom: 13 },
  places: [WORK],
  zones: [{ id: 'z', name: 'Center', kind: 'include', shape: { type: 'circle', center: [2.35, 48.85], radiusKm: 1 } }],
  thresholds: { green: 75, red: 35 },
  criteria: { maxPrice: { value: 1400, dealBreaker: true, weight: 2 } },
};

describe('city registry', () => {
  it('lists every city once, Paris and Bordeaux available, the other V2 cities coming', () => {
    expect(CITIES.map((c) => c.id)).toEqual([...CITY_IDS]);
    expect(CITIES.filter((c) => c.available).map((c) => c.id)).toEqual(['paris', 'bordeaux']);
    for (const city of CITIES) expect(city.view.zoom).toBeGreaterThan(0);
  });
});

describe('city in the profile', () => {
  it('asks for a city on first run', () => {
    expect(defaultProfile().city).toBeNull();
  });

  it('keeps every setting of a profile saved before cities, as Paris', () => {
    const profile = sanitizeProfile(V1_1_PROFILE);
    expect(profile.city).toBe('paris');
    expect(profile.cities).toEqual({});
    expect(profile.places).toEqual([WORK]);
    expect(profile.zones).toHaveLength(1);
    expect(profile.criteria).toEqual(V1_1_PROFILE.criteria);
    expect(profile.thresholds).toEqual(V1_1_PROFILE.thresholds);
    expect(profile.mapView).toEqual(V1_1_PROFILE.mapView);
    expect(profile.language).toBe('fr');
  });

  it('keeps "not chosen yet", and an unknown city as not chosen', () => {
    expect(sanitizeProfile({ ...V1_1_PROFILE, city: null }).city).toBeNull();
    expect(sanitizeProfile({ ...V1_1_PROFILE, city: 'atlantis' }).city).toBeNull();
  });

  it('keeps known cities only in the other cities, never the current one', () => {
    const settings = { mapView: { center: [4.8, 45.7], zoom: 12 }, places: [WORK], zones: [], criteria: {} };
    const profile = sanitizeProfile({ ...V1_1_PROFILE, city: 'paris', cities: { lyon: settings, paris: settings, atlantis: settings, nice: 'oops' } });
    expect(Object.keys(profile.cities)).toEqual(['lyon']);
    expect(profile.cities.lyon?.places).toEqual([WORK]);
  });
});

describe('switching city', () => {
  const paris = sanitizeProfile(V1_1_PROFILE);

  it('starts a new city empty, on its map, and puts the current one aside', () => {
    const lyon = switchCity(paris, 'lyon');
    expect(lyon.city).toBe('lyon');
    expect(lyon.places).toEqual([]);
    expect(lyon.zones).toEqual([]);
    expect(lyon.criteria).toEqual({});
    expect(lyon.mapView).toEqual(cityById('lyon').view);
    expect(lyon.cities.paris).toEqual({ mapView: paris.mapView, places: paris.places, zones: paris.zones, criteria: paris.criteria });
    // Shared settings follow.
    expect(lyon.thresholds).toEqual(paris.thresholds);
    expect(lyon.language).toBe('fr');
  });

  it('gives every setting back when switching back', () => {
    const back = switchCity(switchCity(paris, 'lyon'), 'paris');
    expect(back.city).toBe('paris');
    expect(back.places).toEqual(paris.places);
    expect(back.zones).toEqual(paris.zones);
    expect(back.criteria).toEqual(paris.criteria);
    expect(back.mapView).toEqual(paris.mapView);
    expect(Object.keys(back.cities)).toEqual(['lyon']);
  });

  it('keeps the first-run map position when the first city is picked', () => {
    const first = switchCity(defaultProfile(), 'paris');
    expect(first.city).toBe('paris');
    expect(first.cities).toEqual({});
  });

  it('does nothing when the city is the current one', () => {
    expect(switchCity(paris, 'paris')).toBe(paris);
  });

  it('survives a settings backup', () => {
    const lyon: Profile = { ...switchCity(paris, 'lyon'), places: [{ ...WORK, id: 'l', lngLat: [4.83, 45.76] }] };
    const parsed = parseSettingsFile(serializeSettings(lyon, '1.2.0'));
    expect(parsed.ok && parsed.profile).toEqual(lyon);
  });
});

describe('saved city', () => {
  beforeEach(() => fakeBrowser.reset());

  it('switches in storage without losing the other city', async () => {
    await saveCity('paris');
    await savePlaces([WORK]);
    await saveCity('lyon');
    expect((await loadProfile()).places).toEqual([]);
    await saveCity('paris');
    const profile = await loadProfile();
    expect(profile.city).toBe('paris');
    expect(profile.places).toEqual([WORK]);
  });
});

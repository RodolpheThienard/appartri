import { describe, expect, it } from 'vitest';
import { defaultProfile, switchCity, type Profile } from '@/lib/profile';
import { MAX_SETTINGS_FILE_BYTES, parseSettingsFile, serializeSettings, settingsFileName } from '@/lib/settings-file';

const profile: Profile = {
  ...defaultProfile(),
  language: 'fr',
  places: [{ id: 'w', name: 'Work', lngLat: [2.35, 48.85], maxDistanceKm: 3, dealBreaker: true, weight: 3, address: '20 Rue Monge, 75005 Paris' }],
  zones: [
    { id: 'c', name: 'Censier', kind: 'include', shape: { type: 'circle', center: [2.352, 48.84], radiusKm: 0.8 } },
    { id: 'p', name: 'Area', kind: 'exclude', shape: { type: 'polygon', ring: [[2.36, 48.85], [2.37, 48.85], [2.365, 48.86]] } },
  ],
  thresholds: { green: 80, red: 30 },
};

describe('settings file', () => {
  it('round-trips the whole profile', () => {
    const text = serializeSettings(profile, '0.6.0', new Date('2026-12-01T10:00:00Z'));
    expect(JSON.parse(text)).toMatchObject({ app: 'appartri', type: 'settings', version: '0.6.0', exportedAt: '2026-12-01T10:00:00.000Z' });
    expect(parseSettingsFile(text)).toEqual({ ok: true, profile, version: '0.6.0', placements: {}, extras: {} });
  });

  it('carries every city: the current one and those put aside', () => {
    // Paris set up, then Bordeaux picked: Paris's places, areas, criteria and map wait in `cities`.
    const paris: Profile = { ...profile, city: 'paris', criteria: { maxPrice: { value: 400_000, dealBreaker: false, weight: 2 } } };
    const bordeaux: Profile = {
      ...switchCity(paris, 'bordeaux'),
      places: [{ id: 'b', name: 'Bureau', lngLat: [-0.5755, 44.8427], maxDistanceKm: 5, dealBreaker: false, weight: 2, travel: { mode: 'bike', minutes: 20 } }],
    };
    const result = parseSettingsFile(serializeSettings(bordeaux, '1.4.1'));
    expect(result).toMatchObject({ ok: true, profile: bordeaux });
    const restored = result.ok ? result.profile : null;
    expect(restored?.city).toBe('bordeaux');
    expect(restored?.cities.paris).toEqual({ mapView: paris.mapView, places: paris.places, zones: paris.zones, criteria: paris.criteria });
    // Switching back after the import gives Paris as it was.
    expect(switchCity(restored!, 'paris')).toMatchObject({ city: 'paris', places: paris.places, zones: paris.zones, criteria: paris.criteria });
  });

  it('names the file after the export date', () => {
    expect(settingsFileName(new Date('2026-12-01T10:00:00Z'))).toBe('appartri-settings-2026-12-01.json');
  });

  it('still imports files exported under the former name (Apapartri)', () => {
    const legacy = JSON.stringify({ ...JSON.parse(serializeSettings(profile, '0.11.0')), app: 'apapartri' });
    expect(parseSettingsFile(legacy)).toEqual({ ok: true, profile, version: '0.11.0', placements: {}, extras: {} });
  });

  it('carries the listings placed by hand, and leaves them alone for older files', () => {
    const placements = { 'lbc:1': { lngLat: [2.35, 48.85] as [number, number], label: 'Studio · Paris 5e', url: 'https://www.leboncoin.fr/ad/locations/1', at: 1 } };
    const text = serializeSettings(profile, '0.12.0', new Date('2026-12-01T10:00:00Z'), placements);
    expect(parseSettingsFile(text)).toMatchObject({ ok: true, placements });
    // Files from before v0.12 have no placements: the import must not touch the current ones.
    const { placements: _p, ...older } = JSON.parse(text);
    expect('placements' in parseSettingsFile(JSON.stringify(older))).toBe(false);
  });

  it('carries the other preferences, not what the extension computes nor the PRIM key', () => {
    const extras = { showStores: false, showMarkets: true, showAmenities: false, showNoise: true, showVibe: false, showDensity: true, showTransit: true, showBuses: true, collapsedSections: ['zones', 'feedback'] };
    const text = serializeSettings(profile, '0.22.0', new Date('2026-12-01T10:00:00Z'), {}, extras);
    expect(text).not.toMatch(/prim|isochrones|geocodeCache|listingLocations/i);
    expect(parseSettingsFile(text)).toMatchObject({ ok: true, extras });
    // Hand-edited parts are dropped, the rest kept; computed data in a file is ignored.
    const edited = JSON.parse(text);
    edited.extras.showNoise = 'yes';
    edited.extras.collapsedSections = ['zones', '<script>', 4];
    edited.extras.geocodeCache = { x: { point: null, at: 1 } };
    const parsed = parseSettingsFile(JSON.stringify(edited));
    if (!parsed.ok) throw new Error('rejected');
    expect(parsed.extras).toEqual({ showStores: false, showMarkets: true, showAmenities: false, showVibe: false, showDensity: true, showTransit: true, showBuses: true, collapsedSections: ['zones'] });
  });

  it('keeps the listing criteria and travel times', () => {
    const withCriteria: Profile = {
      ...profile,
      places: [{ ...profile.places[0]!, travel: { mode: 'walk', minutes: 20 } }],
      criteria: { maxPrice: { value: 1800, dealBreaker: true, weight: 3 }, energyClass: { value: 'D', dealBreaker: false, weight: 1 } },
    };
    expect(parseSettingsFile(serializeSettings(withCriteria, '0.12.0'))).toMatchObject({ ok: true, profile: withCriteria });
  });

  it('rejects files that are not Appartri settings', () => {
    expect(parseSettingsFile('not json')).toEqual({ ok: false, error: 'invalid-json' });
    expect(parseSettingsFile('{"places": []}')).toEqual({ ok: false, error: 'not-appartri' });
    expect(parseSettingsFile('{"app":"other","type":"settings","profile":{}}')).toEqual({ ok: false, error: 'not-appartri' });
    expect(parseSettingsFile(' '.repeat(MAX_SETTINGS_FILE_BYTES + 1))).toEqual({ ok: false, error: 'too-large' });
  });

  it('repairs what it can and drops invalid entries', () => {
    const text = JSON.stringify({
      app: 'appartri',
      type: 'settings',
      version: '0.3.0',
      profile: {
        language: 'klingon',
        places: [profile.places[0], { id: 'bad', lngLat: [999, 0] }],
        // v0.3 format: drawn area with a bare ring.
        zones: [{ id: 'old', name: 'Old', kind: 'include', ring: [[2.3, 48.8], [2.4, 48.8], [2.35, 48.9]] }],
        thresholds: { green: 10, red: 90 },
      },
    });
    const result = parseSettingsFile(text);
    if (!result.ok) throw new Error('expected ok');
    expect(result.profile.language).toBe('auto');
    expect(result.profile.places.map((p) => p.id)).toEqual(['w']);
    expect(result.profile.zones[0]?.shape.type).toBe('polygon');
    expect(result.profile.thresholds).toEqual({ green: 10, red: 10 });
  });
});

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAP_VIEW,
  MAX_ZOOM,
  MAX_ZONE_RADIUS_KM,
  defaultProfile,
  sanitizeMapView,
  sanitizeProfile,
  zoneOutline,
} from '@/lib/profile';
import { distanceKm } from '@/lib/geo';

describe('sanitizeMapView', () => {
  it('keeps a valid view unchanged', () => {
    expect(sanitizeMapView({ center: [5.37, 43.29], zoom: 13 })).toEqual({ center: [5.37, 43.29], zoom: 13 });
  });

  it.each([null, undefined, 'paris', {}, { center: [1], zoom: 3 }, { center: ['a', 2], zoom: 3 }, { center: [1, 2] }, { center: [NaN, 2], zoom: 3 }])(
    'falls back to the default view for %j',
    (input) => {
      expect(sanitizeMapView(input)).toEqual(DEFAULT_MAP_VIEW);
    },
  );

  it('clamps coordinates and zoom', () => {
    expect(sanitizeMapView({ center: [200, -90], zoom: 42 })).toEqual({ center: [180, -85], zoom: MAX_ZOOM });
  });
});

describe('zones', () => {
  it('migrates v0.3 drawn areas (bare ring) to polygon shapes', () => {
    const ring = [[2.3, 48.8], [2.4, 48.8], [2.35, 48.9]];
    const [zone] = sanitizeProfile({ zones: [{ id: 'z', name: 'Old', kind: 'include', ring }] }).zones;
    expect(zone).toEqual({ id: 'z', name: 'Old', kind: 'include', shape: { type: 'polygon', ring } });
  });

  it('keeps circle areas and clamps their radius', () => {
    const zones = sanitizeProfile({
      zones: [
        { id: 'a', name: 'Monge', kind: 'include', shape: { type: 'circle', center: [2.35, 48.84], radiusKm: 0.8 } },
        { id: 'b', name: 'Huge', kind: 'exclude', shape: { type: 'circle', center: [2.35, 48.84], radiusKm: 9999 } },
        { id: 'c', name: 'Broken', kind: 'include', shape: { type: 'circle', center: [999, 0], radiusKm: 1 } },
      ],
    }).zones;
    expect(zones.map((z) => z.id)).toEqual(['a', 'b']);
    expect(zones[1]?.shape).toMatchObject({ type: 'circle', radiusKm: MAX_ZONE_RADIUS_KM });
  });

  it('outlines a circle as a closed-ish ring around its center', () => {
    const ring = zoneOutline({ id: 'a', name: 'a', kind: 'include', shape: { type: 'circle', center: [2.35, 48.84], radiusKm: 1 } });
    expect(ring).toHaveLength(64);
    for (const point of ring) expect(distanceKm(point, [2.35, 48.84])).toBeCloseTo(1, 1);
  });
});

describe('sanitizeProfile', () => {
  it('returns the default profile for an unusable value', () => {
    expect(sanitizeProfile(undefined)).toEqual(defaultProfile());
  });

  it('defaults the language to "auto"', () => {
    expect(defaultProfile().language).toBe('auto');
    expect(sanitizeProfile({ mapView: DEFAULT_MAP_VIEW }).language).toBe('auto');
  });

  it('keeps a supported language and drops an unknown one', () => {
    expect(sanitizeProfile({ language: 'fr' }).language).toBe('fr');
    expect(sanitizeProfile({ language: 'klingon' }).language).toBe('auto');
  });

  it('does not share the default view between two profiles', () => {
    const a = defaultProfile();
    a.mapView.center[0] = 0;
    expect(defaultProfile().mapView.center).toEqual(DEFAULT_MAP_VIEW.center);
  });
});

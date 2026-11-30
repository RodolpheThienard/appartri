import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAP_VIEW,
  MAX_ZOOM,
  defaultProfile,
  sanitizeMapView,
  sanitizeProfile,
} from '@/lib/profile';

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

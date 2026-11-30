import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAP_VIEW,
  MAX_ZOOM,
  defaultProfile,
  sanitizeMapView,
  sanitizeProfile,
} from '@/lib/profile';

describe('sanitizeMapView', () => {
  it('garde une vue valide telle quelle', () => {
    expect(sanitizeMapView({ center: [5.37, 43.29], zoom: 13 })).toEqual({ center: [5.37, 43.29], zoom: 13 });
  });

  it.each([null, undefined, 'paris', {}, { center: [1], zoom: 3 }, { center: ['a', 2], zoom: 3 }, { center: [1, 2] }, { center: [NaN, 2], zoom: 3 }])(
    'retombe sur la vue par défaut pour %j',
    (input) => {
      expect(sanitizeMapView(input)).toEqual(DEFAULT_MAP_VIEW);
    },
  );

  it('borne les coordonnées et le zoom', () => {
    expect(sanitizeMapView({ center: [200, -90], zoom: 42 })).toEqual({ center: [180, -85], zoom: MAX_ZOOM });
  });
});

describe('sanitizeProfile', () => {
  it('retourne le profil par défaut pour une valeur inutilisable', () => {
    expect(sanitizeProfile(undefined)).toEqual(defaultProfile());
  });

  it('ne partage pas la vue par défaut entre deux profils', () => {
    const a = defaultProfile();
    a.mapView.center[0] = 0;
    expect(defaultProfile().mapView.center).toEqual(DEFAULT_MAP_VIEW.center);
  });
});

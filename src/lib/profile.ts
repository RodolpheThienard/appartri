/** Profil de recherche de l'utilisateur, stocké localement dans le navigateur. */

export interface MapView {
  /** [longitude, latitude] */
  center: [number, number];
  zoom: number;
}

export interface Profile {
  schemaVersion: 1;
  mapView: MapView;
}

/** Paris par défaut. */
export const DEFAULT_MAP_VIEW: MapView = { center: [2.3522, 48.8566], zoom: 11 };

export const MIN_ZOOM = 0;
export const MAX_ZOOM = 19;

export function defaultProfile(): Profile {
  return { schemaVersion: 1, mapView: { ...DEFAULT_MAP_VIEW, center: [...DEFAULT_MAP_VIEW.center] } };
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Valide une vue de carte venant du stockage (potentiellement corrompue ou d'un ancien format).
 * Retourne la vue par défaut si elle est inutilisable, sinon la vue bornée aux limites valides.
 */
export function sanitizeMapView(input: unknown): MapView {
  if (typeof input !== 'object' || input === null) return defaultProfile().mapView;
  const { center, zoom } = input as Partial<Record<keyof MapView, unknown>>;
  if (!Array.isArray(center) || center.length !== 2) return defaultProfile().mapView;
  const [lng, lat] = center;
  if (!isFiniteNumber(lng) || !isFiniteNumber(lat) || !isFiniteNumber(zoom)) {
    return defaultProfile().mapView;
  }
  return {
    center: [clamp(lng, -180, 180), clamp(lat, -85, 85)],
    zoom: clamp(zoom, MIN_ZOOM, MAX_ZOOM),
  };
}

export function sanitizeProfile(input: unknown): Profile {
  if (typeof input !== 'object' || input === null) return defaultProfile();
  return { schemaVersion: 1, mapView: sanitizeMapView((input as { mapView?: unknown }).mapView) };
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

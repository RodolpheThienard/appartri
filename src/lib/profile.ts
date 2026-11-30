/** User search profile, stored locally in the browser. */
import { isLanguagePreference, type LanguagePreference } from './i18n';

export interface MapView {
  /** [longitude, latitude] */
  center: [number, number];
  zoom: number;
}

export interface Profile {
  schemaVersion: 1;
  language: LanguagePreference;
  mapView: MapView;
}

/** Paris by default. */
export const DEFAULT_MAP_VIEW: MapView = { center: [2.3522, 48.8566], zoom: 11 };

export const MIN_ZOOM = 0;
export const MAX_ZOOM = 19;

export function defaultProfile(): Profile {
  return {
    schemaVersion: 1,
    language: 'auto',
    mapView: { ...DEFAULT_MAP_VIEW, center: [...DEFAULT_MAP_VIEW.center] },
  };
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Validates a map view read from storage (possibly corrupted or from an older format).
 * Returns the default view when unusable, otherwise the view clamped to valid bounds.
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
  const { language, mapView } = input as { language?: unknown; mapView?: unknown };
  return {
    schemaVersion: 1,
    language: isLanguagePreference(language) ? language : 'auto',
    mapView: sanitizeMapView(mapView),
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

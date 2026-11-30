/** User search profile, stored locally in the browser. */
import { isValidLngLat, type LngLat } from './geo';
import { isLanguagePreference, type LanguagePreference } from './i18n';

export interface MapView {
  center: LngLat;
  zoom: number;
}

/** A location that matters to the user (work, school…). */
export interface Place {
  id: string;
  name: string;
  lngLat: LngLat;
  /** Straight-line distance the user accepts, in km. */
  maxDistanceKm: number;
  /** A listing beyond the max distance is red, whatever its score. */
  dealBreaker: boolean;
  /** Importance in the score: 1 (low) to 3 (high). */
  weight: 1 | 2 | 3;
}

/** An area drawn on the map: listings must be inside an "include" area and outside every "exclude" one. */
export interface Zone {
  id: string;
  name: string;
  kind: 'include' | 'exclude';
  /** Polygon ring, at least 3 points, first point not repeated. */
  ring: LngLat[];
}

/** Badge thresholds on the 0–100 score. */
export interface Thresholds {
  /** Score at or above this is green. */
  green: number;
  /** Score below this is red. */
  red: number;
}

export interface Profile {
  schemaVersion: 1;
  language: LanguagePreference;
  mapView: MapView;
  places: Place[];
  zones: Zone[];
  thresholds: Thresholds;
}

/** Paris by default. */
export const DEFAULT_MAP_VIEW: MapView = { center: [2.3522, 48.8566], zoom: 11 };
export const DEFAULT_THRESHOLDS: Thresholds = { green: 70, red: 40 };
export const DEFAULT_MAX_DISTANCE_KM = 5;

export const MIN_ZOOM = 0;
export const MAX_ZOOM = 19;
export const MAX_DISTANCE_LIMIT_KM = 200;

export function defaultProfile(): Profile {
  return {
    schemaVersion: 1,
    language: 'auto',
    mapView: { ...DEFAULT_MAP_VIEW, center: [...DEFAULT_MAP_VIEW.center] },
    places: [],
    zones: [],
    thresholds: { ...DEFAULT_THRESHOLDS },
  };
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function sanitizeName(v: unknown, fallback: string): string {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : fallback;
}

/**
 * Validates a map view read from storage (possibly corrupted or from an older format).
 * Returns the default view when unusable, otherwise the view clamped to valid bounds.
 */
export function sanitizeMapView(input: unknown): MapView {
  const view = asRecord(input);
  if (!view) return defaultProfile().mapView;
  const { center, zoom } = view;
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

export function sanitizePlace(input: unknown, index = 0): Place | null {
  const p = asRecord(input);
  if (!p || typeof p.id !== 'string' || !isValidLngLat(p.lngLat)) return null;
  const weight = p.weight === 1 || p.weight === 2 || p.weight === 3 ? p.weight : 2;
  return {
    id: p.id,
    name: sanitizeName(p.name, `#${index + 1}`),
    lngLat: [p.lngLat[0], p.lngLat[1]],
    maxDistanceKm: isFiniteNumber(p.maxDistanceKm)
      ? clamp(p.maxDistanceKm, 0.1, MAX_DISTANCE_LIMIT_KM)
      : DEFAULT_MAX_DISTANCE_KM,
    dealBreaker: p.dealBreaker === true,
    weight,
  };
}

export function sanitizeZone(input: unknown, index = 0): Zone | null {
  const z = asRecord(input);
  if (!z || typeof z.id !== 'string' || (z.kind !== 'include' && z.kind !== 'exclude')) return null;
  if (!Array.isArray(z.ring) || z.ring.length < 3 || !z.ring.every(isValidLngLat)) return null;
  return {
    id: z.id,
    name: sanitizeName(z.name, `#${index + 1}`),
    kind: z.kind,
    ring: z.ring.map(([lng, lat]: LngLat): LngLat => [lng, lat]),
  };
}

export function sanitizeThresholds(input: unknown): Thresholds {
  const t = asRecord(input);
  if (!t || !isFiniteNumber(t.green) || !isFiniteNumber(t.red)) return { ...DEFAULT_THRESHOLDS };
  const green = clamp(Math.round(t.green), 1, 100);
  const red = clamp(Math.round(t.red), 0, green);
  return { green, red };
}

function sanitizeList<T>(input: unknown, sanitize: (item: unknown, index: number) => T | null): T[] {
  if (!Array.isArray(input)) return [];
  return input.map(sanitize).filter((item): item is T => item !== null);
}

export function sanitizeProfile(input: unknown): Profile {
  const p = asRecord(input);
  if (!p) return defaultProfile();
  return {
    schemaVersion: 1,
    language: isLanguagePreference(p.language) ? p.language : 'auto',
    mapView: sanitizeMapView(p.mapView),
    places: sanitizeList(p.places, sanitizePlace),
    zones: sanitizeList(p.zones, sanitizeZone),
    thresholds: sanitizeThresholds(p.thresholds),
  };
}

export function newId(): string {
  return crypto.randomUUID();
}

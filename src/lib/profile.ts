/** User search profile, stored locally in the browser. */
import { circleRing, isValidLngLat, type LngLat } from './geo';
import { isLanguagePreference, type LanguagePreference } from './i18n-core';
import { sanitizeAdvanced, type AdvancedSettings } from './advanced';
import { CITY_IDS, cityById, isCityId, type CityId } from './cities';
import { sanitizeMaxNoise } from './noise';
import { sanitizeVibe, type Vibe } from './vibe';
import { sanitizeAmenitiesRule, type AmenitiesRule } from './amenities';
import { sanitizeStationsRule, type StationsRule } from './stations';
import { sanitizeShopsRule, type ShopsRule } from './shops';
import { sanitizeSupermarketRule, type SupermarketRule } from './supermarkets';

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
  /** Address picked from the search, if the place was not dropped on the map. */
  address?: string;
  /**
   * Max travel time instead of a straight-line distance: the listing must be inside the
   * isochrone (area reachable in that time). Without it, `maxDistanceKm` applies.
   */
  travel?: Travel;
}

/**
 * Travel modes: walking, cycling and driving (IGN service, everywhere in France; cycling as a
 * distance on the pedestrian network at the speed of the advanced settings), public transport
 * (estimate from the city's network, or the PRIM calculator in Île-de-France with a key).
 */
export type TravelMode = 'walk' | 'bike' | 'car' | 'transit';
export const TRAVEL_MODES: readonly TravelMode[] = ['walk', 'bike', 'car', 'transit'];

export interface Travel {
  mode: TravelMode;
  minutes: number;
}

export const DEFAULT_TRAVEL_MINUTES = 15;
export const MAX_TRAVEL_MINUTES = 90;

/** Energy performance classes (DPE), best first. */
export const ENERGY_CLASSES = ['A', 'B', 'C', 'D', 'E', 'F', 'G'] as const;
export type EnergyClass = (typeof ENERGY_CLASSES)[number];

/** One listing criterion: a limit, a weight in the score, and whether failing it is a deal-breaker. */
export interface Criterion<T = number> {
  value: T;
  dealBreaker: boolean;
  /** Importance in the score: 1 (low) to 3 (high). */
  weight: 1 | 2 | 3;
}

/** Criteria on the listing itself; an absent criterion is not used. */
export interface ListingCriteria {
  /** Rent or sale price, in euros. */
  maxPrice?: Criterion;
  maxPricePerM2?: Criterion;
  minSurface?: Criterion;
  minRooms?: Criterion;
  /** Worst energy class accepted. */
  energyClass?: Criterion<EnergyClass>;
  /** A grocery store nearby (needs the listing's position, unlike the others). */
  supermarket?: Criterion<SupermarketRule>;
  /** Food shops nearby: each kind picked within a walking time (needs the position). */
  shops?: Criterion<ShopsRule>;
  /** Parks, health, sport, culture nearby: each kind picked within a walking time (needs the position). */
  amenities?: Criterion<AmenitiesRule>;
  /** A metro, RER or tram station of the lines picked within a walking time (needs the position). */
  stations?: Criterion<StationsRule>;
  /** Loudest road / rail noise band accepted (Lden lower bound, dB), around the listing. */
  noise?: Criterion<number>;
  /** Neighborhood vibe wanted (bars and places to eat around the listing). */
  vibe?: Criterion<Vibe>;
  /** Price per m² at most this many % above the flats sold nearby (DVF; listings for sale, listing page). */
  marketGap?: Criterion<number>;
  /** Risks refused at the address (Géorisques; listing page): `high` only, or `medium` and `high`. */
  risks?: Criterion<RiskLimit>;
  /** Yearly energy bill estimated by the building's energy ratings, at most this many € (ADEME; listing page). */
  energyBill?: Criterion<number>;
}

/** Lowest risk level that fails the risks criterion. */
export type RiskLimit = 'high' | 'medium';
export const RISK_LIMITS: readonly RiskLimit[] = ['high', 'medium'];

/** Criteria checked with an online source, on the listing page only (SCORE-08). */
export type OnlineCriterionKey = 'marketGap' | 'risks' | 'energyBill';
export const ONLINE_CRITERION_KEYS: readonly OnlineCriterionKey[] = ['marketGap', 'risks', 'energyBill'];
export const ONLINE_CRITERION_DEFAULTS = { marketGap: 10, risks: 'high' as RiskLimit, energyBill: 1500 };
export const ONLINE_CRITERION_LIMITS = { marketGap: [0, 100], energyBill: [50, 20_000] } as const;

/** Criteria read from the listing itself. */
export type CriterionKey = Exclude<keyof ListingCriteria, 'supermarket' | 'shops' | 'amenities' | 'stations' | 'noise' | 'vibe' | OnlineCriterionKey>;
export const CRITERION_KEYS: readonly CriterionKey[] = ['maxPrice', 'maxPricePerM2', 'minSurface', 'minRooms', 'energyClass'];

/** Value offered when the user turns a criterion on. */
export const CRITERION_DEFAULTS: { [K in CriterionKey]-?: NonNullable<ListingCriteria[K]>['value'] } = {
  maxPrice: 1500,
  maxPricePerM2: 35,
  minSurface: 40,
  minRooms: 2,
  energyClass: 'D',
};

/** Allowed ranges of the numeric criteria. */
export const CRITERION_LIMITS: Record<Exclude<CriterionKey, 'energyClass'>, [number, number]> = {
  maxPrice: [1, 100_000_000],
  maxPricePerM2: [1, 100_000],
  minSurface: [1, 10_000],
  minRooms: [1, 50],
};

/** Shape of an area: drawn on the map, or a radius around an address / a transit stop. */
export type ZoneShape =
  /** Polygon ring, at least 3 points, first point not repeated. */
  | { type: 'polygon'; ring: LngLat[] }
  | { type: 'circle'; center: LngLat; radiusKm: number }
  /** Where every place is within its time or distance: the intersection of their reachable areas. */
  | { type: 'places' };

/** An area: listings must be inside an "include" area and outside every "exclude" one. */
export interface Zone {
  id: string;
  name: string;
  kind: 'include' | 'exclude';
  shape: ZoneShape;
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
  /**
   * City searched in (since v1.2). Its settings are the fields below (`mapView`, `places`,
   * `zones`, `criteria`), read as before by every part of the extension. null: not chosen yet
   * (first run), the settings page asks for it.
   */
  city: CityId | null;
  mapView: MapView;
  places: Place[];
  zones: Zone[];
  thresholds: Thresholds;
  criteria: ListingCriteria;
  /** Tuning of the scoring and the badges (advanced settings page). */
  advanced: AdvancedSettings;
  /** Settings of the other cities the user searched in, kept for when they switch back. */
  cities: Partial<Record<CityId, CitySettings>>;
}

/** What each city keeps on its own; thresholds, language and advanced settings are shared. */
export interface CitySettings {
  mapView: MapView;
  places: Place[];
  zones: Zone[];
  criteria: ListingCriteria;
}

/** Paris by default. */
export const DEFAULT_MAP_VIEW: MapView = { center: [2.3522, 48.8566], zoom: 11 };
export const DEFAULT_THRESHOLDS: Thresholds = { green: 70, red: 40 };
export const DEFAULT_MAX_DISTANCE_KM = 5;
export const DEFAULT_ZONE_RADIUS_KM = 1;
export const MAX_ZONE_RADIUS_KM = 50;

export const MIN_ZOOM = 0;
export const MAX_ZOOM = 19;
export const MAX_DISTANCE_LIMIT_KM = 200;

export function defaultProfile(): Profile {
  return {
    schemaVersion: 1,
    language: 'auto',
    city: null,
    mapView: { ...DEFAULT_MAP_VIEW, center: [...DEFAULT_MAP_VIEW.center] },
    places: [],
    zones: [],
    thresholds: { ...DEFAULT_THRESHOLDS },
    criteria: {},
    advanced: sanitizeAdvanced(undefined),
    cities: {},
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
  const weight = sanitizeWeight(p.weight);
  return {
    id: p.id,
    name: sanitizeName(p.name, `#${index + 1}`),
    lngLat: [p.lngLat[0], p.lngLat[1]],
    maxDistanceKm: isFiniteNumber(p.maxDistanceKm)
      ? clamp(p.maxDistanceKm, 0.1, MAX_DISTANCE_LIMIT_KM)
      : DEFAULT_MAX_DISTANCE_KM,
    dealBreaker: p.dealBreaker === true,
    weight,
    ...(typeof p.address === 'string' && p.address.trim() ? { address: p.address.trim().slice(0, 200) } : {}),
    ...(sanitizeTravel(p.travel) ?? {}),
  };
}

function sanitizeTravel(input: unknown): { travel: Travel } | null {
  const t = asRecord(input);
  if (!t || !TRAVEL_MODES.includes(t.mode as TravelMode) || !isFiniteNumber(t.minutes)) return null;
  return { travel: { mode: t.mode as TravelMode, minutes: clamp(Math.round(t.minutes), 1, MAX_TRAVEL_MINUTES) } };
}

function sanitizeWeight(v: unknown): 1 | 2 | 3 {
  return v === 1 || v === 2 || v === 3 ? v : 2;
}

export function sanitizeCriteria(input: unknown): ListingCriteria {
  const c = asRecord(input);
  const criteria: ListingCriteria = {};
  if (!c) return criteria;
  for (const key of CRITERION_KEYS) {
    const item = asRecord(c[key]);
    if (!item) continue;
    const common = { dealBreaker: item.dealBreaker === true, weight: sanitizeWeight(item.weight) };
    if (key === 'energyClass') {
      if (ENERGY_CLASSES.includes(item.value as EnergyClass)) criteria.energyClass = { value: item.value as EnergyClass, ...common };
    } else if (isFiniteNumber(item.value)) {
      const [min, max] = CRITERION_LIMITS[key];
      criteria[key] = { value: clamp(item.value, min, max), ...common };
    }
  }
  // Added in v0.14.
  const supermarket = asRecord(c.supermarket);
  const rule = sanitizeSupermarketRule(supermarket?.value);
  if (supermarket && rule) criteria.supermarket = { value: rule, dealBreaker: supermarket.dealBreaker === true, weight: sanitizeWeight(supermarket.weight) };
  // Added in v0.25.
  const amenities = asRecord(c.amenities);
  const amenitiesRule = sanitizeAmenitiesRule(amenities?.value);
  if (amenities && amenitiesRule) criteria.amenities = { value: amenitiesRule, dealBreaker: amenities.dealBreaker === true, weight: sanitizeWeight(amenities.weight) };
  // Added in v1.1.
  const stations = asRecord(c.stations);
  const stationsRule = sanitizeStationsRule(stations?.value);
  if (stations && stationsRule) criteria.stations = { value: stationsRule, dealBreaker: stations.dealBreaker === true, weight: sanitizeWeight(stations.weight) };
  // Added in v0.21.
  const shops = asRecord(c.shops);
  const shopsRule = sanitizeShopsRule(shops?.value);
  if (shops && shopsRule) criteria.shops = { value: shopsRule, dealBreaker: shops.dealBreaker === true, weight: sanitizeWeight(shops.weight) };
  // Added in v0.17.
  const noise = asRecord(c.noise);
  const maxNoise = sanitizeMaxNoise(noise?.value);
  if (noise && maxNoise !== null) criteria.noise = { value: maxNoise, dealBreaker: noise.dealBreaker === true, weight: sanitizeWeight(noise.weight) };
  // Added in v0.18.
  const vibe = asRecord(c.vibe);
  const wanted = sanitizeVibe(vibe?.value);
  if (vibe && wanted) criteria.vibe = { value: wanted, dealBreaker: vibe.dealBreaker === true, weight: sanitizeWeight(vibe.weight) };
  // Added in v1.6.
  for (const key of ['marketGap', 'energyBill'] as const) {
    const item = asRecord(c[key]);
    if (!item || !isFiniteNumber(item.value)) continue;
    const [min, max] = ONLINE_CRITERION_LIMITS[key];
    criteria[key] = { value: Math.round(clamp(item.value, min, max)), dealBreaker: item.dealBreaker === true, weight: sanitizeWeight(item.weight) };
  }
  const risks = asRecord(c.risks);
  if (risks && RISK_LIMITS.includes(risks.value as RiskLimit)) criteria.risks = { value: risks.value as RiskLimit, dealBreaker: risks.dealBreaker === true, weight: sanitizeWeight(risks.weight) };
  return criteria;
}

function sanitizeShape(input: unknown): ZoneShape | null {
  const s = asRecord(input);
  if (!s) return null;
  if (s.type === 'polygon' && Array.isArray(s.ring) && s.ring.length >= 3 && s.ring.every(isValidLngLat)) {
    return { type: 'polygon', ring: s.ring.map(([lng, lat]: LngLat): LngLat => [lng, lat]) };
  }
  if (s.type === 'places') return { type: 'places' };
  if (s.type === 'circle' && isValidLngLat(s.center) && isFiniteNumber(s.radiusKm)) {
    return {
      type: 'circle',
      center: [s.center[0], s.center[1]],
      radiusKm: clamp(s.radiusKm, 0.05, MAX_ZONE_RADIUS_KM),
    };
  }
  return null;
}

export function sanitizeZone(input: unknown, index = 0): Zone | null {
  const z = asRecord(input);
  if (!z || typeof z.id !== 'string' || (z.kind !== 'include' && z.kind !== 'exclude')) return null;
  // Profiles from v0.3 stored drawn areas as a bare `ring`.
  const shape = sanitizeShape(z.shape ?? { type: 'polygon', ring: z.ring });
  if (!shape) return null;
  return { id: z.id, name: sanitizeName(z.name, `#${index + 1}`), kind: z.kind, shape };
}

/** Points of the zone outline (circles approximated), for map display; none for the places' area (drawn apart). */
export function zoneOutline(zone: Zone): LngLat[] {
  if (zone.shape.type === 'places') return [];
  return zone.shape.type === 'polygon' ? zone.shape.ring : circleRing(zone.shape.center, zone.shape.radiusKm);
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
  // Profiles saved before cities (v1.1 and older) were all used in Paris / Île-de-France.
  const city = !('city' in p) ? 'paris' : isCityId(p.city) ? p.city : null;
  return {
    schemaVersion: 1,
    language: isLanguagePreference(p.language) ? p.language : 'auto',
    city,
    mapView: sanitizeMapView(p.mapView),
    places: sanitizeList(p.places, sanitizePlace),
    zones: sanitizeList(p.zones, sanitizeZone),
    thresholds: sanitizeThresholds(p.thresholds),
    // Added in v0.12: older profiles have no criteria.
    criteria: sanitizeCriteria(p.criteria),
    // Added in v0.20.
    advanced: sanitizeAdvanced(p.advanced),
    cities: sanitizeCities(p.cities, city),
  };
}

function sanitizeCitySettings(input: unknown): CitySettings | null {
  const c = asRecord(input);
  if (!c) return null;
  return {
    mapView: sanitizeMapView(c.mapView),
    places: sanitizeList(c.places, sanitizePlace),
    zones: sanitizeList(c.zones, sanitizeZone),
    criteria: sanitizeCriteria(c.criteria),
  };
}

/** Other cities' settings: known cities only, never the current one (its settings are the profile's). */
function sanitizeCities(input: unknown, current: CityId | null): Partial<Record<CityId, CitySettings>> {
  const c = asRecord(input);
  const cities: Partial<Record<CityId, CitySettings>> = {};
  if (!c) return cities;
  for (const id of CITY_IDS) {
    if (id === current) continue;
    const settings = sanitizeCitySettings(c[id]);
    if (settings) cities[id] = settings;
  }
  return cities;
}

/**
 * The profile searching in `next`: the current city's settings are put aside in `cities`, those
 * of `next` come back (or start empty, its map on the city). Nothing is dropped.
 */
export function switchCity(profile: Profile, next: CityId): Profile {
  if (profile.city === next) return profile;
  const cities = { ...profile.cities };
  if (profile.city) {
    const { mapView, places, zones, criteria } = profile;
    cities[profile.city] = { mapView, places, zones, criteria };
  }
  const { view } = cityById(next);
  const restored = cities[next] ?? { mapView: { center: [...view.center], zoom: view.zoom }, places: [], zones: [], criteria: {} };
  delete cities[next];
  return { ...profile, ...restored, city: next, cities };
}

export function newId(): string {
  return crypto.randomUUID();
}

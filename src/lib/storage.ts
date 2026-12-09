import { API_SOURCES, pruneCache, type CacheEntry } from './api';
import { browser } from 'wxt/browser';
import { storage } from 'wxt/utils/storage';
import type { AdvancedSettings } from './advanced';
import type { LanguagePreference } from './i18n-core';
import { sanitizeIsochrones, type Isochrone } from './isochrone';
import type { Listing } from './listing';
import { isFresh, rememberLocation, type DistrictPoint, type RememberedLocation } from './locate';
import { addPlacement, sanitizePlacements, type ListingPlacement } from './placements';
import type { CityId } from './cities';
import {
  defaultProfile,
  sanitizeProfile,
  switchCity,
  type ListingCriteria,
  type MapView,
  type Place,
  type Profile,
  type Thresholds,
  type Zone,
} from './profile';

const profileItem = storage.defineItem<Profile>('local:profile', {
  fallback: defaultProfile(),
});

export async function loadProfile(): Promise<Profile> {
  return sanitizeProfile(await profileItem.getValue());
}

/** Calls `callback` with the new profile whenever it changes (from any extension page). */
export function watchProfile(callback: (profile: Profile) => void): () => void {
  return profileItem.watch((value) => callback(sanitizeProfile(value)));
}

// Writes are chained so two concurrent updates (e.g. map move + language change)
// never overwrite each other with a stale read.
let pendingWrite: Promise<void> = Promise.resolve();

function updateProfile(patch: Partial<Omit<Profile, 'schemaVersion'>>): Promise<void> {
  return updateProfileWith((profile) => ({ ...profile, ...patch }));
}

/** Same chain as updateProfile, for a change computed from the stored profile. */
function updateProfileWith(change: (profile: Profile) => Profile): Promise<void> {
  const write = pendingWrite.then(async () => {
    await profileItem.setValue(change(await loadProfile()));
  });
  pendingWrite = write.catch(() => undefined);
  return write;
}

/** Searches in another city: the current city's settings are kept aside, the other's come back. */
export function saveCity(city: CityId): Promise<void> {
  return updateProfileWith((profile) => switchCity(profile, city));
}

/** Replaces the whole profile (settings import). */
export function saveProfile(profile: Profile): Promise<void> {
  const { schemaVersion: _schemaVersion, ...rest } = sanitizeProfile(profile);
  return updateProfile(rest);
}

export function saveMapView(mapView: MapView): Promise<void> {
  return updateProfile({ mapView });
}

export function saveLanguage(language: LanguagePreference): Promise<void> {
  return updateProfile({ language });
}

export function savePlaces(places: Place[]): Promise<void> {
  return updateProfile({ places });
}

export function saveZones(zones: Zone[]): Promise<void> {
  return updateProfile({ zones });
}

export function saveThresholds(thresholds: Thresholds): Promise<void> {
  return updateProfile({ thresholds });
}

export function saveAdvanced(advanced: AdvancedSettings): Promise<void> {
  return updateProfile({ advanced });
}

export function saveCriteria(criteria: ListingCriteria): Promise<void> {
  return updateProfile({ criteria });
}

// ---- Listings placed by the user (settings: kept, exported in backups) -------------

const placementsItem = storage.defineItem<Record<string, ListingPlacement>>('local:listingPlacements', {
  fallback: {},
});

export async function loadPlacements(): Promise<Record<string, ListingPlacement>> {
  return sanitizePlacements(await placementsItem.getValue());
}

export function watchPlacements(callback: (value: Record<string, ListingPlacement>) => void): () => void {
  return placementsItem.watch((value) => callback(sanitizePlacements(value)));
}

let pendingPlacement: Promise<void> = Promise.resolve();

function updatePlacements(
  update: (current: Record<string, ListingPlacement>) => Record<string, ListingPlacement>,
): Promise<void> {
  const write = pendingPlacement.then(async () => {
    await placementsItem.setValue(update(await loadPlacements()));
  });
  pendingPlacement = write.catch(() => undefined);
  return write;
}

export function savePlacement(id: string, placement: ListingPlacement): Promise<void> {
  return updatePlacements((current) => addPlacement(current, id, placement));
}

/** Changes some fields of a placement (name, address, position…); nothing when it is gone. */
export function updatePlacement(id: string, patch: Partial<ListingPlacement>): Promise<void> {
  return updatePlacements((current) => (current[id] ? { ...current, [id]: { ...current[id], ...patch } } : current));
}

/** Places a listing by hand, keeping the name and address given to it before. */
export function placeListing(id: string, placement: ListingPlacement): Promise<void> {
  return updatePlacements((current) => {
    const { name, address } = current[id] ?? {};
    const { source: _source, ...byHand } = placement;
    return addPlacement(current, id, { ...(name ? { name } : {}), ...(address ? { address } : {}), ...byHand });
  });
}

/** Saves a listing from its badge (saved listings page); one already saved or placed is kept. */
export function saveListing(id: string, placement: ListingPlacement): Promise<void> {
  return updatePlacements((current) => (current[id] ? current : addPlacement(current, id, placement)));
}

export function removePlacement(id: string): Promise<void> {
  return updatePlacements(({ [id]: _removed, ...rest }) => rest);
}

/** Replaces every placement (settings import). */
export function replacePlacements(placements: Record<string, ListingPlacement>): Promise<void> {
  return updatePlacements(() => sanitizePlacements(placements));
}

// ---- Isochrones of the places (derived data, recomputed by the settings page) -------

const isochronesItem = storage.defineItem<Record<string, Isochrone>>('local:isochrones', { fallback: {} });

export async function loadIsochrones(): Promise<Record<string, Isochrone>> {
  return sanitizeIsochrones(await isochronesItem.getValue());
}

export function watchIsochrones(callback: (value: Record<string, Isochrone>) => void): () => void {
  return isochronesItem.watch((value) => callback(sanitizeIsochrones(value)));
}

/** Replaces the stored isochrones (one per place: removed places drop theirs). */
export function saveIsochrones(isochrones: Record<string, Isochrone>): Promise<void> {
  return isochronesItem.setValue(isochrones);
}

// ---- PRIM API key (public transport isochrones; secret: never exported in backups) ---

const primKeyItem = storage.defineItem<string>('local:primApiKey', { fallback: '' });
/** Grocery stores shown on the settings map (off by default since v1.2: thousands of points slow the map down). */
const showStoresItem = storage.defineItem<boolean>('local:showStores', { fallback: false });

export async function loadShowStores(): Promise<boolean> {
  return (await showStoresItem.getValue()) === true;
}

export function saveShowStores(show: boolean): Promise<void> {
  return showStoresItem.setValue(show);
}

/** Markets shown on the settings map (off by default since v1.2). */
const showMarketsItem = storage.defineItem<boolean>('local:showMarkets', { fallback: false });

export async function loadShowMarkets(): Promise<boolean> {
  return (await showMarketsItem.getValue()) === true;
}

export function saveShowMarkets(show: boolean): Promise<void> {
  return showMarketsItem.setValue(show);
}

/** Parks, health, sport and culture places shown on the settings map (off by default since v1.2). */
const showAmenitiesItem = storage.defineItem<boolean>('local:showAmenities', { fallback: false });

export async function loadShowAmenities(): Promise<boolean> {
  return (await showAmenitiesItem.getValue()) === true;
}

export function saveShowAmenities(show: boolean): Promise<void> {
  return showAmenitiesItem.setValue(show);
}

/** Traffic noise shown on the settings map (off by default). */
const showNoiseItem = storage.defineItem<boolean>('local:showNoise', { fallback: false });

export async function loadShowNoise(): Promise<boolean> {
  return (await showNoiseItem.getValue()) === true;
}

export function saveShowNoise(show: boolean): Promise<void> {
  return showNoiseItem.setValue(show);
}

/** Main bus lines shown with the transit lines (off by default; cities whose pack has them). */
const showBusesItem = storage.defineItem<boolean>('local:showBuses', { fallback: false });

export async function loadShowBuses(): Promise<boolean> {
  return (await showBusesItem.getValue()) === true;
}

export function saveShowBuses(show: boolean): Promise<void> {
  return showBusesItem.setValue(show);
}

/** Metro, RER and tram lines shown on the settings map (off by default). */
const showTransitItem = storage.defineItem<boolean>('local:showTransit', { fallback: false });

export async function loadShowTransit(): Promise<boolean> {
  return (await showTransitItem.getValue()) === true;
}

export function saveShowTransit(show: boolean): Promise<void> {
  return showTransitItem.setValue(show);
}

/** Population density shown on the settings map (off by default). */
const showDensityItem = storage.defineItem<boolean>('local:showDensity', { fallback: false });

export async function loadShowDensity(): Promise<boolean> {
  return (await showDensityItem.getValue()) === true;
}

export function saveShowDensity(show: boolean): Promise<void> {
  return showDensityItem.setValue(show);
}

/** Neighborhood vibe shown on the settings map (off by default). */
const showVibeItem = storage.defineItem<boolean>('local:showVibe', { fallback: false });

export async function loadShowVibe(): Promise<boolean> {
  return (await showVibeItem.getValue()) === true;
}

export function saveShowVibe(show: boolean): Promise<void> {
  return showVibeItem.setValue(show);
}

export async function loadPrimApiKey(): Promise<string> {
  const value = await primKeyItem.getValue();
  return typeof value === 'string' ? value.trim() : '';
}

export function savePrimApiKey(key: string): Promise<void> {
  const clean = key.trim();
  return clean ? primKeyItem.setValue(clean) : primKeyItem.removeValue();
}

// ---- Caches (not part of the settings, not exported in backups) ----------------

const rememberedItem = storage.defineItem<Record<string, RememberedLocation>>('local:listingLocations', {
  fallback: {},
});

/** Exact positions read on listing pages, by listing ID (used to place search results). */
export async function loadRememberedLocations(): Promise<Record<string, RememberedLocation>> {
  const value = await rememberedItem.getValue();
  return typeof value === 'object' && value !== null ? value : {};
}

export function watchRememberedLocations(callback: (value: Record<string, RememberedLocation>) => void): () => void {
  return rememberedItem.watch((value) => callback(value ?? {}));
}

let pendingRemember: Promise<void> = Promise.resolve();

export function rememberListingLocation(id: string, location: NonNullable<Listing['location']>): Promise<void> {
  const write = pendingRemember.then(async () => {
    const current = await loadRememberedLocations();
    const known = current[id];
    if (known && known.lngLat[0] === location.lngLat[0] && known.lngLat[1] === location.lngLat[1]) return;
    await rememberedItem.setValue(rememberLocation(current, id, location));
  });
  pendingRemember = write.catch(() => undefined);
  return write;
}

const MAX_GEOCODE_ENTRIES = 2000;

const geocodeItem = storage.defineItem<Record<string, { point: DistrictPoint | null; at: number }>>('local:geocodeCache', {
  fallback: {},
});

/** Cached district geocoding: undefined when unknown or expired. */
export async function getCachedDistrict(key: string): Promise<DistrictPoint | null | undefined> {
  const entry = (await geocodeItem.getValue())?.[key];
  return entry && isFresh(entry.at) ? entry.point : undefined;
}

let pendingGeocode: Promise<void> = Promise.resolve();

export function setCachedDistrict(key: string, point: DistrictPoint | null): Promise<void> {
  const write = pendingGeocode.then(async () => {
    const cache = (await geocodeItem.getValue()) ?? {};
    // Drop expired entries, and keep the cache bounded (most recent first).
    const fresh = Object.entries(cache)
      .filter(([, entry]) => isFresh(entry.at))
      .sort(([, a], [, b]) => b.at - a.at)
      .slice(0, MAX_GEOCODE_ENTRIES - 1);
    await geocodeItem.setValue({ ...Object.fromEntries(fresh), [key]: { point, at: Date.now() } });
  });
  pendingGeocode = write.catch(() => undefined);
  return write;
}

/** Answers of the online sources (CORE-03, see api.ts), by "source|key". */
const MAX_API_ENTRIES = 3000;
const apiCacheItem = storage.defineItem<Record<string, CacheEntry>>('local:apiCache', { fallback: {} });

export async function getCachedAnswer(key: string): Promise<CacheEntry | undefined> {
  const entry = (await apiCacheItem.getValue())?.[key];
  return entry && typeof entry.at === 'number' ? entry : undefined;
}

let pendingApi: Promise<void> = Promise.resolve();
let apiWrites: Record<string, CacheEntry> = {};

/** Answers written in batches (many badges at once): one storage write per burst. */
export function setCachedAnswer(key: string, entry: CacheEntry): Promise<void> {
  const first = Object.keys(apiWrites).length === 0;
  apiWrites[key] = entry;
  if (!first) return pendingApi;
  const write = pendingApi.then(async () => {
    await new Promise((resolve) => setTimeout(resolve, 200));
    const batch = apiWrites;
    apiWrites = {};
    const cache = (await apiCacheItem.getValue()) ?? {};
    await apiCacheItem.setValue(pruneCache({ ...cache, ...batch }, API_SOURCES, MAX_API_ENTRIES));
  });
  pendingApi = write.catch(() => undefined);
  return write;
}

/** Sizes of the caches, shown in the settings. */
export async function cacheStats(): Promise<{ listings: number; districts: number; answers: number }> {
  const [listings, districts, answers] = await Promise.all([rememberedItem.getValue(), geocodeItem.getValue(), apiCacheItem.getValue()]);
  return { listings: Object.keys(listings ?? {}).length, districts: Object.keys(districts ?? {}).length, answers: Object.keys(answers ?? {}).length };
}

/** Empties the caches (rebuilt as the user browses). Settings and placements are kept. */
export async function clearCaches(): Promise<void> {
  await Promise.all([pendingRemember, pendingGeocode, pendingApi]);
  await Promise.all([rememberedItem.setValue({}), geocodeItem.setValue({}), apiCacheItem.setValue({})]);
}

// ---- Debug ------------------------------------------------------------------------

const debugItem = storage.defineItem<boolean>('local:debug', { fallback: false });

/** Developer flag: content scripts expose counters on the page (used by performance tests). */
export async function loadDebugFlag(): Promise<boolean> {
  return (await debugItem.getValue()) === true;
}

// ---- Settings page layout (interface preference, kept across versions) ---------------

const uiItem = storage.defineItem<{ collapsed: string[] }>('local:ui', { fallback: { collapsed: [] } });

/** Sections of the settings page the user closed. */
export async function loadCollapsedSections(): Promise<string[]> {
  const value = await uiItem.getValue();
  const collapsed = Array.isArray(value?.collapsed) ? value.collapsed : [];
  return collapsed.filter((name): name is string => typeof name === 'string' && /^[a-z0-9-]{1,40}$/.test(name));
}

export function saveCollapsedSections(collapsed: string[]): Promise<void> {
  return uiItem.setValue({ collapsed: [...new Set(collapsed)].sort() });
}

/** The getting-started guide of the settings page was closed by the user (kept across versions). */
const guideHiddenItem = storage.defineItem<boolean>('local:guideHidden', { fallback: false });

export async function loadGuideHidden(): Promise<boolean> {
  return (await guideHiddenItem.getValue()) === true;
}

export function saveGuideHidden(hidden: boolean): Promise<void> {
  return guideHiddenItem.setValue(hidden);
}

// ---- Backup: everything else stored (settings import / export) --------------------------

/**
 * User preferences a backup holds besides the profile and the placed listings: what the map shows
 * and the closed sections. Not what the extension computes (reachable areas, caches: rebuilt), and
 * never the PRIM API key (a secret).
 */
export interface BackupExtras {
  showStores: boolean;
  showMarkets: boolean;
  showAmenities: boolean;
  showNoise: boolean;
  showVibe: boolean;
  showDensity: boolean;
  showTransit: boolean;
  showBuses: boolean;
  collapsedSections: string[];
}

export async function loadBackupExtras(): Promise<BackupExtras> {
  const [showStores, showMarkets, showAmenities, showNoise, showVibe, showDensity, showTransit, showBuses, collapsedSections] = await Promise.all([
    loadShowStores(),
    loadShowMarkets(),
    loadShowAmenities(),
    loadShowNoise(),
    loadShowVibe(),
    loadShowDensity(),
    loadShowTransit(),
    loadShowBuses(),
    loadCollapsedSections(),
  ]);
  return { showStores, showMarkets, showAmenities, showNoise, showVibe, showDensity, showTransit, showBuses, collapsedSections };
}

/** Restores what a backup holds (already sanitized); parts absent from the file are kept. */
export async function restoreBackupExtras(extras: Partial<BackupExtras>): Promise<void> {
  await Promise.all([
    extras.showStores !== undefined && saveShowStores(extras.showStores),
    extras.showMarkets !== undefined && saveShowMarkets(extras.showMarkets),
    extras.showAmenities !== undefined && saveShowAmenities(extras.showAmenities),
    extras.showNoise !== undefined && saveShowNoise(extras.showNoise),
    extras.showVibe !== undefined && saveShowVibe(extras.showVibe),
    extras.showDensity !== undefined && saveShowDensity(extras.showDensity),
    extras.showTransit !== undefined && saveShowTransit(extras.showTransit),
    extras.showBuses !== undefined && saveShowBuses(extras.showBuses),
    extras.collapsedSections && saveCollapsedSections(extras.collapsedSections),
  ]);
}

/**
 * Erases everything the extension keeps in this browser (every city's settings, placed listings,
 * map layers, PRIM key, cached answers): the next settings page opens as on first run.
 */
export function eraseEverything(): Promise<void> {
  return browser.storage.local.clear();
}

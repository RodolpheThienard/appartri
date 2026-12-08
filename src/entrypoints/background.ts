import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { createApi, DPE_SOURCE, DVF_SOURCE, PARCEL_SOURCE, RISKS_SOURCE, STREET_SOURCE } from '@/lib/api';
import {
  dpeMatchKey,
  dpeMatchUrl,
  dpeUrl,
  energyKey,
  parseDpe,
  parseDpeMatch,
  sanitizeBuilding,
  sanitizeDpeAddresses,
  type DpeMatch,
  type DpeMatchQuery,
  type EnergyLookup,
} from '@/lib/energy';
import { dvfKey, dvfUrl, MARKET_YEARS, parcelsUrl, parseSales, parseSection, sanitizeSales, sectionKey, type MarketLookup, type Section } from '@/lib/market';
import { parseRisks, risksKey, risksUrl, sanitizeRisks, type RisksLookup } from '@/lib/risks';
import { createDistrictLocator, geocodeDistrict } from '@/lib/locate';
import { parseStreetAnswer, pickStreetPoint, sanitizeStreetPoints, streetKey, streetUrl, type StreetLookup } from '@/lib/street';
import { isMessage } from '@/lib/messages';
import { aroundHash, placementHash, sanitizeTarget } from '@/lib/placements';
import { getCachedAnswer, getCachedDistrict, loadProfile, setCachedAnswer, setCachedDistrict } from '@/lib/storage';
import { dataBytes, dataJson, getManifest, installPack, packOf, type DataFile, type PackId } from '@/lib/data-pack';
import { isValidLngLat, type LngLat } from '@/lib/geo';
import {
  NOISE_META_PATH,
  NOISE_NIGHT_META_PATH,
  NOISE_NIGHT_PATH,
  NOISE_OUTER_META_PATH,
  NOISE_OUTER_NIGHT_META_PATH,
  NOISE_OUTER_NIGHT_PATH,
  NOISE_OUTER_PATH,
  NOISE_PATH,
  needsOuterNoise,
  noiseLookup,
} from '@/lib/noise';
import { loadGrid, type Grid } from '@/lib/raster';
import { DENSITY_META_PATH, DENSITY_PATH, densityAt } from '@/lib/density';
import { VIBE_LATE_PATH, VIBE_META_PATH, VIBE_PATH, vibeAt } from '@/lib/vibe';
import { nearestAmenities, sanitizeAmenitiesRule } from '@/lib/amenities';
import { nearestShops, sanitizeShopsRule, shopsSummary } from '@/lib/shops';
import { nearestStore, sanitizeStores, sanitizeSupermarketRule, STORES_PATH, type StoreData } from '@/lib/supermarkets';
import { nearestStation, sanitizeStations, sanitizeStationsRule, STATIONS_PATH, type StationData } from '@/lib/stations';

// The locator keeps only in-memory request bookkeeping, which may be lost at any time without
// harm: the background must work both as an event page (Firefox) and a service worker.
const locateDistrict = createDistrictLocator({
  getCached: getCachedDistrict,
  setCached: setCachedDistrict,
  geocode: (query) => geocodeDistrict(query),
});

// Online sources (energy ratings, streets): cached, paced, retried (CORE-03).
const api = createApi({ getCached: getCachedAnswer, setCached: setCachedAnswer, fetch: (input, init) => fetch(input, init) });

async function energyAt(point: LngLat): Promise<EnergyLookup> {
  const answer = await api.get(DPE_SOURCE, energyKey(point), dpeUrl(point), (json) => parseDpe(json, point));
  return answer.status === 'ok' ? { status: 'found', building: answer.value === null ? null : sanitizeBuilding(answer.value) } : { status: 'unavailable' };
}

/** The flats sold in the cadastral section of a position (DATA-03). */
async function marketAt(point: LngLat): Promise<MarketLookup> {
  const parcel = await api.get(PARCEL_SOURCE, sectionKey(point), parcelsUrl(point), (json) => parseSection(json, point));
  if (parcel.status !== 'ok') return { status: 'unavailable' };
  const section = parcel.value as Section | null;
  if (!section || typeof section.commune !== 'string' || typeof section.section !== 'string') return { status: 'outside' };
  // A year more than counted: the summary picks its window when shown.
  const since = new Date().getFullYear() - MARKET_YEARS - 1;
  const sales = await api.get(DVF_SOURCE, dvfKey(section), dvfUrl(section), (json) => parseSales(json, since));
  return sales.status === 'ok' ? { status: 'found', sales: sanitizeSales(sales.value) } : { status: 'unavailable' };
}

async function risksAt(point: LngLat): Promise<RisksLookup> {
  const answer = await api.get(RISKS_SOURCE, risksKey(point), risksUrl(point), parseRisks);
  return answer.status === 'ok' ? { status: 'found', risks: sanitizeRisks(answer.value) } : { status: 'unavailable' };
}

/** A matching query from a message: plausible numbers only. */
function dpeQuery(input: unknown): DpeMatchQuery | null {
  const q = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  const surface = Number(q.surface);
  const radius = Number(q.radius);
  if (!(surface >= 9 && surface <= 1000) || !(radius > 0 && radius <= 2000) || !isValidLngLat(q.near)) return null;
  const value = Number(q.energyValue);
  const energyClass = typeof q.energyClass === 'string' && /^[A-G]$/.test(q.energyClass) ? q.energyClass : undefined;
  const postalCode = typeof q.postalCode === 'string' && /^\d{5}$/.test(q.postalCode) ? q.postalCode : undefined;
  if (!(value > 0 && value < 2000) && !energyClass) return null;
  return {
    surface,
    radius,
    near: [q.near[0], q.near[1]],
    ...(value > 0 && value < 2000 ? { energyValue: Math.round(value * 10) / 10 } : { energyClass }),
    ...(postalCode ? { postalCode } : {}),
  };
}

/** The listing's building from its energy rating (GEO-03): only when one address matches. */
async function locateDpe(query: DpeMatchQuery): Promise<DpeMatch> {
  const answer = await api.get(DPE_SOURCE, `match|${dpeMatchKey(query)}`, dpeMatchUrl(query), parseDpeMatch);
  if (answer.status !== 'ok') return { status: 'unavailable' };
  const addresses = sanitizeDpeAddresses(answer.value);
  return addresses.length === 1 ? { status: 'found', ...addresses[0]!, exact: query.energyValue !== undefined } : { status: 'not-found' };
}

/** Strings from a message, a few at most. */
const names = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v.length > 0 && v.length <= 80).slice(0, 3) : [];

/** The first street (then station) the listing names that lies near the portal's estimate. */
async function locateStreet(hints: { streets?: unknown; stations?: unknown }, postalCode: string | undefined, near: LngLat): Promise<StreetLookup> {
  let unavailable = false;
  const questions = [...names(hints.streets).map((name) => ['street', name] as const), ...names(hints.stations).map((name) => ['station', name] as const)];
  for (const [kind, name] of questions) {
    const answer = await api.get(STREET_SOURCE, streetKey(kind, name, postalCode), streetUrl(kind, name, postalCode), (json) => parseStreetAnswer(json, kind, name));
    if (answer.status !== 'ok') {
      unavailable = true;
      continue;
    }
    const point = pickStreetPoint([sanitizeStreetPoints(answer.value)], near);
    if (point) return { status: 'found', point };
  }
  return unavailable ? { status: 'unavailable' } : { status: 'not-found' };
}

/**
 * The active city's data pack (lib/data-pack.ts), loaded file by file on the first lookup and kept
 * while the background lives; dropped when the city changes.
 */
let loaded: { pack: PackId | null; files: Map<string, Promise<unknown>> } = { pack: null, files: new Map() };

/** The active city's pack, read again when the profile changes (listener below). */
let cityPack: Promise<PackId | null> | null = null;

async function activePack(): Promise<PackId | null> {
  const pack = await (cityPack ??= loadProfile().then((profile) => packOf(profile.city)));
  if (pack !== loaded.pack) loaded = { pack, files: new Map() };
  return pack;
}

/** One file of the active pack, read once (null: none, retried on the next lookup). */
function packFile<T>(key: string, read: (pack: PackId) => Promise<T | null>): Promise<T | null> {
  return activePack().then((pack) => {
    if (!pack) return null;
    const files = loaded.files;
    let entry = files.get(key) as Promise<T | null> | undefined;
    if (!entry) {
      entry = read(pack).catch(() => null);
      files.set(key, entry);
      void entry.then((value) => value === null && files.delete(key));
    }
    return entry;
  });
}

// Grocery stores and food shops (~350 KB); metro, RER and tram stations (~30 KB).
const loadStores = () => packFile<StoreData>('stores', (pack) => dataJson(pack, STORES_PATH).then(sanitizeStores));
const loadStations = () => packFile<StationData>('stations', (pack) => dataJson(pack, STATIONS_PATH).then(sanitizeStations));

/** A gradient map of the active pack (null when the pack has none). */
const gridLoader = (path: DataFile, metaPath: DataFile) => (): Promise<Grid | null> =>
  packFile<Grid>(path, async (pack) => {
    const [png, meta] = await Promise.all([dataBytes(pack, path), dataJson(pack, metaPath)]);
    return png && meta ? loadGrid(png, meta) : null;
  });
// Noise, day and night: Grand Paris maps (~2.3 MB decoded each) and Île-de-France maps (50 m,
// ~8 MB decoded each, loaded only for a listing outside the Grand Paris ones). Vibe: two maps of ~2 MB decoded each.
const loadNoise = gridLoader(NOISE_PATH, NOISE_META_PATH);
const loadNoiseOuter = gridLoader(NOISE_OUTER_PATH, NOISE_OUTER_META_PATH);
const loadNoiseNight = gridLoader(NOISE_NIGHT_PATH, NOISE_NIGHT_META_PATH);
const loadNoiseNightOuter = gridLoader(NOISE_OUTER_NIGHT_PATH, NOISE_OUTER_NIGHT_META_PATH);
const loadVibe = gridLoader(VIBE_PATH, VIBE_META_PATH);
const loadVibeLate = gridLoader(VIBE_LATE_PATH, VIBE_META_PATH);
// Density: ~1 MB decoded.
const loadDensity = gridLoader(DENSITY_PATH, DENSITY_META_PATH);

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === 'install') void browser.runtime.openOptionsPage();
    // New version: newer data may come with it; download the city's pack now rather than on a listing.
    if (reason === 'update') void getManifest(true).then(() => activePack()).then((pack) => pack && installPack(pack));
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && 'profile' in changes) cityPack = null;
  });
  // At most monthly: a newer pack (getManifest keeps the last answer a month).
  void activePack().then((pack) => pack && installPack(pack));

  browser.runtime.onMessage.addListener((message: unknown) => {
    if (!isMessage(message)) return undefined;
    if (message.type === 'open-options') {
      void browser.runtime.openOptionsPage();
      return undefined;
    }
    if (message.type === 'open-listings') {
      void browser.tabs.create({ url: browser.runtime.getURL('/listings.html') });
      return undefined;
    }
    if (message.type === 'place-listing') {
      // The settings page reads the listing from its URL and waits for a click on the map.
      const target = sanitizeTarget(message.target);
      if (target) void browser.tabs.create({ url: browser.runtime.getURL('/options.html') + placementHash(target) });
      return undefined;
    }
    if (message.type === 'view-around') {
      const target = sanitizeTarget(message.target);
      if (target?.near) void browser.tabs.create({ url: browser.runtime.getURL('/options.html') + aroundHash(target) });
      return undefined;
    }
    // Returning a promise sends its value back to the content script.
    if (message.type === 'noise-at') {
      if (!isValidLngLat(message.lngLat)) return Promise.resolve(null);
      const point = message.lngLat;
      const at: LngLat = [point[0], point[1]];
      // The Île-de-France maps (~16 MB decoded) only for a listing outside the Grand Paris ones.
      return Promise.all([loadNoise(), loadNoiseNight()]).then(async ([day, night]) => {
        if (!needsOuterNoise(day, at)) return noiseLookup({ day, dayOuter: null, night, nightOuter: null }, at);
        const [dayOuter, nightOuter] = await Promise.all([loadNoiseOuter(), loadNoiseNightOuter()]);
        return day || dayOuter ? noiseLookup({ day, dayOuter, night, nightOuter }, at) : null;
      });
    }
    if (message.type === 'vibe-at') {
      if (!isValidLngLat(message.lngLat)) return Promise.resolve(null);
      const point = message.lngLat;
      return Promise.all([loadVibe(), loadVibeLate()]).then(([grid, late]) => (grid ? vibeAt(grid, late, [point[0], point[1]]) : null));
    }
    if (message.type === 'density-at') {
      if (!isValidLngLat(message.lngLat)) return Promise.resolve(null);
      const point = message.lngLat;
      return loadDensity().then((grid) => (grid ? densityAt(grid, [point[0], point[1]]) : null));
    }
    if (message.type === 'energy-at') {
      if (!isValidLngLat(message.lngLat)) return Promise.resolve(null);
      return energyAt([message.lngLat[0], message.lngLat[1]]);
    }
    if (message.type === 'market-at') {
      if (!isValidLngLat(message.lngLat)) return Promise.resolve(null);
      return marketAt([message.lngLat[0], message.lngLat[1]]);
    }
    if (message.type === 'risks-at') {
      if (!isValidLngLat(message.lngLat)) return Promise.resolve(null);
      return risksAt([message.lngLat[0], message.lngLat[1]]);
    }
    if (message.type === 'locate-dpe') {
      const query = dpeQuery(message.query);
      return query ? locateDpe(query) : Promise.resolve(null);
    }
    if (message.type === 'locate-street') {
      if (!isValidLngLat(message.near)) return Promise.resolve(null);
      const postalCode = typeof message.postalCode === 'string' && /^\d{5}$/.test(message.postalCode) ? message.postalCode : undefined;
      return locateStreet(message.hints ?? {}, postalCode, [message.near[0], message.near[1]]);
    }
    if (message.type === 'nearest-store') {
      const rule = sanitizeSupermarketRule(message.rule);
      if (!rule || !isValidLngLat(message.lngLat)) return Promise.resolve(null);
      const point = message.lngLat;
      return loadStores().then((data) => (data ? nearestStore(data, [point[0], point[1]], rule) : null));
    }
    if (message.type === 'shops-summary') {
      if (!isValidLngLat(message.lngLat)) return Promise.resolve(null);
      const point = message.lngLat;
      return loadStores().then((data) => (data ? shopsSummary(data, [point[0], point[1]]) : null));
    }
    if (message.type === 'nearest-amenities') {
      const rule = sanitizeAmenitiesRule(message.rule);
      if (!rule || !isValidLngLat(message.lngLat)) return Promise.resolve(null);
      const point = message.lngLat;
      return loadStores().then((data) => (data ? nearestAmenities(data, [point[0], point[1]], rule) : null));
    }
    if (message.type === 'nearest-station') {
      const rule = sanitizeStationsRule(message.rule);
      if (!rule || !isValidLngLat(message.lngLat)) return Promise.resolve(null);
      const point = message.lngLat;
      return loadStations().then((data) => (data ? nearestStation(data, [point[0], point[1]], rule) : null));
    }
    if (message.type === 'nearest-shops') {
      const rule = sanitizeShopsRule(message.rule);
      if (!rule || !isValidLngLat(message.lngLat)) return Promise.resolve(null);
      const point = message.lngLat;
      return loadStores().then((data) => (data ? nearestShops(data, [point[0], point[1]], rule) : null));
    }
    return locateDistrict(message.query);
  });
});

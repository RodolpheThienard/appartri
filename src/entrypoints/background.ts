import { browser, type PublicPath } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { createDistrictLocator, geocodeDistrict } from '@/lib/locate';
import { isMessage } from '@/lib/messages';
import { aroundHash, placementHash, sanitizeTarget } from '@/lib/placements';
import { getCachedDistrict, setCachedDistrict } from '@/lib/storage';
import { isValidLngLat } from '@/lib/geo';
import { NOISE_META_PATH, NOISE_PATH, noiseAt } from '@/lib/noise';
import { loadGrid, type Grid } from '@/lib/raster';
import { DENSITY_META_PATH, DENSITY_PATH, densityAt } from '@/lib/density';
import { VIBE_LATE_PATH, VIBE_META_PATH, VIBE_PATH, vibeAt } from '@/lib/vibe';
import { nearestAmenities, sanitizeAmenitiesRule } from '@/lib/amenities';
import { nearestShops, sanitizeShopsRule, shopsSummary } from '@/lib/shops';
import { nearestStore, sanitizeStores, sanitizeSupermarketRule, STORES_PATH, type StoreData } from '@/lib/supermarkets';

// The locator keeps only in-memory request bookkeeping, which may be lost at any time without
// harm: the background must work both as an event page (Firefox) and a service worker.
const locateDistrict = createDistrictLocator({
  getCached: getCachedDistrict,
  setCached: setCachedDistrict,
  geocode: (query) => geocodeDistrict(query),
});

// Grocery stores and food shops: loaded on the first lookup, kept while the background lives (~350 KB).
let stores: Promise<StoreData | null> | null = null;
const loadStores = () =>
  (stores ??= fetch(browser.runtime.getURL(STORES_PATH))
    .then((response) => response.json())
    .then(sanitizeStores)
    .catch(() => {
      stores = null;
      return null;
    }));

/** A gradient map, loaded on its first lookup and kept while the background lives. */

function gridLoader(path: PublicPath, metaPath: PublicPath): () => Promise<Grid | null> {
  let grid: Promise<Grid | null> | null = null;
  return () =>
    (grid ??= Promise.all([
      fetch(browser.runtime.getURL(path)).then((response) => response.arrayBuffer()),
      fetch(browser.runtime.getURL(metaPath)).then((response) => response.json()),
    ])
      .then(([png, meta]) => loadGrid(new Uint8Array(png), meta))
      .catch(() => {
        grid = null;
        return null;
      }));
}
// Noise: ~240 KB image, ~1.6 MB decoded. Vibe: two maps of ~2 MB decoded each.
const loadNoise = gridLoader(NOISE_PATH, NOISE_META_PATH);
const loadVibe = gridLoader(VIBE_PATH, VIBE_META_PATH);
const loadVibeLate = gridLoader(VIBE_LATE_PATH, VIBE_META_PATH);
// Density: ~1 MB decoded.
const loadDensity = gridLoader(DENSITY_PATH, DENSITY_META_PATH);

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === 'install') void browser.runtime.openOptionsPage();
  });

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
      return loadNoise().then((grid) => (grid ? noiseAt(grid, [point[0], point[1]]) : null));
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
    if (message.type === 'nearest-shops') {
      const rule = sanitizeShopsRule(message.rule);
      if (!rule || !isValidLngLat(message.lngLat)) return Promise.resolve(null);
      const point = message.lngLat;
      return loadStores().then((data) => (data ? nearestShops(data, [point[0], point[1]], rule) : null));
    }
    return locateDistrict(message.query);
  });
});

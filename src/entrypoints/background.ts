import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { createDistrictLocator, geocodeDistrict } from '@/lib/locate';
import { isMessage } from '@/lib/messages';
import { aroundHash, placementHash, sanitizeTarget } from '@/lib/placements';
import { getCachedDistrict, setCachedDistrict } from '@/lib/storage';
import { isValidLngLat } from '@/lib/geo';
import { loadNoiseGrid, NOISE_META_PATH, NOISE_PATH, noiseAt, type NoiseGrid } from '@/lib/noise';
import { nearestStore, sanitizeStores, sanitizeSupermarketRule, STORES_PATH, type StoreData } from '@/lib/supermarkets';

// The locator keeps only in-memory request bookkeeping, which may be lost at any time without
// harm: the background must work both as an event page (Firefox) and a service worker.
const locateDistrict = createDistrictLocator({
  getCached: getCachedDistrict,
  setCached: setCachedDistrict,
  geocode: (query) => geocodeDistrict(query),
});

// Grocery stores: loaded on the first lookup, kept while the background lives (~100 KB).
let stores: Promise<StoreData | null> | null = null;
const loadStores = () =>
  (stores ??= fetch(browser.runtime.getURL(STORES_PATH))
    .then((response) => response.json())
    .then(sanitizeStores)
    .catch(() => {
      stores = null;
      return null;
    }));

// Noise map: loaded on the first lookup (~240 KB image, ~1.6 MB decoded).
let noise: Promise<NoiseGrid | null> | null = null;
const loadNoise = () =>
  (noise ??= Promise.all([
    fetch(browser.runtime.getURL(NOISE_PATH)).then((response) => response.arrayBuffer()),
    fetch(browser.runtime.getURL(NOISE_META_PATH)).then((response) => response.json()),
  ])
    .then(([png, meta]) => loadNoiseGrid(new Uint8Array(png), meta))
    .catch(() => {
      noise = null;
      return null;
    }));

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
    if (message.type === 'nearest-store') {
      const rule = sanitizeSupermarketRule(message.rule);
      if (!rule || !isValidLngLat(message.lngLat)) return Promise.resolve(null);
      const point = message.lngLat;
      return loadStores().then((data) => (data ? nearestStore(data, [point[0], point[1]], rule) : null));
    }
    return locateDistrict(message.query);
  });
});

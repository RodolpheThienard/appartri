import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { createDistrictLocator, geocodeDistrict } from '@/lib/locate';
import { isMessage } from '@/lib/messages';
import { placementHash, sanitizeTarget } from '@/lib/placements';
import { getCachedDistrict, setCachedDistrict } from '@/lib/storage';

// The locator keeps only in-memory request bookkeeping, which may be lost at any time without
// harm: the background must work both as an event page (Firefox) and a service worker.
const locateDistrict = createDistrictLocator({
  getCached: getCachedDistrict,
  setCached: setCachedDistrict,
  geocode: (query) => geocodeDistrict(query),
});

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
    // Returning a promise sends its value back to the content script.
    return locateDistrict(message.query);
  });
});

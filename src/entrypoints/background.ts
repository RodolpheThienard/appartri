import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { districtKey, geocodeDistrict, type DistrictPoint, type DistrictQuery } from '@/lib/locate';
import { isMessage, type LocateDistrictResponse } from '@/lib/messages';
import { getCachedDistrict, setCachedDistrict } from '@/lib/storage';

// One request per district at a time, even if several tabs ask together.
const inFlight = new Map<string, Promise<DistrictPoint | null>>();

async function locateDistrict(query: DistrictQuery): Promise<LocateDistrictResponse> {
  const key = districtKey(query);
  const cached = await getCachedDistrict(key);
  if (cached !== undefined) return cached;
  let request = inFlight.get(key);
  if (!request) {
    request = geocodeDistrict(query)
      .then(async (point) => {
        await setCachedDistrict(key, point);
        return point;
      })
      .finally(() => inFlight.delete(key));
    inFlight.set(key, request);
  }
  try {
    return await request;
  } catch (error) {
    // Network error: not cached, the next page view will retry.
    console.warn('Apapartri: district geocoding failed', error);
    return null;
  }
}

// Stateless (except the in-flight map above, which may be lost at any time without harm):
// must work both as an event page (Firefox) and a service worker (Chrome/Safari).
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
    // Returning a promise sends its value back to the content script.
    return locateDistrict(message.query);
  });
});

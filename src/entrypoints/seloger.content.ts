/**
 * SeLoger content script.
 * - Listing page: floating badge, and the exact position is remembered for search results.
 * - Search results: a badge on every card. Cards carry no coordinates: we use the position
 *   remembered from the listing page if the user opened it, otherwise the district center
 *   (geocoded by the background script), shown as approximate.
 */
import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { BADGE_TAG, removeBadge, renderCardBadge, renderFloatingBadge } from '@/lib/badge';
import { resolveLocale, type Locale } from '@/lib/i18n';
import { districtKey, resolveListingLocation, type DistrictPoint, type RememberedLocation } from '@/lib/locate';
import type { LocateDistrictResponse, Message } from '@/lib/messages';
import type { Profile } from '@/lib/profile';
import { scoreListing } from '@/lib/scoring';
import { SELOGER_MATCHES, parseSelogerDetail, parseSelogerSearch } from '@/lib/sites/seloger';
import {
  loadProfile,
  loadRememberedLocations,
  rememberListingLocation,
  watchProfile,
  watchRememberedLocations,
} from '@/lib/storage';

const send = (message: Message) => browser.runtime.sendMessage(message);
const openSettings = () => void send({ type: 'open-options' });

export default defineContentScript({
  matches: SELOGER_MATCHES,
  runAt: 'document_idle',
  async main() {
    let profile: Profile = await loadProfile();
    let remembered: Record<string, RememberedLocation> = await loadRememberedLocations();
    // District key → point (null: not found); absent: not asked yet; 'pending': being located.
    const districts = new Map<string, DistrictPoint | null | 'pending'>();
    let lastDetailKey = '';

    const locale = (): Locale =>
      resolveLocale(profile.language, [browser.i18n.getUILanguage(), ...navigator.languages]);

    const locate = (query: Parameters<typeof districtKey>[0]) => {
      const key = districtKey(query);
      if (districts.has(key)) return;
      districts.set(key, 'pending');
      send({ type: 'locate-district', query })
        .then((point: LocateDistrictResponse) => districts.set(key, point ?? null))
        .catch(() => districts.set(key, null))
        .finally(schedule);
    };

    const updateDetail = () => {
      const listing = parseSelogerDetail(document);
      if (!listing) {
        removeBadge(document);
        lastDetailKey = '';
        return;
      }
      if (listing.location) void rememberListingLocation(listing.id, listing.location);
      // Skip identical re-renders (the observer also fires for our own badge).
      const key = JSON.stringify([listing.id, listing.location, profile]);
      if (key === lastDetailKey && document.querySelector(BADGE_TAG)) return;
      lastDetailKey = key;
      renderFloatingBadge(document, scoreListing(listing, profile), locale(), openSettings);
    };

    const updateSearch = () => {
      for (const { listing, card } of parseSelogerSearch(document)) {
        const query = { district: listing.district, city: listing.city, postalCode: listing.postalCode };
        const point = districts.get(districtKey(query));
        const location = resolveListingLocation(listing, remembered, point === 'pending' ? undefined : point);
        if (!location && point === undefined) {
          locate(query);
          continue; // Badge drawn once the district is located.
        }
        if (!location && point === 'pending') continue;
        const located = location ? { ...listing, location } : listing;
        const key = JSON.stringify([location, profile]);
        renderCardBadge(card, listing.id, key, scoreListing(located, profile), locale(), openSettings);
      }
    };

    const update = () => {
      updateDetail();
      updateSearch();
    };

    // Debounced: SeLoger is a single-page app (pagination, infinite scroll).
    let timer: ReturnType<typeof setTimeout> | undefined;
    function schedule() {
      clearTimeout(timer);
      timer = setTimeout(update, 300);
    }

    update();
    watchProfile((next) => {
      profile = next;
      update();
    });
    watchRememberedLocations((next) => {
      remembered = next;
      schedule();
    });
    new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  },
});

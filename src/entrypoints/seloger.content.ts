/**
 * SeLoger content script.
 * - Listing page: floating badge, and the exact position is remembered for search results.
 * - Search results: a badge on every card. Cards carry no coordinates: we use the position
 *   remembered from the listing page if the user opened it, otherwise the district center
 *   (geocoded by the background script), shown as approximate. A grey "locating" badge is
 *   shown meanwhile; network errors are retried a few times before giving up.
 */
import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { BADGE_TAG, removeBadge, renderCardBadge, renderFloatingBadge } from '@/lib/badge';
import { resolveLocale, type Locale } from '@/lib/i18n';
import {
  districtKey,
  resolveListingLocation,
  retryDelayMs,
  type DistrictPoint,
  type DistrictQuery,
  type RememberedLocation,
} from '@/lib/locate';
import type { LocateDistrictResponse, Message } from '@/lib/messages';
import type { Profile } from '@/lib/profile';
import { scoreListing, type ScoreResult } from '@/lib/scoring';
import { SELOGER_MATCHES, parseSelogerDetail, parseSelogerSearch } from '@/lib/sites/seloger';
import {
  loadProfile,
  loadRememberedLocations,
  rememberListingLocation,
  watchProfile,
  watchRememberedLocations,
} from '@/lib/storage';

type DistrictState =
  | { status: 'pending' }
  | { status: 'found'; point: DistrictPoint }
  | { status: 'not-found' }
  | { status: 'failed' };

const send = (message: Message) => browser.runtime.sendMessage(message);
const openSettings = () => void send({ type: 'open-options' });

const PENDING: ScoreResult = { color: 'none', score: null, reasons: [{ type: 'location-pending' }] };
const UNAVAILABLE: ScoreResult = { color: 'none', score: null, reasons: [{ type: 'location-unavailable' }] };

export default defineContentScript({
  matches: SELOGER_MATCHES,
  runAt: 'document_idle',
  async main() {
    let profile: Profile = await loadProfile();
    let remembered: Record<string, RememberedLocation> = await loadRememberedLocations();
    const districts = new Map<string, DistrictState>();
    const attempts = new Map<string, number>();
    let lastDetailKey = '';

    const locale = (): Locale =>
      resolveLocale(profile.language, [browser.i18n.getUILanguage(), ...navigator.languages]);

    const locate = (key: string, query: DistrictQuery) => {
      districts.set(key, { status: 'pending' });
      send({ type: 'locate-district', query })
        .then((response: LocateDistrictResponse) => {
          if (response?.status === 'found') districts.set(key, { status: 'found', point: response.point });
          else if (response?.status === 'not-found') districts.set(key, { status: 'not-found' });
          else throw new Error('geocoding failed');
        })
        .catch(() => {
          // Network error or background unavailable: retry later, give up after a few tries.
          const attempt = (attempts.get(key) ?? 0) + 1;
          attempts.set(key, attempt);
          const delay = retryDelayMs(attempt);
          if (delay === null) districts.set(key, { status: 'failed' });
          else setTimeout(() => locate(key, query), delay);
        })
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
        const query: DistrictQuery = { district: listing.district, city: listing.city, postalCode: listing.postalCode };
        const key = districtKey(query);
        let state = districts.get(key);
        const known = resolveListingLocation(listing, remembered, null);
        if (!known && !state) {
          locate(key, query);
          state = districts.get(key);
        }

        let result: ScoreResult;
        let renderKey: string;
        if (known) {
          result = scoreListing({ ...listing, location: known }, profile);
          renderKey = JSON.stringify([known, profile]);
        } else if (state?.status === 'found' || state?.status === 'not-found') {
          const location = resolveListingLocation(listing, remembered, state.status === 'found' ? state.point : null);
          result = scoreListing(location ? { ...listing, location } : listing, profile);
          renderKey = JSON.stringify([location ?? null, profile]);
        } else {
          result = state?.status === 'failed' ? UNAVAILABLE : PENDING;
          renderKey = JSON.stringify([state?.status ?? 'pending', profile.language]);
        }
        renderCardBadge(card, listing.id, renderKey, result, locale(), openSettings);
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

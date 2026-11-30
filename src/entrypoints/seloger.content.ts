/**
 * SeLoger content script.
 * - Listing page: floating badge, and the exact position is remembered for search results.
 * - Search results: a badge on every card. Cards carry no coordinates: we use the position
 *   remembered from the listing page if the user opened it, otherwise the district center
 *   (geocoded by the background script), shown as approximate. A grey "locating" badge is
 *   shown meanwhile; network errors are retried a few times before giving up.
 *
 * Lightweight by design: embedded page data is parsed once (until the portal replaces it),
 * DOM changes are filtered (only cards, embedded data, our badges or a new URL count), and the
 * work runs when the browser is idle.
 */
import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { BADGE_TAG, CARD_BADGE_TAG, removeBadge, renderCardBadge, renderFloatingBadge } from '@/lib/badge';
import { resolveLocale, type Locale } from '@/lib/i18n';
import type { Listing } from '@/lib/listing';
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
import { SELOGER_MATCHES, affectsListings, parseSelogerDetail, parseSelogerSearch } from '@/lib/sites/seloger';
import {
  loadDebugFlag,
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

/** "Gros Caillou, Paris 7ème arrondissement, 75007" — what a district estimate is based on. */
const locationLabel = (listing: Listing) =>
  [listing.district, listing.city, listing.postalCode].filter(Boolean).join(', ');

export default defineContentScript({
  matches: SELOGER_MATCHES,
  runAt: 'document_idle',
  async main() {
    let profile: Profile = await loadProfile();
    let remembered: Record<string, RememberedLocation> = await loadRememberedLocations();
    const debug = await loadDebugFlag();
    const districts = new Map<string, DistrictState>();
    const attempts = new Map<string, number>();
    let lastDetailKey = '';
    let lastHref = location.href;
    let updates = 0;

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
        if (lastDetailKey) removeBadge(document);
        lastDetailKey = '';
        return;
      }
      if (listing.location) void rememberListingLocation(listing.id, listing.location);
      // Skip identical re-renders.
      const key = JSON.stringify([listing.id, listing.location, profile]);
      if (key === lastDetailKey && document.querySelector(BADGE_TAG)) return;
      lastDetailKey = key;
      renderFloatingBadge(document, scoreListing(listing, profile), locale(), openSettings);
    };

    const scoreCard = (listing: Listing): { result: ScoreResult; key: string } => {
      const known = resolveListingLocation(listing, remembered, null);
      if (known) {
        return { result: scoreListing({ ...listing, location: known }, profile), key: JSON.stringify([known, profile]) };
      }
      const query: DistrictQuery = { district: listing.district, city: listing.city, postalCode: listing.postalCode };
      const districtId = districtKey(query);
      let state = districts.get(districtId);
      if (!state) {
        locate(districtId, query);
        state = districts.get(districtId);
      }
      if (state?.status === 'found' || state?.status === 'not-found') {
        const location = resolveListingLocation(listing, remembered, state.status === 'found' ? state.point : null);
        const result = scoreListing(location ? { ...listing, location } : listing, profile);
        // Say what the estimate is based on (or that the card had nothing to go on).
        result.reasons.push({ type: 'location-basis', label: locationLabel(listing) });
        return { result, key: JSON.stringify([location ?? null, profile]) };
      }
      const result = state?.status === 'failed' ? UNAVAILABLE : PENDING;
      return { result, key: JSON.stringify([state?.status ?? 'pending', profile.language]) };
    };

    const updateSearch = () => {
      for (const { listing, card } of parseSelogerSearch(document)) {
        const { result, key } = scoreCard(listing);
        renderCardBadge(card, listing.id, key, result, locale(), openSettings);
      }
    };

    const update = () => {
      pending = false;
      lastHref = location.href;
      updateDetail();
      updateSearch();
      if (debug) document.documentElement.dataset.apapartriUpdates = String(++updates);
    };

    // Run when the browser is idle, at most once per burst of changes.
    let pending = false;
    function schedule() {
      if (pending) return;
      pending = true;
      requestIdleCallback(update, { timeout: 1000 });
    }

    update();
    watchProfile((next) => {
      profile = next;
      schedule();
    });
    watchRememberedLocations((next) => {
      remembered = next;
      schedule();
    });
    new MutationObserver((records) => {
      // SeLoger is a single-page app: react to new results / pages, ignore everything else.
      if (location.href !== lastHref || affectsListings(records, [BADGE_TAG, CARD_BADGE_TAG])) schedule();
    }).observe(document.body ?? document.documentElement, { childList: true, subtree: true });
  },
});

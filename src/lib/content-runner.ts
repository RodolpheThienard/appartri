/**
 * Content-script engine shared by every portal: reads listings through a site adapter,
 * locates them, scores them and keeps their badges up to date.
 *
 * - Listing page: floating badge. An exact position is remembered for that portal's search
 *   results; without coordinates (Leboncoin), the listing is placed at its district.
 * - Result cards: a badge on every card. Position remembered from the listing page if the user
 *   opened it, otherwise the district center (geocoded by the background script), shown as
 *   approximate. A grey "locating" badge is shown meanwhile; network errors are retried a few
 *   times before giving up.
 *
 * - Listings the user placed on the map themselves (GEO-04) use that position, whatever the page
 *   says; every badge offers to place (or move) its listing.
 * - With listing criteria only (no place, no area), nothing is geocoded.
 *
 * Lightweight by design: adapters parse embedded data once, DOM changes are filtered (only
 * listing-related nodes, our badges or a new URL count), and the work runs when the browser is idle.
 */
import { browser } from 'wxt/browser';
import { BADGE_TAG, CARD_BADGE_TAG, removeBadge, renderCardBadge, renderFloatingBadge, type BadgeActions } from './badge';
import type { LngLat } from './geo';
import type { Isochrone } from './isochrone';
import { resolveLocale, type Locale } from './i18n';
import type { Listing } from './listing';
import {
  districtKey,
  resolveListingLocation,
  retryDelayMs,
  type DistrictPoint,
  type DistrictQuery,
  type RememberedLocation,
} from './locate';
import type { LocateDistrictResponse, Message, NearestStoreResponse } from './messages';
import type { ListingPlacement } from './placements';
import type { Profile } from './profile';
import { needsLocation, scoreListing, type ScoreResult, type ScoringContext } from './scoring';
import type { SiteAdapter } from './sites/types';
import { lookupKey, type StoreLookup } from './supermarkets';
import {
  loadDebugFlag,
  loadIsochrones,
  loadPlacements,
  loadProfile,
  loadRememberedLocations,
  rememberListingLocation,
  watchIsochrones,
  watchPlacements,
  watchProfile,
  watchRememberedLocations,
} from './storage';

type DistrictState =
  | { status: 'pending' }
  | { status: 'found'; point: DistrictPoint }
  | { status: 'not-found' }
  | { status: 'failed' };

const send = (message: Message) => browser.runtime.sendMessage(message);
const openSettings = () => void send({ type: 'open-options' });

const PENDING: ScoreResult = { color: 'none', score: null, reasons: [{ type: 'location-pending' }] };
/** Grocery stores lookups kept per page (position + rule). */
const MAX_STORE_LOOKUPS = 2000;
const UNAVAILABLE: ScoreResult = { color: 'none', score: null, reasons: [{ type: 'location-unavailable' }] };

/** "Gros Caillou, Paris 7ème arrondissement, 75007" — what a district estimate is based on. */
const locationLabel = (listing: Listing) =>
  [listing.district, listing.city, listing.postalCode].filter(Boolean).join(', ');

export async function runContentScript(site: SiteAdapter): Promise<void> {
  let [profile, remembered, placements, isochrones, debug]: [
    Profile,
    Record<string, RememberedLocation>,
    Record<string, ListingPlacement>,
    Record<string, Isochrone>,
    boolean,
  ] = await Promise.all([loadProfile(), loadRememberedLocations(), loadPlacements(), loadIsochrones(), loadDebugFlag()]);
  let context: ScoringContext = { ...profile, isochrones };
  // Bumped whenever what scores depend on changes: part of every badge's render key.
  let version = 0;
  const districts = new Map<string, DistrictState>();
  const attempts = new Map<string, number>();
  let lastDetailKey = '';
  let lastHref = location.href;
  let updates = 0;

  /** Nearest-store lookups: pending (absent from the map while in flight) or answered. */
  const stores = new Map<string, StoreLookup | 'pending' | 'failed'>();
  const lookupStore = (lngLat: LngLat): { state: StoreLookup | 'pending' | 'failed' | undefined; key: string } => {
    const rule = profile.criteria.supermarket?.value;
    if (!rule) return { state: undefined, key: '' };
    const key = lookupKey(lngLat, rule);
    const state = stores.get(key);
    if (state !== undefined) return { state, key };
    if (stores.size >= MAX_STORE_LOOKUPS) stores.clear();
    stores.set(key, 'pending');
    send({ type: 'nearest-store', lngLat, rule })
      .then((response: NearestStoreResponse) => stores.set(key, response ?? 'failed'))
      .catch(() => stores.set(key, 'failed'))
      .finally(schedule);
    return { state: 'pending', key };
  };

  /** Scores a listing whose position is settled, once its nearby stores are known. */
  const scoreAt = (listing: Listing, baseKey: string): { result: ScoreResult; key: string } => {
    const point = listing.location?.lngLat;
    const { state, key } = point ? lookupStore(point) : { state: undefined, key: '' };
    if (state === 'pending') return { result: PENDING, key: `${baseKey}|stores-pending` };
    const store = state === 'failed' ? undefined : state;
    return { result: scoreListing(listing, context, { store }), key: `${baseKey}|${key}` };
  };

  const locale = (): Locale => resolveLocale(profile.language, [browser.i18n.getUILanguage(), ...navigator.languages]);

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

  /** Score of a listing, locating it through its district when it has no position. */
  const score = (listing: Listing): { result: ScoreResult; key: string; point?: LngLat } => {
    const known = resolveListingLocation(listing, remembered, null, placements);
    // Listing criteria only, or a known position: no geocoding.
    if (known || !needsLocation(profile)) {
      const scored = known ? { ...listing, location: known } : listing;
      return { ...scoreAt(scored, `${version}|${JSON.stringify(known ?? null)}`), point: (known ?? listing.location)?.lngLat };
    }
    const query: DistrictQuery = { district: listing.district, city: listing.city, postalCode: listing.postalCode };
    const districtId = districtKey(query);
    let state = districts.get(districtId);
    if (!state) {
      locate(districtId, query);
      state = districts.get(districtId);
    }
    if (state?.status === 'found' || state?.status === 'not-found') {
      const location = resolveListingLocation(listing, remembered, state.status === 'found' ? state.point : null, placements);
      const scored = scoreAt(location ? { ...listing, location } : listing, `${version}|${JSON.stringify(location ?? null)}`);
      // Say what the estimate is based on (or that the page had nothing to go on).
      if (scored.result !== PENDING) scored.result.reasons.push({ type: 'location-basis', label: locationLabel(listing) });
      return { ...scored, point: location?.lngLat };
    }
    const result = state?.status === 'failed' ? UNAVAILABLE : PENDING;
    return { result, key: `${version}|${state?.status ?? 'pending'}` };
  };

  /** Badge buttons for a listing: settings, placing it on the settings map, its surroundings. */
  const actions = (listing: Listing, point: LngLat | undefined): BadgeActions => {
    const near = resolveListingLocation(listing, remembered, null, placements)?.lngLat;
    const label = [listing.title, locationLabel(listing)].filter(Boolean).join(' · ') || listing.id;
    const target = { id: listing.id, label, ...(listing.url ? { url: listing.url } : {}) };
    return {
      openSettings,
      placed: placements[listing.id] !== undefined,
      placeOnMap: () => void send({ type: 'place-listing', target: { ...target, ...(near ? { near } : {}) } }),
      ...(point ? { showAround: () => void send({ type: 'view-around', target: { ...target, near: point } }) } : {}),
    };
  };

  const updateDetail = () => {
    const listing = site.parseDetail(document);
    if (!listing) {
      if (lastDetailKey) removeBadge(document);
      lastDetailKey = '';
      return;
    }
    if (listing.location) void rememberListingLocation(listing.id, listing.location);
    const { result, key: scoreKey, point } = score(listing);
    // Skip identical re-renders.
    const key = JSON.stringify([listing.id, scoreKey]);
    if (key === lastDetailKey && document.querySelector(BADGE_TAG)) return;
    lastDetailKey = key;
    renderFloatingBadge(document, result, locale(), actions(listing, point));
  };

  const updateCards = () => {
    for (const { listing, card } of site.parseSearch(document)) {
      const { result, key, point } = score(listing);
      renderCardBadge(card, listing.id, key, result, locale(), actions(listing, point));
    }
  };

  const update = () => {
    pending = false;
    lastHref = location.href;
    updateDetail();
    updateCards();
    if (debug) document.documentElement.dataset.appartriUpdates = String(++updates);
  };

  // Run when the browser is idle, at most once per burst of changes.
  let pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    requestIdleCallback(update, { timeout: 1000 });
  }

  // Positions (remembered, placed) are part of each badge's key already: no full re-render.
  const changed = (rescoreAll: boolean) => {
    context = { ...profile, isochrones };
    if (rescoreAll) version++;
    schedule();
  };

  update();
  watchProfile((next) => {
    profile = next;
    changed(true);
  });
  watchRememberedLocations((next) => {
    remembered = next;
    changed(false);
  });
  watchPlacements((next) => {
    placements = next;
    changed(false);
  });
  watchIsochrones((next) => {
    isochrones = next;
    changed(true);
  });
  new MutationObserver((records) => {
    // Portals are single-page apps: react to new results / pages, ignore everything else.
    if (location.href !== lastHref || site.affectsListings(records, [BADGE_TAG, CARD_BADGE_TAG])) schedule();
  }).observe(document.body ?? document.documentElement, { childList: true, subtree: true });
}

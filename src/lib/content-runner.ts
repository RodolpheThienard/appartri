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
import { BADGE_TAG, CARD_BADGE_TAG, removeBadge, renderCardBadges, renderFloatingBadge, arrangeLines, type BadgeActions } from './badge';
import type { LngLat } from './geo';
import type { Isochrone } from './isochrone';
import { resolveLocale, type Locale } from './i18n-core';
import type { Listing } from './listing';
import {
  districtKey,
  resolveListingLocation,
  retryDelayMs,
  type DistrictPoint,
  type DistrictQuery,
  type RememberedLocation,
} from './locate';
import type { DensityAtResponse, EnergyAtResponse, LocateDistrictResponse, LocateStreetResponse, Message, NearestAmenitiesResponse, NearestShopsResponse, NearestStoreResponse, NoiseAtResponse, ShopsSummaryResponse, VibeAtResponse } from './messages';
import { noiseKey, type NoiseLookup } from './noise';
import { vibeKey, type VibeLookup } from './vibe';
import { densityKey, type DensityLookup } from './density';
import { energyKey, type EnergyLookup } from './energy';
import { extractStreetHints, hasHints, type StreetHints, type StreetLookup } from './street';
import { placedByHand, sanitizeFacts, type ListingPlacement } from './placements';
import type { Profile } from './profile';
import { needsLocation, scoreListing, type ScoreResult, type ScoringContext } from './scoring';
import type { SiteAdapter } from './sites/types';
import { amenitiesKey, type AmenitiesLookup } from './amenities';
import { shopsKey, type ShopsLookup, type ShopsSummary } from './shops';
import { lookupKey, type StoreLookup } from './supermarkets';
import {
  loadDebugFlag,
  loadIsochrones,
  loadPlacements,
  loadProfile,
  loadRememberedLocations,
  rememberListingLocation,
  saveListing,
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
/** Lookups around positions (stores, noise, vibe, density) kept per page. */
const MAX_LOOKUPS = 2000;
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

  /**
   * Lookups the background answers around a position (nearest store, noise band, vibe): absent while
   * never asked, 'pending' while in flight, then the answer or 'failed'. Bounded per page.
   */
  type Lookup<T> = T | 'pending' | 'failed';
  const cached = <T,>(cache: Map<string, Lookup<T>>, key: string, request: () => Promise<T | null>): Lookup<T> => {
    const state = cache.get(key);
    if (state !== undefined) return state;
    if (cache.size >= MAX_LOOKUPS) cache.clear();
    cache.set(key, 'pending');
    request()
      .then((response) => cache.set(key, response ?? 'failed'))
      .catch(() => cache.set(key, 'failed'))
      .finally(schedule);
    return 'pending';
  };
  const stores = new Map<string, Lookup<StoreLookup>>();
  const foodShops = new Map<string, Lookup<ShopsLookup>>();
  const places = new Map<string, Lookup<AmenitiesLookup>>();
  const noises = new Map<string, Lookup<NoiseLookup>>();
  const vibes = new Map<string, Lookup<VibeLookup>>();
  const densities = new Map<string, Lookup<DensityLookup>>();
  const summaries = new Map<string, Lookup<ShopsSummary>>();
  const energies = new Map<string, Lookup<EnergyLookup>>();
  const streets = new Map<string, Lookup<StreetLookup>>();
  /** Street and station names of each listing's text (read once per text). */
  const hintsCache = new Map<string, StreetHints | null>();
  const hintsOf = (listing: Listing): StreetHints | null => {
    const text = [listing.title, listing.description].filter(Boolean).join('\n');
    if (!text) return null;
    const key = `${listing.id}|${text.length}`;
    if (!hintsCache.has(key)) {
      if (hintsCache.size >= MAX_LOOKUPS) hintsCache.clear();
      const hints = extractStreetHints(text);
      hintsCache.set(key, hasHints(hints) ? hints : null);
    }
    return hintsCache.get(key) ?? null;
  };

  /**
   * A street or station the listing names, near the portal's estimate (GEO-02): better than a
   * district or area center. 'pending' while the background looks it up.
   */
  const refine = (listing: Listing, location: Listing['location']): Listing['location'] | 'pending' => {
    if (!location?.approximate || (location.source !== 'district' && location.source !== 'area')) return location;
    const hints = hintsOf(listing);
    if (!hints) return location;
    const near = location.lngLat;
    const key = `${JSON.stringify(hints)}|${listing.postalCode ?? ''}|${near[0].toFixed(3)},${near[1].toFixed(3)}`;
    const state = cached(streets, key, () => send({ type: 'locate-street', hints, ...(listing.postalCode ? { postalCode: listing.postalCode } : {}), near }) as Promise<LocateStreetResponse>);
    if (state === 'pending') return 'pending';
    if (state === 'failed' || state.status !== 'found') return location;
    return { lngLat: state.point.lngLat, approximate: true, source: 'street', label: state.point.name };
  };

  /** Scores a listing whose position is settled, once what is around it is known. */
  const scoreAt = (listing: Listing, baseKey: string, detail = false): { result: ScoreResult; key: string } => {
    const point = listing.location?.lngLat;
    const rule = profile.criteria.supermarket?.value;
    const storeKey = point && rule ? lookupKey(point, rule) : '';
    const store = point && rule ? cached(stores, storeKey, () => send({ type: 'nearest-store', lngLat: point, rule }) as Promise<NearestStoreResponse>) : undefined;
    const shopsRule = profile.criteria.shops?.value;
    const foodKey = point && shopsRule ? shopsKey(point, shopsRule) : '';
    const shops = point && shopsRule ? cached(foodShops, foodKey, () => send({ type: 'nearest-shops', lngLat: point, rule: shopsRule }) as Promise<NearestShopsResponse>) : undefined;
    const amenitiesRule = profile.criteria.amenities?.value;
    const placesKey = point && amenitiesRule ? amenitiesKey(point, amenitiesRule) : '';
    const amenities = point && amenitiesRule ? cached(places, placesKey, () => send({ type: 'nearest-amenities', lngLat: point, rule: amenitiesRule }) as Promise<NearestAmenitiesResponse>) : undefined;
    const noiseCriterion = profile.criteria.noise;
    const noise = point && noiseCriterion ? cached(noises, noiseKey(point), () => send({ type: 'noise-at', lngLat: point }) as Promise<NoiseAtResponse>) : undefined;
    const vibe = point && profile.criteria.vibe ? cached(vibes, vibeKey(point), () => send({ type: 'vibe-at', lngLat: point }) as Promise<VibeAtResponse>) : undefined;
    // Information shown whenever the position is known (and something is scored).
    const density = point ? cached(densities, densityKey(point), () => send({ type: 'density-at', lngLat: point }) as Promise<DensityAtResponse>) : undefined;
    // Information line, unless the user never shows it.
    const lines = profile.advanced.lines;
    const wantSummary = point && (lines.nearbyShops !== 'never' || lines.markets !== 'never' || lines.nearbyAmenities !== 'never');
    const summary = wantSummary ? cached(summaries, densityKey(point), () => send({ type: 'shops-summary', lngLat: point }) as Promise<ShopsSummaryResponse>) : undefined;
    // Recorded energy ratings: on the listing page only (one request, not one per result card),
    // where the building is known (exact position).
    const exact = detail && point && listing.location && !listing.location.approximate && lines.energy !== 'never';
    const energy = exact ? cached(energies, energyKey(point), () => send({ type: 'energy-at', lngLat: point }) as Promise<EnergyAtResponse>) : undefined;
    if (store === 'pending' || shops === 'pending' || amenities === 'pending' || noise === 'pending' || vibe === 'pending' || density === 'pending' || summary === 'pending' || energy === 'pending') return { result: PENDING, key: `${baseKey}|nearby-pending` };
    const answer = <T,>(state: Lookup<T> | undefined): T | undefined => (state === 'failed' || state === 'pending' ? undefined : state);
    const found = (state: Lookup<unknown> | undefined) => (state && state !== 'failed' ? JSON.stringify(state) : '');
    const key = `${baseKey}|${storeKey}|${foodKey}|${placesKey}|${found(noise)}|${found(vibe)}|${found(density)}|${found(summary)}|${found(energy)}`;
    return {
      result: scoreListing(listing, context, { store: answer(store), shops: answer(shops), amenities: answer(amenities), noise: answer(noise), vibe: answer(vibe), density: answer(density), shopsSummary: answer(summary), energy: answer(energy) }),
      key,
    };
  };

  const currentLocale = (): Locale => resolveLocale(profile.language, [browser.i18n.getUILanguage(), ...navigator.languages]);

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
  const score = (listing: Listing, detail = false): { result: ScoreResult; key: string; point?: LngLat; location?: Listing['location'] } => {
    const known = resolveListingLocation(listing, remembered, null, placements);
    // Listing criteria only, or a known position: no geocoding.
    if (known || !needsLocation(profile)) {
      const refined = needsLocation(profile) ? refine(listing, known) : known;
      if (refined === 'pending') return { result: PENDING, key: `${version}|street-pending` };
      const scored = refined ? { ...listing, location: refined } : listing;
      return { ...scoreAt(scored, `${version}|${JSON.stringify(refined ?? null)}`, detail), point: (refined ?? listing.location)?.lngLat, location: refined };
    }
    const query: DistrictQuery = { district: listing.district, city: listing.city, postalCode: listing.postalCode };
    const districtId = districtKey(query);
    let state = districts.get(districtId);
    if (!state) {
      locate(districtId, query);
      state = districts.get(districtId);
    }
    if (state?.status === 'found' || state?.status === 'not-found') {
      const location = refine(listing, resolveListingLocation(listing, remembered, state.status === 'found' ? state.point : null, placements));
      if (location === 'pending') return { result: PENDING, key: `${version}|street-pending` };
      const scored = scoreAt(location ? { ...listing, location } : listing, `${version}|${JSON.stringify(location ?? null)}`, detail);
      // Say what the estimate is based on (or that the page had nothing to go on).
      if (scored.result !== PENDING && location?.source !== 'street') scored.result.reasons.push({ type: 'location-basis', label: locationLabel(listing) });
      return { ...scored, point: location?.lngLat, location };
    }
    const result = state?.status === 'failed' ? UNAVAILABLE : PENDING;
    return { result, key: `${version}|${state?.status ?? 'pending'}` };
  };

  /** Badge buttons for a listing: settings, placing it on the settings map, its surroundings. */
  const actions = (listing: Listing, point: LngLat | undefined): BadgeActions => {
    const near = resolveListingLocation(listing, remembered, null, placements)?.lngLat;
    const label = [listing.title, locationLabel(listing)].filter(Boolean).join(' · ') || listing.id;
    const facts = sanitizeFacts({ price: listing.price, surface: listing.surface, rooms: listing.rooms, energyClass: listing.energyClass });
    const target = { id: listing.id, label, ...(listing.url ? { url: listing.url } : {}), ...(facts ? { facts } : {}) };
    // Position given by the portal (an address) or estimated (district…), for a listing saved as is.
    const source = near && resolveListingLocation(listing, remembered, null, placements)?.approximate === false ? 'address' : 'estimate';
    return {
      openSettings,
      placed: placedByHand(placements[listing.id]),
      saved: placements[listing.id] !== undefined,
      openSaved: () => void send({ type: 'open-listings' }),
      ...(point
        ? { save: () => void saveListing(listing.id, { label, ...(listing.url ? { url: listing.url } : {}), ...(facts ? { facts } : {}), lngLat: point, at: Date.now(), source }).then(() => changed(false)) }
        : {}),
      placeOnMap: () => void send({ type: 'place-listing', target: { ...target, ...(near ? { near } : {}) } }),
      ...(point ? { showAround: () => void send({ type: 'view-around', target: { ...target, near: point } }) } : {}),
    };
  };

  const updateDetail = (locale: Locale) => {
    const listing = site.parseDetail(document);
    if (!listing) {
      if (lastDetailKey) removeBadge(document);
      lastDetailKey = '';
      return;
    }
    // The area a portal gives is not remembered over a street the listing names (found before).
    if (listing.location && !(listing.location.source === 'area' && remembered[listing.id]?.source === 'street')) void rememberListingLocation(listing.id, listing.location);
    const { result, key: scoreKey, point, location } = score(listing, true);
    // A street named in the listing: its result cards use it too.
    if (location?.source === 'street') void rememberListingLocation(listing.id, location);
    // Skip identical re-renders.
    const key = JSON.stringify([listing.id, scoreKey, placements[listing.id] !== undefined]);
    if (key === lastDetailKey && document.querySelector(BADGE_TAG)) return;
    lastDetailKey = key;
    renderFloatingBadge(document, arrangeLines(result, profile.advanced.lines), locale, actions(listing, point));
  };

  const updateCards = (locale: Locale) => {
    const badges = site.parseSearch(document).map(({ listing, card }) => {
      const { result, key, point } = score(listing);
      return { card, listingId: listing.id, key: `${key}|${placements[listing.id] !== undefined}`, result: arrangeLines(result, profile.advanced.lines), actions: () => actions(listing, point) };
    });
    renderCardBadges(badges, locale);
  };

  const update = () => {
    pending = false;
    lastHref = location.href;
    const locale = currentLocale();
    updateDetail(locale);
    updateCards(locale);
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
  // The settings map saves its position on every move: that changes no badge, skip it.
  const scoringPart = (p: Profile) => JSON.stringify({ ...p, mapView: null });
  let scored = scoringPart(profile);
  watchProfile((next) => {
    profile = next;
    const part = scoringPart(next);
    if (part === scored) return;
    scored = part;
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
    // An update is already on its way: it will see these changes too.
    if (pending) return;
    // Portals are single-page apps: react to new results / pages, ignore everything else.
    if (location.href !== lastHref || site.affectsListings(records, [BADGE_TAG, CARD_BADGE_TAG])) schedule();
  }).observe(document.body ?? document.documentElement, { childList: true, subtree: true });
}

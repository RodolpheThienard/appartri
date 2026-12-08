/**
 * Saved listings page: the listings placed on the map by hand (GEO-04), each with its link to the
 * portal, a name and an address the user can change (the address moves it), and its score out of
 * 100 with every line of the badge (travel times to the places, areas, criteria, shops…), computed
 * with the current settings. Lookups around each listing are answered by the background script.
 */
import '@/lib/font.css';
import '../options/style.css';
import { browser } from 'wxt/browser';
import { describeReason } from '@/lib/badge';
import { formatNumber, loadLocale, resolveLocale, t, translatePage, type Locale, type MessageKey } from '@/lib/i18n';
import type { Isochrone } from '@/lib/isochrone';
import type { Listing } from '@/lib/listing';
import type { Message } from '@/lib/messages';
import { isForSale } from '@/lib/market';
import { fetchNearby } from '@/lib/nearby';
import { aroundHash, type ListingPlacement } from '@/lib/placements';
import type { Profile } from '@/lib/profile';
import { scoreListing } from '@/lib/scoring';
import { searchAddresses } from '@/lib/search';
import { loadIsochrones, loadPlacements, loadProfile, removePlacement, updatePlacement, watchIsochrones, watchPlacements, watchProfile } from '@/lib/storage';
import { $, el } from '../options/dom';

let profile: Profile;
let placements: Record<string, ListingPlacement> = {};
let isochrones: Record<string, Isochrone> = {};
let locale: Locale = 'en';
const tr = (key: MessageKey, params?: Record<string, string | number>) => t(locale, key, params);
const send = (message: Message) => browser.runtime.sendMessage(message) as Promise<unknown>;

/** The listing as scored: what it said when placed, at the position given. */
function listingOf(id: string, placement: ListingPlacement): Listing {
  return {
    id,
    title: placement.name ?? placement.label,
    ...(placement.url ? { url: placement.url } : {}),
    ...placement.facts,
    // Saved from the badge: the portal's position (an address, or an estimate); else placed by hand.
    location:
      placement.source === undefined
        ? { lngLat: placement.lngLat, approximate: false, source: 'manual' }
        : { lngLat: placement.lngLat, approximate: placement.source === 'estimate', source: placement.source === 'address' ? 'address' : 'district' },
  };
}

function factsText(placement: ListingPlacement): string {
  const f = placement.facts;
  if (!f) return tr('listings.noFacts');
  return [
    f.price !== undefined ? tr('listings.price', { price: formatNumber(locale, f.price, 0) }) : '',
    f.surface !== undefined ? tr('listings.surface', { surface: formatNumber(locale, f.surface, 0) }) : '',
    f.rooms !== undefined ? tr('listings.rooms', { rooms: f.rooms }) : '',
    f.energyClass ? tr('listings.energy', { energy: f.energyClass }) : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Address field: typed text searched (debounced), a result picked moves the listing there. */
function addressField(id: string, placement: ListingPlacement): HTMLElement {
  const input = el('input', { type: 'text', value: placement.address ?? '', placeholder: tr('listings.addressPlaceholder') });
  input.dataset.role = 'address';
  const results = el('ul', { className: 'address-results' });
  let timer = 0;
  let controller: AbortController | null = null;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = window.setTimeout(async () => {
      controller?.abort();
      controller = new AbortController();
      try {
        const found = await searchAddresses(input.value, placement.lngLat, controller.signal);
        results.replaceChildren(
          ...found.map((result) => {
            const item = el('li', {}, el('b', {}, result.name), ` ${result.detail}`);
            item.addEventListener('click', () => {
              results.replaceChildren();
              // An address given: placed by hand from now on.
              void updatePlacement(id, { address: `${result.name}, ${result.detail}`, lngLat: result.lngLat, source: undefined });
            });
            return item;
          }),
        );
      } catch {
        // Aborted or offline: keep the previous results.
      }
    }, 300);
  });
  return el('label', { className: 'field address' }, el('span', {}, tr('listings.address')), input, results);
}

function card(id: string, placement: ListingPlacement): HTMLElement {
  const name = el('input', { type: 'text', value: placement.name ?? placement.label, maxLength: 120 });
  name.dataset.role = 'name';
  name.addEventListener('change', () => {
    const value = name.value.trim();
    void updatePlacement(id, { name: value && value !== placement.label ? value : undefined });
  });

  const score = el('span', { className: 'score-pill', textContent: '…' });
  const details = el('ul', { className: 'details' }, el('li', { className: 'pending' }, tr('listings.scoring')));
  const links = el('div', { className: 'actions' });
  if (placement.url) links.append(el('a', { href: placement.url, target: '_blank', rel: 'noopener noreferrer', textContent: tr('listings.open') }));
  const target = { id, label: placement.name ?? placement.label, ...(placement.url ? { url: placement.url } : {}), near: placement.lngLat };
  links.append(el('a', { href: `options.html${aroundHash(target)}`, textContent: tr('listings.showOnMap') }));
  const remove = el('button', { type: 'button', className: 'danger', textContent: tr('common.delete') });
  remove.addEventListener('click', () => void removePlacement(id));
  links.append(remove);

  const item = el(
    'article',
    { className: 'card saved-listing', dataset: { placementId: id } },
    el('div', { className: 'head' }, el('label', { className: 'field name' }, el('span', {}, tr('listings.name')), name), score),
    el(
      'p',
      { className: 'hint-text' },
      placement.label,
      ' · ',
      tr(placement.source ? 'listings.savedOn' : 'listings.placedOn', { date: new Date(placement.at).toLocaleDateString(locale) }),
      ...(placement.source === 'estimate' ? [' · ', tr('listings.estimated')] : []),
    ),
    el('p', { className: 'facts' }, factsText(placement)),
    addressField(id, placement),
    details,
    links,
  );

  const listing = listingOf(id, placement);
  void fetchNearby(placement.lngLat, profile, send, listing.location?.approximate === false, isForSale(listing)).then((nearby) => {
    const result = scoreListing(listing, { ...profile, isochrones }, nearby);
    score.textContent = result.score === null ? tr('listings.noScore') : tr('badge.score', { score: result.score });
    score.dataset.color = result.color;
    item.dataset.score = String(result.score ?? '');
    details.replaceChildren(...result.reasons.map((reason) => el('li', {}, describeReason(reason, locale))));
  });
  return item;
}

function render(): void {
  const entries = Object.entries(placements).sort(([, a], [, b]) => b.at - a.at);
  const list = $('saved-listings');
  document.body.dataset.listings = String(entries.length);
  list.replaceChildren(...(entries.length ? entries.map(([id, placement]) => card(id, placement)) : [el('p', { className: 'empty' }, tr('listings.empty'))]));
}

async function init(): Promise<void> {
  [profile, placements, isochrones] = await Promise.all([loadProfile(), loadPlacements(), loadIsochrones()]);
  locale = await loadLocale(resolveLocale(profile.language, [browser.i18n.getUILanguage(), ...navigator.languages]));
  translatePage(document, locale);
  for (const element of document.querySelectorAll<HTMLElement>('[data-role="version"]')) element.textContent = `v${browser.runtime.getManifest().version}`;
  render();

  // The settings map saves its position on every move: that changes no score.
  const scoringPart = (p: Profile) => JSON.stringify({ ...p, mapView: null });
  watchProfile(async (next) => {
    const changed = scoringPart(next) !== scoringPart(profile);
    profile = next;
    if (!changed) return;
    const nextLocale = await loadLocale(resolveLocale(next.language, [browser.i18n.getUILanguage(), ...navigator.languages]));
    if (next !== profile) return; // Changed again meanwhile: that newer change redraws.
    locale = nextLocale;
    translatePage(document, locale);
    render();
  });
  // A name or address typed here: no need to redraw (the field would lose focus). A new position,
  // a listing added or removed: scored again.
  const scoredPart = (all: Record<string, ListingPlacement>) => JSON.stringify(Object.entries(all).map(([id, p]) => [id, p.lngLat, p.facts ?? null, p.source ?? null]));
  watchPlacements((next) => {
    const changed = scoredPart(next) !== scoredPart(placements);
    placements = next;
    if (changed) render();
  });
  watchIsochrones((next) => {
    isochrones = next;
    render();
  });
  document.body.dataset.listingsReady = '1';
}

void init();

/**
 * Score badges injected into portal pages, rendered in a shadow root so the portal's CSS
 * cannot break them (and ours cannot leak into the page). Two variants:
 * - floating: one badge pinned to the viewport, on a listing page;
 * - card: a compact badge in the corner of each search result card.
 * Hosts expose `data-color` / `data-score` for tests and debugging.
 */
import { formatNumber, t, type Locale } from './i18n';
import type { Reason, ScoreResult } from './scoring';

export const BADGE_TAG = 'apapartri-badge';
export const CARD_BADGE_TAG = 'apapartri-card-badge';

export function describeReason(reason: Reason, locale: Locale): string {
  switch (reason.type) {
    case 'no-criteria':
      return t(locale, 'badge.noCriteria');
    case 'location-unknown':
      return t(locale, 'badge.locationUnknown');
    case 'location-pending':
      return t(locale, 'badge.locationPending');
    case 'location-unavailable':
      return t(locale, 'badge.locationUnavailable');
    case 'location-basis':
      return reason.label ? t(locale, 'badge.locationBasis', { label: reason.label }) : t(locale, 'badge.noLocationData');
    case 'location-approximate':
      return t(locale, reason.source === 'district' ? 'badge.locationDistrict' : 'badge.locationApproximate');
    case 'zone-inside':
      return t(locale, 'badge.zoneInside', { name: reason.name });
    case 'zone-outside-all':
      return t(locale, 'badge.zoneOutsideAll');
    case 'zone-excluded':
      return t(locale, 'badge.zoneExcluded', { name: reason.name });
    case 'place': {
      const params = {
        name: reason.name,
        distance: formatNumber(locale, reason.distanceKm),
        max: formatNumber(locale, reason.maxDistanceKm),
      };
      const text = t(locale, reason.ok ? 'badge.placeOk' : 'badge.placeTooFar', params);
      return !reason.ok && reason.dealBreaker ? `${text} (${t(locale, 'badge.dealBreaker')})` : text;
    }
  }
}

// Neo-brutalist, always light (it sits on the portal's own page): cream card, ink border,
// hard shadow, colored square for the verdict.
const STYLE = `
:host { all: initial; }
.badge {
  font: 500 13px/1.4 'Space Grotesk', system-ui, sans-serif; color: #141414;
  background: #fbf3e9; border: 2.5px solid #141414; border-radius: 12px;
  box-shadow: 4px 4px 0 #141414; max-width: 340px;
  transition: transform 80ms ease, box-shadow 80ms ease;
}
.badge.floating { position: fixed; top: 88px; right: 16px; z-index: 2147483647; }
.badge.card { position: absolute; top: 10px; left: 10px; z-index: 30; border-radius: 10px; box-shadow: 3px 3px 0 #141414; }
.badge:hover, .badge:focus-within { transform: translate(-1px, -1px); box-shadow: 6px 6px 0 #141414; }
.badge.card:hover, .badge.card:focus-within { z-index: 2147483646; width: 300px; max-width: 80vw; }
.badge:focus { outline: none; }
.head { display: flex; align-items: center; gap: 10px; padding: 8px 12px 8px 8px; cursor: default; user-select: none; }
.card .head { gap: 8px; padding: 5px 9px 5px 5px; }
.dot {
  width: 26px; height: 26px; flex: none; border-radius: 7px;
  background: var(--c); border: 2.5px solid #141414; box-shadow: 2px 2px 0 #141414;
}
.card .dot { width: 20px; height: 20px; border-radius: 6px; box-shadow: none; }
.score { font-weight: 800; font-size: 18px; letter-spacing: -0.02em; }
.card .score { font-size: 15px; }
.brand {
  font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em;
  padding: 1px 7px; border: 2px solid #141414; border-radius: 999px; background: #ffd84d;
}
.card .brand { display: none; }
.card:hover .brand, .card:focus-within .brand { display: inline; }
.details {
  display: none; margin: 0 10px 10px; padding: 8px 10px 8px 26px;
  background: #ffffff; border: 2px solid #141414; border-radius: 8px;
}
.badge:hover .details, .badge:focus-within .details { display: block; }
.details li { margin: 3px 0; }
.settings {
  margin: 0 10px 10px; font: inherit; font-size: 12px; font-weight: 700; color: #141414;
  background: #a28bf5; border: 2px solid #141414; border-radius: 8px; padding: 4px 10px;
  box-shadow: 2px 2px 0 #141414; cursor: pointer;
}
.settings:active { transform: translate(2px, 2px); box-shadow: none; }
.badge:not(:hover):not(:focus-within) .settings { display: none; }
`;

const COLORS: Record<ScoreResult['color'], string> = {
  green: '#43d17a',
  yellow: '#ffd84d',
  red: '#ff6b6b',
  none: '#d9d2c5',
};

type Variant = 'floating' | 'card';

function fillBadge(
  host: HTMLElement,
  variant: Variant,
  result: ScoreResult,
  locale: Locale,
  onOpenSettings: () => void,
): void {
  const doc = host.ownerDocument;
  host.dataset.color = result.color;
  host.dataset.score = result.score === null ? '' : String(result.score);
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });

  const style = doc.createElement('style');
  style.textContent = STYLE;

  const badge = doc.createElement('div');
  badge.className = `badge ${variant}`;
  badge.style.setProperty('--c', COLORS[result.color]);
  badge.tabIndex = 0;
  badge.setAttribute('role', 'status');
  badge.setAttribute('aria-label', t(locale, 'badge.label'));
  badge.lang = locale;

  const head = doc.createElement('div');
  head.className = 'head';
  const dot = doc.createElement('span');
  dot.className = 'dot';
  const score = doc.createElement('span');
  score.className = 'score';
  score.textContent = result.score === null ? '–' : t(locale, 'badge.score', { score: result.score });
  const brand = doc.createElement('span');
  brand.className = 'brand';
  brand.textContent = 'Apapartri';
  head.append(dot, score, brand);

  const details = doc.createElement('ul');
  details.className = 'details';
  for (const reason of result.reasons) {
    const li = doc.createElement('li');
    li.textContent = describeReason(reason, locale);
    details.append(li);
  }

  const settings = doc.createElement('button');
  settings.className = 'settings';
  settings.type = 'button';
  settings.textContent = t(locale, 'badge.openSettings');
  settings.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    onOpenSettings();
  });

  badge.append(head, details, settings);
  root.replaceChildren(style, badge);
}

/** Creates or updates the floating badge of a listing page. Returns the host element. */
export function renderFloatingBadge(
  doc: Document,
  result: ScoreResult,
  locale: Locale,
  onOpenSettings: () => void,
): HTMLElement {
  let host = doc.querySelector<HTMLElement>(BADGE_TAG);
  if (!host) {
    host = doc.createElement(BADGE_TAG);
    doc.documentElement.append(host);
  }
  fillBadge(host, 'floating', result, locale, onOpenSettings);
  return host;
}

export function removeBadge(doc: Document): void {
  doc.querySelector(BADGE_TAG)?.remove();
}

/**
 * Creates or updates the badge of a search result card. `key` identifies what was rendered:
 * nothing is touched when it did not change (the page observer also sees our own updates).
 */
export function renderCardBadge(
  card: HTMLElement,
  listingId: string,
  key: string,
  result: ScoreResult,
  locale: Locale,
  onOpenSettings: () => void,
): HTMLElement {
  let host = card.querySelector<HTMLElement>(`:scope > ${CARD_BADGE_TAG}`);
  if (host?.dataset.key === key) return host;
  if (!host) {
    host = card.ownerDocument.createElement(CARD_BADGE_TAG);
    host.dataset.listingId = listingId;
    // The badge is positioned against the card.
    if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
    card.prepend(host);
  }
  host.dataset.key = key;
  fillBadge(host, 'card', result, locale, onOpenSettings);
  return host;
}

/**
 * Score badge injected into portal pages. Rendered in a shadow root so the portal's CSS
 * cannot break it (and ours cannot leak into the page).
 * The host element exposes `data-color` / `data-score` for tests and debugging.
 */
import { formatNumber, t, type Locale } from './i18n';
import type { Reason, ScoreResult } from './scoring';

export const BADGE_TAG = 'apapartri-badge';

export function describeReason(reason: Reason, locale: Locale): string {
  switch (reason.type) {
    case 'no-criteria':
      return t(locale, 'badge.noCriteria');
    case 'location-unknown':
      return t(locale, 'badge.locationUnknown');
    case 'location-approximate':
      return t(locale, 'badge.locationApproximate');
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

const STYLE = `
:host { all: initial; }
.badge {
  position: fixed; top: 88px; right: 16px; z-index: 2147483647;
  font: 13px/1.35 system-ui, sans-serif; color: #1d1d1f;
  background: #fff; border: 1px solid #d6d6dc; border-radius: 12px;
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.15); max-width: 320px;
}
.head {
  display: flex; align-items: center; gap: 8px; padding: 8px 12px;
  cursor: default; user-select: none;
}
.dot { width: 14px; height: 14px; border-radius: 50%; flex: none; background: var(--c); }
.score { font-weight: 700; font-size: 15px; }
.brand { color: #6b6b70; font-size: 12px; }
.details { display: none; margin: 0; padding: 0 12px 10px 34px; }
.badge:hover .details, .badge:focus-within .details { display: block; }
.details li { margin: 2px 0; }
.settings { margin: 0 12px 10px 34px; font: inherit; font-size: 12px; color: #0b57d0; background: none; border: 0; padding: 0; cursor: pointer; text-decoration: underline; }
.badge:not(:hover):not(:focus-within) .settings { display: none; }
`;

const COLORS: Record<ScoreResult['color'], string> = {
  green: '#1f883d',
  yellow: '#d4a72c',
  red: '#cf222e',
  none: '#8c8c94',
};

/** Creates or updates the floating badge. Returns the host element. */
export function renderFloatingBadge(
  doc: Document,
  result: ScoreResult,
  locale: Locale,
  onOpenSettings: () => void,
): HTMLElement {
  let host = doc.querySelector<HTMLElement>(BADGE_TAG);
  if (!host) {
    host = doc.createElement(BADGE_TAG);
    host.attachShadow({ mode: 'open' });
    doc.documentElement.append(host);
  }
  host.dataset.color = result.color;
  host.dataset.score = result.score === null ? '' : String(result.score);

  const root = host.shadowRoot!;
  const style = doc.createElement('style');
  style.textContent = STYLE;

  const badge = doc.createElement('div');
  badge.className = 'badge';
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
  settings.addEventListener('click', onOpenSettings);

  badge.append(head, details, settings);
  root.replaceChildren(style, badge);
  return host;
}

export function removeBadge(doc: Document): void {
  doc.querySelector(BADGE_TAG)?.remove();
}

/**
 * Score badges injected into portal pages, rendered in a shadow root so the portal's CSS
 * cannot break them (and ours cannot leak into the page). Two variants:
 * - floating: one badge pinned to the viewport, on a listing page;
 * - card: a compact badge in the corner of each search result card.
 * Hosts expose `data-color` / `data-score` for tests and debugging.
 */
import { tb as t, type BadgeKey } from './badge-i18n';
import { formatNumber, type Locale } from './i18n-core';
import type { BadgeLineGroup, LineDisplay } from './advanced';
import type { Reason, ScoreResult } from './scoring';
import { lineMode, lineName, type LineMode, type StationLine } from './stations';
import { lineLogo, LINE_LOGO_STYLE } from './line-logos';
import { maskDays } from './shops';
import { VIBE_EXACT_MAX, VIBE_RADIUS } from './vibe';

export const BADGE_TAG = 'appartri-badge';
export const CARD_BADGE_TAG = 'appartri-card-badge';

const withDealBreaker = (text: string, failed: boolean, dealBreaker: boolean, locale: Locale) =>
  failed && dealBreaker ? `${text} (${t(locale, 'badge.dealBreaker')})` : text;

/** Group of a badge line, for hiding it (advanced settings); null for status lines, always shown. */
export function badgeLineGroup(reason: Reason): BadgeLineGroup | null {
  switch (reason.type) {
    case 'location-manual':
    case 'location-approximate':
    case 'location-basis':
    case 'location-dpe':
      return 'location';
    case 'zone-inside':
    case 'zone-outside-all':
    case 'zone-excluded':
      return 'zones';
    case 'place':
    case 'place-travel':
      return 'places';
    case 'criterion':
    case 'criterion-unknown':
      return 'criteria';
    case 'shop':
      return reason.kind === 'market' ? 'markets' : 'shops';
    case 'amenity':
    case 'amenities-unknown':
      return 'amenities';
    case 'station':
    case 'stations-unknown':
      return 'stations';
    case 'amenities-around':
      return 'nearbyAmenities';
    case 'supermarket':
    case 'supermarket-unknown':
    case 'shops-unknown':
      return 'shops';
    case 'noise':
    case 'noise-unknown':
      return 'noise';
    case 'vibe':
    case 'vibe-unknown':
      return 'vibe';
    case 'shops-around':
    case 'around-unknown':
      return 'nearbyShops';
    case 'market-nearby':
      return 'markets';
    case 'density':
    case 'density-unknown':
      return 'density';
    case 'energy-records':
      return 'energy';
    case 'energy-bill':
    case 'online-unknown':
      return 'criteria';
    // A criterion (SCORE-08) when it has a verdict, else information.
    case 'market':
      return reason.ok === undefined ? 'market' : 'criteria';
    case 'risks':
      return reason.ok === undefined ? 'risks' : 'criteria';
    default:
      return null;
  }
}

/**
 * The result with only the main lines; lines shown "more" moved to `folded` (the badge's "Show
 * all"), lines shown "never" dropped. Status lines are always main. Score and color unchanged.
 */
export function arrangeLines(result: ScoreResult, lines: Partial<Record<BadgeLineGroup, LineDisplay>>): ScoreResult {
  const display = (reason: Reason): LineDisplay => {
    const group = badgeLineGroup(reason);
    return group ? (lines[group] ?? 'main') : 'main';
  };
  const folded = result.reasons.filter((reason) => display(reason) === 'more');
  return { ...result, reasons: result.reasons.filter((reason) => display(reason) === 'main'), ...(folded.length ? { folded } : {}) };
}

/**
 * Rank of a line on a result card: what makes the listing fail first (status lines, areas missed,
 * deal-breakers not met), then criteria not met, then data missing, then the rest.
 */
function cardRank(reason: Reason): number {
  switch (reason.type) {
    case 'no-criteria':
    case 'location-unknown':
    case 'location-pending':
    case 'location-unavailable':
    case 'zone-outside-all':
    case 'zone-excluded':
      return 0;
  }
  if ('ok' in reason && reason.ok === false) return reason.dealBreaker ? 0 : 1;
  if (reason.type.endsWith('-unknown')) return 2;
  return 3;
}

/**
 * A result card keeps its `max` most important lines (in their usual order); the others go behind
 * "Show all", before the lines folded there already. The listing page keeps every line.
 */
export function condenseForCard(result: ScoreResult, max: number): ScoreResult {
  if (result.reasons.length <= max) return result;
  const kept = new Set(
    result.reasons
      .map((reason, i) => ({ rank: cardRank(reason), i }))
      .sort((a, b) => a.rank - b.rank || a.i - b.i)
      .slice(0, max)
      .map(({ i }) => i),
  );
  return {
    ...result,
    reasons: result.reasons.filter((_, i) => kept.has(i)),
    folded: [...result.reasons.filter((_, i) => !kept.has(i)), ...(result.folded ?? [])],
  };
}

/** "Metro 7, 14 · RER A · T3a": the lines, grouped by mode. */
export function linesText(lines: readonly StationLine[], locale: Locale): string {
  const modes: LineMode[] = ['metro', 'rer', 'tram'];
  return modes
    .map((mode) => {
      const names = lines.filter((line) => lineMode(line) === mode).map(lineName);
      if (names.length === 0) return '';
      return mode === 'tram' ? names.join(', ') : `${t(locale, `badge.lineMode.${mode}` as BadgeKey)} ${names.join(', ')}`;
    })
    .filter(Boolean)
    .join(' · ');
}

/** Days a market is held: "Wed, Sat", "every day" (mask: bit 0 Monday … bit 6 Sunday). */
export function marketDaysText(mask: number, locale: Locale): string {
  if ((mask & 127) === 127) return t(locale, 'badge.everyDay');
  return maskDays(mask)
    .map((day) => t(locale, `badge.day.${day}` as BadgeKey))
    .join(', ');
}

/** "market" → "market, Wed, Sat" when its days are known. */
const withDays = (kind: string, days: number | undefined, locale: Locale) => (days ? `${kind}, ${marketDaysText(days, locale)}` : kind);

/** "Energy ratings at 66 Rue de Rivoli: 12 recorded, mostly D (C to F), built before 1948. 42 m²: E (2023), the listing says D." */
function energyText(reason: Extract<Reason, { type: 'energy-records' }>, locale: Locale): string {
  const range = reason.best === reason.worst ? '' : t(locale, 'badge.energyRange', { best: reason.best, worst: reason.worst });
  const meaning = t(locale, `badge.energyMeaning.${reason.usual}` as BadgeKey);
  const parts = [t(locale, 'badge.energyBuilding', { address: reason.address, count: reason.count, usual: reason.usual, meaning, range })];
  // ADEME periods: "avant 1948", "1948-1974", "après 2021".
  const before = /^avant\s+(\d{4})$/i.exec(reason.period ?? '');
  const after = /^apr[eè]s\s+(\d{4})$/i.exec(reason.period ?? '');
  const between = /^(\d{4})\s*-\s*(\d{4})$/.exec(reason.period ?? '');
  if (before) parts.push(t(locale, 'badge.energyBuiltBefore', { year: before[1]! }));
  else if (after) parts.push(t(locale, 'badge.energyBuiltAfter', { year: after[1]! }));
  else if (between) parts.push(t(locale, 'badge.energyBuiltBetween', { from: between[1]!, to: between[2]! }));
  const euros = (n: number) => formatNumber(locale, n, 0);
  if (reason.cost && reason.costPerM2 !== undefined) {
    const surface = formatNumber(locale, reason.cost.surface, reason.cost.surface % 1 ? 1 : 0);
    parts.push(t(locale, 'badge.energyCost', { perM2: euros(reason.costPerM2), total: euros(reason.cost.perYear), surface }));
  } else if (reason.costPerM2 !== undefined) {
    parts.push(t(locale, 'badge.energyCostPerM2', { perM2: euros(reason.costPerM2) }));
  }
  if (reason.match) {
    const surface = formatNumber(locale, reason.match.surface, reason.match.surface % 1 ? 1 : 0);
    parts.push(
      reason.listed
        ? t(locale, 'badge.energyMismatch', { surface, cls: reason.match.cls, year: reason.match.year, listed: reason.listed })
        : t(locale, 'badge.energyMatch', { surface, cls: reason.match.cls, year: reason.match.year }),
    );
    if (reason.match.cost) parts.push(t(locale, 'badge.energyMatchCost', { cost: euros(reason.match.cost) }));
  }
  if (reason.rentalBan) {
    const banned = new Date().getFullYear() >= reason.rentalBan.year;
    parts.push(t(locale, banned ? 'badge.energyRentalBanned' : 'badge.energyRentalBanFrom', { cls: reason.rentalBan.cls, year: reason.rentalBan.year }));
  }
  return parts.join(' ');
}

export function describeReason(reason: Reason, locale: Locale): string {
  switch (reason.type) {
    case 'location-manual':
      return t(locale, 'badge.locationManual');
    case 'place-travel': {
      const params = { name: reason.name, minutes: reason.minutes, mode: t(locale, `badge.mode.${reason.mode}` as BadgeKey) };
      return withDealBreaker(t(locale, reason.ok ? 'badge.travelOk' : 'badge.travelTooFar', params), !reason.ok, reason.dealBreaker, locale);
    }
    case 'criterion': {
      const format = (v: number | string) => (typeof v === 'number' ? formatNumber(locale, v, 0) : v);
      const text = t(locale, `badge.criterion.${reason.key}` as BadgeKey, { actual: format(reason.actual), limit: format(reason.limit) });
      return withDealBreaker(reason.ok ? text : t(locale, 'badge.criterionNotMet', { text }), !reason.ok, reason.dealBreaker, locale);
    }
    case 'supermarket': {
      if (!reason.store) {
        return withDealBreaker(t(locale, 'badge.supermarketNone', { limit: reason.limit }), true, reason.dealBreaker, locale);
      }
      const { name, size, price, minutes } = reason.store;
      const kind = [t(locale, `badge.storeSize.${size}` as BadgeKey), price ? t(locale, `badge.storePrice.${price}` as BadgeKey) : '']
        .filter(Boolean)
        .join(', ');
      const params = { name: name || t(locale, `badge.storeSize.${size}` as BadgeKey), kind, minutes, limit: reason.limit };
      return withDealBreaker(t(locale, reason.ok ? 'badge.supermarketOk' : 'badge.supermarketTooFar', params), !reason.ok, reason.dealBreaker, locale);
    }
    case 'supermarket-unknown':
      return t(locale, 'badge.supermarketUnknown');
    case 'shop': {
      const kind = withDays(t(locale, `badge.shopKind.${reason.kind}` as BadgeKey), reason.shop?.days, locale);
      if (!reason.shop) return withDealBreaker(t(locale, 'badge.shopNone', { kind, limit: reason.limit }), true, reason.dealBreaker, locale);
      const params = { kind, name: reason.shop.name || kind, minutes: reason.shop.minutes, limit: reason.limit };
      return withDealBreaker(t(locale, reason.ok ? 'badge.shopOk' : 'badge.shopTooFar', params), !reason.ok, reason.dealBreaker, locale);
    }
    case 'shops-unknown':
      return t(locale, 'badge.shopsUnknown');
    case 'amenity': {
      const kind = t(locale, `badge.amenityKind.${reason.kind}` as BadgeKey);
      if (!reason.place) return withDealBreaker(t(locale, 'badge.amenityNone', { kind, limit: reason.limit }), true, reason.dealBreaker, locale);
      const params = { kind, name: reason.place.name || kind, minutes: reason.place.minutes, limit: reason.limit };
      return withDealBreaker(t(locale, reason.ok ? 'badge.shopOk' : 'badge.shopTooFar', params), !reason.ok, reason.dealBreaker, locale);
    }
    case 'amenities-unknown':
      return t(locale, 'badge.amenitiesUnknown');
    case 'station': {
      if (!reason.station) return withDealBreaker(t(locale, 'badge.stationNone', { limit: reason.limit }), true, reason.dealBreaker, locale);
      const params = { lines: linesText(reason.station.lines, locale), name: reason.station.name, minutes: reason.station.minutes, limit: reason.limit };
      return withDealBreaker(t(locale, reason.ok ? 'badge.stationOk' : 'badge.stationTooFar', params), !reason.ok, reason.dealBreaker, locale);
    }
    case 'stations-unknown':
      return t(locale, 'badge.stationsUnknown');
    case 'amenities-around':
      return t(locale, 'badge.amenitiesAroundInfo', {
        list: reason.items.map((item) => t(locale, 'badge.shopsAroundItem', { kind: t(locale, `badge.amenityKind.${item.kind}` as BadgeKey), minutes: item.minutes })).join(', '),
      });
    case 'noise': {
      const band = reason.level < 55 ? t(locale, 'badge.noiseQuiet') : t(locale, 'badge.noiseBand', { from: reason.level, to: reason.level + 5 });
      const params = { band: reason.air ? `${band} ${t(locale, 'badge.noiseAir')}` : band, limit: reason.limit + 5 };
      const text = withDealBreaker(t(locale, reason.ok ? 'badge.noiseOk' : 'badge.noiseTooLoud', params), !reason.ok, reason.dealBreaker, locale);
      if (reason.night === undefined) return text;
      const night = reason.night < 50 ? t(locale, 'badge.noiseNightQuiet') : t(locale, 'badge.noiseBand', { from: reason.night, to: reason.night + 5 });
      return `${text}, ${t(locale, 'badge.noiseNight', { band: night })}`;
    }
    case 'noise-unknown':
      return t(locale, 'badge.noiseUnknown');
    case 'vibe': {
      const count = (n: number, kind: 'Bars' | 'Food') => {
        if (n === 0) return t(locale, `badge.vibe${kind}0` as BadgeKey);
        if (n === 1) return t(locale, `badge.vibe${kind}1` as BadgeKey);
        return t(locale, `badge.vibe${kind}` as BadgeKey, { n: n > VIBE_EXACT_MAX ? `${n}+` : n });
      };
      const counts = t(locale, 'badge.vibe', {
        vibe: t(locale, `badge.vibeTitle.${reason.vibe}` as BadgeKey),
        bars: count(reason.bars, 'Bars'),
        food: count(reason.food, 'Food'),
        radius: VIBE_RADIUS,
      });
      const late = reason.late > VIBE_EXACT_MAX ? `${reason.late}+` : reason.late;
      const text = reason.late > 0 ? t(locale, 'badge.vibeLate', { text: counts, late }) : counts;
      const shown = reason.ok ? text : t(locale, 'badge.vibeWanted', { text, wanted: t(locale, `badge.vibeName.${reason.wanted}` as BadgeKey) });
      return withDealBreaker(shown, !reason.ok, reason.dealBreaker, locale);
    }
    case 'vibe-unknown':
      return t(locale, 'badge.vibeUnknown');
    case 'shops-around':
      return t(locale, 'badge.shopsAroundInfo', {
        list: reason.items.map((item) => t(locale, 'badge.shopsAroundItem', { kind: t(locale, `badge.shopKind.${item.kind}` as BadgeKey), minutes: item.minutes })).join(', '),
      });
    case 'market-nearby': {
      const name = reason.name || t(locale, 'badge.shopKind.market');
      return reason.days
        ? t(locale, 'badge.marketNearbyDays', { name, days: marketDaysText(reason.days, locale), minutes: reason.minutes })
        : t(locale, 'badge.marketNearby', { name, minutes: reason.minutes });
    }
    case 'around-unknown':
      return t(locale, 'badge.aroundUnknown');
    case 'density-unknown':
      return t(locale, 'badge.densityUnknown');
    case 'density':
      return t(locale, 'badge.density', {
        density: formatNumber(locale, Math.round(reason.perKm2 / 100) * 100, 0),
        level: t(locale, `badge.densityLevel.${reason.level}` as BadgeKey),
      });
    case 'criterion-unknown':
      return t(locale, 'badge.criterionUnknown', { name: t(locale, `badge.criterionName.${reason.key}` as BadgeKey) });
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
      if (reason.source === 'street') return reason.street ? t(locale, 'badge.locationStreet', { street: reason.street }) : t(locale, 'badge.locationApproximate');
      return t(locale, reason.source === 'district' ? 'badge.locationDistrict' : 'badge.locationApproximate');
    case 'energy-records':
      return energyText(reason, locale);
    case 'location-dpe':
      return t(locale, reason.exact ? 'badge.locationDpeExact' : 'badge.locationDpe', { address: reason.address });
    case 'market': {
      const money = (n: number) => formatNumber(locale, n, 0);
      const base = t(locale, reason.similar ? 'badge.marketSimilar' : 'badge.market', {
        since: reason.since,
        count: reason.count,
        median: money(reason.median),
        low: money(reason.low),
        high: money(reason.high),
      });
      if (reason.perM2 === undefined || reason.gap === undefined) return base;
      const gap =
        Math.abs(reason.gap) < 3
          ? t(locale, 'badge.marketInLine')
          : t(locale, reason.gap > 0 ? 'badge.marketAbove' : 'badge.marketBelow', { gap: Math.abs(reason.gap) });
      const text = `${base} ${t(locale, 'badge.marketListing', { perM2: money(reason.perM2), gap })}`;
      if (reason.ok === undefined) return text;
      const verdict = t(locale, reason.ok ? 'badge.marketWithin' : 'badge.marketOver', { limit: reason.limit ?? 0 });
      return withDealBreaker(`${text} ${verdict}`, !reason.ok, reason.dealBreaker === true, locale);
    }
    case 'energy-bill': {
      const params = { bill: formatNumber(locale, reason.bill, 0), limit: formatNumber(locale, reason.limit, 0) };
      const text = t(locale, reason.own ? 'badge.energyBillOwn' : 'badge.energyBill', params);
      return withDealBreaker(reason.ok ? text : t(locale, 'badge.criterionNotMet', { text }), !reason.ok, reason.dealBreaker, locale);
    }
    case 'online-unknown':
      return t(locale, `badge.onlineUnknown.${reason.why}` as BadgeKey, { name: t(locale, `badge.criterionName.${reason.key}` as BadgeKey) });
    case 'risks': {
      const intro = t(locale, reason.approximate ? 'badge.risksAround' : 'badge.risksAt');
      const verdict = (text: string) =>
        reason.ok === undefined ? text : withDealBreaker(reason.ok ? text : t(locale, 'badge.criterionNotMet', { text }), !reason.ok, reason.dealBreaker === true, locale);
      if (reason.risks.length === 0) return verdict(`${intro} ${t(locale, 'badge.risksNone')}`);
      const list = reason.risks
        .map(([kind, level]) => {
          const name = t(locale, `badge.risk.${kind}` as BadgeKey);
          return level === 'known' ? name : `${name} (${t(locale, `badge.riskLevel.${level}` as BadgeKey)})`;
        })
        .join(', ');
      return reason.ok === undefined ? `${intro} ${list}.` : verdict(`${intro} ${list}`);
    }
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
      return withDealBreaker(t(locale, reason.ok ? 'badge.placeOk' : 'badge.placeTooFar', params), !reason.ok, reason.dealBreaker, locale);
    }
  }
}

// Neo-brutalist, always light (it sits on the portal's own page): cream card, ink border,
// hard shadow, colored square for the verdict.
/** A line of the badge; a station is shown with its lines' logos ("[7][14] Pyramides: 4 min…"). */
function reasonItem(doc: Document, reason: Reason, locale: Locale): HTMLLIElement {
  const li = doc.createElement('li');
  if (reason.type === 'station' && reason.station) {
    const params = { name: reason.station.name, minutes: reason.station.minutes, limit: reason.limit };
    const text = withDealBreaker(t(locale, reason.ok ? 'badge.stationAt' : 'badge.stationAtTooFar', params), !reason.ok, reason.dealBreaker, locale);
    const logos = doc.createElement('span');
    logos.className = 'line-logos';
    logos.setAttribute('aria-label', linesText(reason.station.lines, locale));
    logos.append(...reason.station.lines.map((line) => lineLogo(doc, line)));
    li.append(logos, ' ', text);
    return li;
  }
  li.textContent = describeReason(reason, locale);
  return li;
}

const STYLE = `
:host { all: initial; }
.badge {
  font: 500 13px/1.4 'Space Grotesk', ui-sans-serif, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', 'DejaVu Sans', sans-serif; color: #141414;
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
.card .details { max-height: 230px; overflow-y: auto; overscroll-behavior: contain; }
.details li { margin: 3px 0; }
.details li.more { display: none; color: #4a4640; }
.expanded .details li.more { display: list-item; }
.details li.toggle { list-style: none; margin: 6px 0 0 -16px; }
.unfold {
  font: inherit; font-size: 12px; font-weight: 700; color: #141414; background: none; border: none; padding: 0;
  text-decoration: underline; text-underline-offset: 2px; cursor: pointer;
}
.settings {
  margin: 0 10px 10px; font: inherit; font-size: 12px; font-weight: 700; color: #141414;
  background: #a28bf5; border: 2px solid #141414; border-radius: 8px; padding: 4px 10px;
  box-shadow: 2px 2px 0 #141414; cursor: pointer;
}
.settings:active { transform: translate(2px, 2px); box-shadow: none; }
.badge:not(:hover):not(:focus-within) .actions { display: none; }
.actions { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 10px 10px; }
.actions .settings { margin: 0; }
.settings.place { background: #3cc8b4; }
.settings.around { background: #ffb8b8; }
.line-logos { display: inline-flex; gap: 2px; vertical-align: -4px; }
.line-logos .line-logo { min-width: 17px; height: 17px; font-size: 10px; }
.line-logos .line-logo.tram { min-width: 22px; padding: 0 4px; }
.line-logos .line-logo small { font-size: 6px; margin-top: 2px; }
${LINE_LOGO_STYLE}
`;

const COLORS: Record<ScoreResult['color'], string> = {
  green: '#43d17a',
  yellow: '#ffd84d',
  red: '#ff6b6b',
  none: '#d9d2c5',
};

type Variant = 'floating' | 'card';

/** Badge buttons: open the settings, and place the listing on the map (when it can be). */
export interface BadgeActions {
  openSettings: () => void;
  placeOnMap?: () => void;
  /** The listing was already placed by the user: the button says "move". */
  placed?: boolean;
  /** Opens the settings map around the listing, with the shops nearby (needs a position). */
  showAround?: () => void;
  /** Saves the listing (saved listings page); needs a position. */
  save?: () => void;
  /** Already saved: the button says so and opens the saved listings page. */
  saved?: boolean;
  openSaved?: () => void;
}

function fillBadge(host: HTMLElement, variant: Variant, result: ScoreResult, locale: Locale, actions: BadgeActions): void {
  const doc = host.ownerDocument;
  host.dataset.color = result.color;
  host.dataset.score = result.score === null ? '' : String(result.score);
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });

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
  brand.textContent = 'Appartri';
  head.append(dot, score, brand);

  const details = doc.createElement('ul');
  details.className = 'details';
  for (const reason of result.reasons) details.append(reasonItem(doc, reason, locale));
  // Lines folded away in the advanced settings: one click shows them (remembered on this badge).
  const folded = result.folded ?? [];
  if (folded.length > 0) {
    for (const reason of folded) {
      const li = reasonItem(doc, reason, locale);
      li.className = 'more';
      details.append(li);
    }
    const toggle = doc.createElement('li');
    toggle.className = 'toggle';
    const unfold = doc.createElement('button');
    unfold.type = 'button';
    unfold.className = 'unfold';
    const label = () => {
      const expanded = host.dataset.expanded === '1';
      badge.classList.toggle('expanded', expanded);
      unfold.textContent = expanded ? t(locale, 'badge.showLess') : t(locale, 'badge.showAll', { n: folded.length });
      unfold.setAttribute('aria-expanded', String(expanded));
    };
    unfold.addEventListener('click', (event) => {
      // Cards are links: do not open the listing.
      event.preventDefault();
      event.stopPropagation();
      host.dataset.expanded = host.dataset.expanded === '1' ? '0' : '1';
      label();
    });
    toggle.append(unfold);
    details.append(toggle);
    label();
  }

  const button = (className: string, key: BadgeKey, onClick: () => void) => {
    const element = doc.createElement('button');
    element.className = className;
    element.type = 'button';
    element.textContent = t(locale, key);
    element.addEventListener('click', (event) => {
      // Cards are links: do not open the listing.
      event.preventDefault();
      event.stopPropagation();
      onClick();
    });
    return element;
  };
  const buttons = doc.createElement('div');
  buttons.className = 'actions';
  if (actions.saved && actions.openSaved) buttons.append(button('settings save saved', 'badge.saved', actions.openSaved));
  else if (actions.save) buttons.append(button('settings save', 'badge.save', actions.save));
  buttons.append(button('settings', 'badge.openSettings', actions.openSettings));
  if (actions.placeOnMap) {
    buttons.append(button('settings place', actions.placed ? 'badge.moveOnMap' : 'badge.placeOnMap', actions.placeOnMap));
  }
  if (actions.showAround) buttons.append(button('settings around', 'badge.shopsAround', actions.showAround));

  badge.append(head, details, buttons);
  // Updates swap the badge only: the style sheet is parsed once per host.
  // A host left by an earlier version of the extension (reloaded without reloading the page)
  // keeps that version's style sheet: replace it.
  const previous = root.querySelector('.badge');
  const style = root.querySelector('style');
  if (previous && style?.textContent === STYLE) previous.replaceWith(badge);
  else {
    const sheet = doc.createElement('style');
    sheet.textContent = STYLE;
    root.replaceChildren(sheet, badge);
  }
}

/** Creates or updates the floating badge of a listing page. Returns the host element. */
export function renderFloatingBadge(
  doc: Document,
  result: ScoreResult,
  locale: Locale,
  actions: BadgeActions,
): HTMLElement {
  let host = doc.querySelector<HTMLElement>(BADGE_TAG);
  if (!host) {
    host = doc.createElement(BADGE_TAG);
    doc.documentElement.append(host);
  }
  fillBadge(host, 'floating', result, locale, actions);
  return host;
}

export function removeBadge(doc: Document): void {
  doc.querySelector(BADGE_TAG)?.remove();
}

/** A result card's badge: `key` identifies what is rendered (unchanged key: nothing is touched). */
export interface CardBadge {
  card: HTMLElement;
  listingId: string;
  key: string;
  result: ScoreResult;
  /** Built only for the badges that are (re)drawn. */
  actions: () => BadgeActions;
}

/**
 * Creates or updates the badges of search result cards. Badges whose key did not change are left
 * alone (the page observer also sees our own updates). Layout is read for every new card first,
 * then the DOM is written: one style computation per pass instead of one per card.
 */
export function renderCardBadges(badges: readonly CardBadge[], locale: Locale): void {
  const changed = badges
    .map((badge) => ({ badge, host: badge.card.querySelector<HTMLElement>(`:scope > ${CARD_BADGE_TAG}`) }))
    .filter(({ badge, host }) => host?.dataset.key !== badge.key);
  const unpositioned = changed.map(({ badge, host }) => !host && getComputedStyle(badge.card).position === 'static');
  changed.forEach(({ badge, host }, i) => {
    const { card } = badge;
    if (!host) {
      host = card.ownerDocument.createElement(CARD_BADGE_TAG);
      host.dataset.listingId = badge.listingId;
      // The badge is positioned against the card.
      if (unpositioned[i]) card.style.position = 'relative';
      card.prepend(host);
    }
    host.dataset.key = badge.key;
    fillBadge(host, 'card', badge.result, locale, badge.actions());
  });
}

/**
 * "My criteria" section (MAP-06): limits on the listing itself (price, price per m², surface,
 * rooms, energy class), and, in the "Shops nearby" section, a grocery store within walking
 * distance (DATA-21) and food shops (DATA-20), and in the "Neighborhood" section noise (DATA-05) and vibe (DATA-18); each one optional, weighted and possibly a deal-breaker.
 * Saved to the profile on every change; content scripts re-score live.
 */
import { formatDecimal, parseDecimal, t, type Locale, type MessageKey } from '@/lib/i18n';
import {
  CRITERION_DEFAULTS,
  CRITERION_KEYS,
  CRITERION_LIMITS,
  ENERGY_CLASSES,
  ONLINE_CRITERION_DEFAULTS,
  ONLINE_CRITERION_LIMITS,
  RISK_LIMITS,
  type Criterion,
  type RiskLimit,
  type CriterionKey,
  type EnergyClass,
  type ListingCriteria,
} from '@/lib/profile';
import { DEFAULT_MAX_NOISE, NOISE_LEVELS } from '@/lib/noise';
import { DEFAULT_VIBE, VIBES, type Vibe } from '@/lib/vibe';
import { AMENITIES, DEFAULT_AMENITIES_RULE, MAX_AMENITY_MINUTES, type AmenitiesRule } from '@/lib/amenities';
import type { CityId } from '@/lib/cities';
import { MAX_STATION_MINUTES, defaultStationsRule, lineMode, lineName, stationLinesOf, type LineMode, type StationsRule } from '@/lib/stations';
import { lineLogo, LINE_LOGO_STYLE } from '@/lib/line-logos';
import { DEFAULT_SHOPS_RULE, FOOD_SHOPS, MAX_SHOP_MINUTES, type ShopsRule } from '@/lib/shops';
import { saveCriteria } from '@/lib/storage';
import {
  DEFAULT_SUPERMARKET_RULE,
  MAX_SUPERMARKET_MINUTES,
  PRICE_LEVELS,
  STORE_SIZES,
  type SupermarketRule,
} from '@/lib/supermarkets';
import { $, clamp, el, weightSelect } from './dom';

export class CriteriaEditor {
  constructor(
    private criteria: ListingCriteria,
    private locale: Locale,
    private city: CityId | null = 'paris',
  ) {
    this.render();
  }

  setLocale(locale: Locale): void {
    this.locale = locale;
    this.render();
  }

  private update(
    key: CriterionKey | 'supermarket' | 'shops' | 'amenities' | 'stations' | 'noise' | 'vibe' | 'marketGap' | 'risks' | 'energyBill',
    criterion: Criterion<number | EnergyClass | SupermarketRule | ShopsRule | AmenitiesRule | StationsRule | Vibe | RiskLimit> | undefined,
  ): void {
    const next: Record<string, unknown> = { ...this.criteria };
    if (criterion) next[key] = criterion;
    else delete next[key];
    this.criteria = next as ListingCriteria;
    void saveCriteria(this.criteria);
  }

  private render(): void {
    const tr = (key: MessageKey) => t(this.locale, key);
    $('criteria-list').replaceChildren(
      ...CRITERION_KEYS.map((key) => this.renderCriterion(key, tr)),
      this.renderOnlineNumber('marketGap', tr),
      this.renderRisks(tr),
      this.renderOnlineNumber('energyBill', tr),
    );
    // Shown in the "Shops nearby" section.
    $('shops-list').replaceChildren(this.renderSupermarket(tr), this.renderShops(tr));
    // Shown in the "Neighborhood" section.
    $('neighborhood-list').replaceChildren(this.renderStations(tr), this.renderNoise(tr), this.renderVibe(tr), this.renderAmenities(tr));
  }

  private renderNoise(tr: (key: MessageKey) => string): HTMLElement {
    const current = this.criteria.noise;
    const card = el('div', { className: `card criterion${current ? '' : ' off'}`, dataset: { criterion: 'noise' } });
    const enabled = el('input', { type: 'checkbox', checked: current !== undefined });
    enabled.addEventListener('change', () => {
      this.update('noise', enabled.checked ? { value: DEFAULT_MAX_NOISE, dealBreaker: false, weight: 2 } : undefined);
      this.render();
    });
    card.append(el('label', { className: 'full check' }, enabled, tr('options.criteria.noise')));
    if (!current) return card;
    const save = () => this.update('noise', { ...current });

    // Bands: "55–60 dB" … "75 dB and more"; the value is the band's lower bound.
    const max = el('select');
    max.dataset.role = 'value';
    for (const level of NOISE_LEVELS) {
      const label = level === NOISE_LEVELS[NOISE_LEVELS.length - 1] ? `≥ ${level} dB` : `${level}–${level + 5} dB`;
      max.append(el('option', { value: String(level), textContent: label, selected: current.value === level }));
    }
    max.addEventListener('change', () => {
      current.value = Number(max.value);
      save();
    });
    card.append(
      el('label', {}, tr('options.criteria.noiseMax'), max),
      ...this.weighting(current, save, tr),
      el('p', { className: 'full hint-text', textContent: tr('options.criteria.noiseHint') }),
    );
    return card;
  }

  private renderVibe(tr: (key: MessageKey) => string): HTMLElement {
    const current = this.criteria.vibe;
    const card = el('div', { className: `card criterion${current ? '' : ' off'}`, dataset: { criterion: 'vibe' } });
    const enabled = el('input', { type: 'checkbox', checked: current !== undefined });
    enabled.addEventListener('change', () => {
      this.update('vibe', enabled.checked ? { value: DEFAULT_VIBE, dealBreaker: false, weight: 2 } : undefined);
      this.render();
    });
    card.append(el('label', { className: 'full check' }, enabled, tr('options.criteria.vibe')));
    if (!current) return card;
    const save = () => this.update('vibe', { ...current });

    const wanted = el('select');
    wanted.dataset.role = 'value';
    for (const vibe of VIBES) {
      wanted.append(el('option', { value: vibe, textContent: tr(`options.neighborhood.vibe.${vibe}` as MessageKey), selected: current.value === vibe }));
    }
    wanted.addEventListener('change', () => {
      current.value = wanted.value as Vibe;
      save();
    });
    card.append(
      el('label', {}, tr('options.criteria.vibeWanted'), wanted),
      ...this.weighting(current, save, tr),
      el('p', { className: 'full hint-text', textContent: tr('options.criteria.vibeHint') }),
    );
    return card;
  }

  /** Price against the sales nearby (max % above) or energy bill (max € a year): checked on the listing page (SCORE-08). */
  private renderOnlineNumber(key: 'marketGap' | 'energyBill', tr: (key: MessageKey) => string): HTMLElement {
    const current = this.criteria[key];
    const card = el('div', { className: `card criterion${current ? '' : ' off'}`, dataset: { criterion: key } });
    const enabled = el('input', { type: 'checkbox', checked: current !== undefined });
    enabled.addEventListener('change', () => {
      this.update(key, enabled.checked ? { value: ONLINE_CRITERION_DEFAULTS[key], dealBreaker: false, weight: 2 } : undefined);
      this.render();
    });
    card.append(el('label', { className: 'full check' }, enabled, tr(`options.criteria.${key}` as MessageKey)));
    if (!current) return card;
    const save = () => this.update(key, { ...current });
    const [min, max] = ONLINE_CRITERION_LIMITS[key];
    const input = el('input', { type: 'text', inputMode: 'numeric', value: String(current.value) });
    input.dataset.role = 'value';
    input.setAttribute('aria-label', tr(`options.criteria.${key}` as MessageKey));
    input.addEventListener('change', () => {
      current.value = Math.round(clamp(parseDecimal(input.value) ?? current.value, min, max));
      input.value = String(current.value);
      save();
    });
    card.append(
      el('label', {}, tr('options.criteria.value'), input),
      ...this.weighting(current, save, tr),
      el('p', { className: 'full hint-text', textContent: tr(`options.criteria.${key}Hint` as MessageKey) }),
    );
    return card;
  }

  private renderRisks(tr: (key: MessageKey) => string): HTMLElement {
    const current = this.criteria.risks;
    const card = el('div', { className: `card criterion${current ? '' : ' off'}`, dataset: { criterion: 'risks' } });
    const enabled = el('input', { type: 'checkbox', checked: current !== undefined });
    enabled.addEventListener('change', () => {
      this.update('risks', enabled.checked ? { value: ONLINE_CRITERION_DEFAULTS.risks, dealBreaker: false, weight: 2 } : undefined);
      this.render();
    });
    card.append(el('label', { className: 'full check' }, enabled, tr('options.criteria.risks')));
    if (!current) return card;
    const save = () => this.update('risks', { ...current });
    const refused = el('select');
    refused.dataset.role = 'value';
    for (const limit of RISK_LIMITS) {
      refused.append(el('option', { value: limit, textContent: tr(`options.criteria.risksLimit.${limit}` as MessageKey), selected: current.value === limit }));
    }
    refused.addEventListener('change', () => {
      current.value = refused.value as RiskLimit;
      save();
    });
    card.append(
      el('label', {}, tr('options.criteria.risksRefused'), refused),
      ...this.weighting(current, save, tr),
      el('p', { className: 'full hint-text', textContent: tr('options.criteria.risksHint') }),
    );
    return card;
  }

  /** Common controls: importance and deal-breaker. */
  private weighting(current: Criterion<unknown>, save: () => void, tr: (key: MessageKey) => string): HTMLElement[] {
    const weight = weightSelect(current.weight, [tr('options.places.weightLow'), tr('options.places.weightMedium'), tr('options.places.weightHigh')]);
    weight.addEventListener('change', () => {
      current.weight = Number(weight.value) as Criterion['weight'];
      save();
    });
    const dealBreaker = el('input', { type: 'checkbox', checked: current.dealBreaker });
    dealBreaker.addEventListener('change', () => {
      current.dealBreaker = dealBreaker.checked;
      save();
    });
    return [
      el('label', {}, tr('options.places.weight'), weight),
      el('div', { className: 'actions' }, el('label', { className: 'check' }, dealBreaker, tr('options.places.dealBreaker'))),
    ];
  }

  private renderSupermarket(tr: (key: MessageKey) => string): HTMLElement {
    const current = this.criteria.supermarket;
    const card = el('div', { className: `card criterion${current ? '' : ' off'}`, dataset: { criterion: 'supermarket' } });
    const enabled = el('input', { type: 'checkbox', checked: current !== undefined });
    enabled.addEventListener('change', () => {
      const value = { ...DEFAULT_SUPERMARKET_RULE, prices: [...DEFAULT_SUPERMARKET_RULE.prices] };
      this.update('supermarket', enabled.checked ? { value, dealBreaker: false, weight: 2 } : undefined);
      this.render();
    });
    card.append(el('label', { className: 'full check' }, enabled, tr('options.criteria.supermarket')));
    if (!current) return card;
    const save = () => this.update('supermarket', { ...current, value: { ...current.value, prices: [...current.value.prices] } });

    const minutes = el('input', { type: 'text', inputMode: 'numeric', value: String(current.value.minutes) });
    minutes.dataset.role = 'minutes';
    minutes.addEventListener('change', () => {
      const typed = parseDecimal(minutes.value);
      current.value.minutes = Math.round(clamp(typed ?? current.value.minutes, 1, MAX_SUPERMARKET_MINUTES));
      minutes.value = String(current.value.minutes);
      save();
    });

    const size = el('select');
    size.dataset.role = 'size';
    for (const option of STORE_SIZES) {
      size.append(el('option', { value: option, textContent: tr(`badge.storeSize.${option}` as MessageKey), selected: current.value.size === option }));
    }
    size.addEventListener('change', () => {
      current.value.size = size.value as SupermarketRule['size'];
      save();
    });

    // Price ranges: at least one stays checked.
    const prices = el('div', { className: 'full prices' });
    const boxes = PRICE_LEVELS.map((level) => {
      const box = el('input', { type: 'checkbox', checked: current.value.prices.includes(level), value: level });
      box.dataset.price = level;
      box.addEventListener('change', () => {
        const next = PRICE_LEVELS.filter((l) => boxes.find((b) => b.value === l)?.checked);
        if (next.length === 0) {
          box.checked = true;
          return;
        }
        current.value.prices = next;
        save();
      });
      prices.append(el('label', { className: 'check' }, box, tr(`badge.storePrice.${level}` as MessageKey)));
      return box;
    });

    card.append(
      el('label', {}, tr('options.criteria.supermarketMinutes'), minutes),
      el('label', {}, tr('options.criteria.supermarketSize'), size),
      el('span', { className: 'full field-label', textContent: tr('options.criteria.supermarketPrices') }),
      prices,
      ...this.weighting(current, save, tr),
      el('p', { className: 'full hint-text', textContent: tr('options.criteria.supermarketHint') }),
    );
    return card;
  }

  private renderShops(tr: (key: MessageKey) => string): HTMLElement {
    const current = this.criteria.shops;
    const card = el('div', { className: `card criterion${current ? '' : ' off'}`, dataset: { criterion: 'shops' } });
    const enabled = el('input', { type: 'checkbox', checked: current !== undefined });
    enabled.addEventListener('change', () => {
      const value = { ...DEFAULT_SHOPS_RULE, kinds: [...DEFAULT_SHOPS_RULE.kinds] };
      this.update('shops', enabled.checked ? { value, dealBreaker: false, weight: 2 } : undefined);
      this.render();
    });
    card.append(el('label', { className: 'full check' }, enabled, tr('options.criteria.shops')));
    if (!current) return card;
    const save = () => this.update('shops', { ...current, value: { ...current.value, kinds: [...current.value.kinds] } });

    const minutes = el('input', { type: 'text', inputMode: 'numeric', value: String(current.value.minutes) });
    minutes.dataset.role = 'minutes';
    minutes.addEventListener('change', () => {
      const typed = parseDecimal(minutes.value);
      current.value.minutes = Math.round(clamp(typed ?? current.value.minutes, 1, MAX_SHOP_MINUTES));
      minutes.value = String(current.value.minutes);
      save();
    });

    // Kinds: at least one stays checked.
    const kinds = el('div', { className: 'full prices' });
    const boxes = FOOD_SHOPS.map((shop) => {
      const box = el('input', { type: 'checkbox', checked: current.value.kinds.includes(shop), value: shop });
      box.dataset.shop = shop;
      box.addEventListener('change', () => {
        const next = FOOD_SHOPS.filter((s) => boxes.find((b) => b.value === s)?.checked);
        if (next.length === 0) {
          box.checked = true;
          return;
        }
        current.value.kinds = next;
        save();
      });
      kinds.append(el('label', { className: 'check' }, box, tr(`badge.shopKind.${shop}` as MessageKey)));
      return box;
    });

    card.append(
      el('label', {}, tr('options.criteria.supermarketMinutes'), minutes),
      el('span', { className: 'full field-label', textContent: tr('options.criteria.shopsKinds') }),
      kinds,
      ...this.weighting(current, save, tr),
      el('p', { className: 'full hint-text', textContent: tr('options.criteria.shopsHint') }),
    );
    return card;
  }

  private renderStations(tr: (key: MessageKey) => string): HTMLElement {
    if (!document.getElementById('line-logo-style')) document.head.append(el('style', { id: 'line-logo-style', textContent: LINE_LOGO_STYLE }));
    const current = this.criteria.stations;
    const card = el('div', { className: `card criterion${current ? '' : ' off'}`, dataset: { criterion: 'stations' } });
    const enabled = el('input', { type: 'checkbox', checked: current !== undefined });
    enabled.addEventListener('change', () => {
      const value = defaultStationsRule(this.city);
      this.update('stations', enabled.checked ? { value, dealBreaker: false, weight: 2 } : undefined);
      this.render();
    });
    card.append(el('label', { className: 'full check' }, enabled, tr('options.criteria.stations')));
    if (!current) return card;
    const save = () => this.update('stations', { ...current, value: { ...current.value, lines: [...current.value.lines] } });

    const minutes = el('input', { type: 'text', inputMode: 'numeric', value: String(current.value.minutes) });
    minutes.dataset.role = 'minutes';
    minutes.addEventListener('change', () => {
      const typed = parseDecimal(minutes.value);
      current.value.minutes = Math.round(clamp(typed ?? current.value.minutes, 1, MAX_STATION_MINUTES));
      minutes.value = String(current.value.minutes);
      save();
    });

    // The city's lines by mode; at least one stays checked.
    const cityLines = stationLinesOf(this.city);
    const boxes = cityLines.map((line) => {
      const box = el('input', { type: 'checkbox', checked: current.value.lines.includes(line), value: line });
      box.dataset.line = line;
      box.addEventListener('change', () => {
        const next = cityLines.filter((l) => boxes.find((b) => b.value === l)?.checked);
        if (next.length === 0) {
          box.checked = true;
          return;
        }
        current.value.lines = next;
        save();
      });
      return box;
    });
    const modes = (['metro', 'rer', 'tram'] as LineMode[]).filter((mode) => cityLines.some((line) => lineMode(line) === mode));
    const groups = modes.map((mode) =>
      el(
        'div',
        { className: 'full line-group', dataset: { mode } },
        el('span', { className: 'field-label', textContent: tr(`options.criteria.lineMode.${mode}` as MessageKey) }),
        el(
          'div',
          { className: 'line-boxes' },
          ...cityLines.map((line, i) =>
            lineMode(line) === mode ? el('label', { className: `line-check ${mode}`, title: lineName(line) }, boxes[i]!, lineLogo(document, line)) : null,
          ).filter((label): label is HTMLLabelElement => label !== null),
        ),
      ),
    );

    card.append(
      el('label', {}, tr('options.criteria.supermarketMinutes'), minutes),
      el('span', { className: 'full field-label', textContent: tr('options.criteria.stationsLines') }),
      ...groups,
      ...this.weighting(current, save, tr),
      el('p', { className: 'full hint-text', textContent: tr('options.criteria.stationsHint') }),
    );
    return card;
  }

  private renderAmenities(tr: (key: MessageKey) => string): HTMLElement {
    const current = this.criteria.amenities;
    const card = el('div', { className: `card criterion${current ? '' : ' off'}`, dataset: { criterion: 'amenities' } });
    const enabled = el('input', { type: 'checkbox', checked: current !== undefined });
    enabled.addEventListener('change', () => {
      const value = { ...DEFAULT_AMENITIES_RULE, kinds: [...DEFAULT_AMENITIES_RULE.kinds] };
      this.update('amenities', enabled.checked ? { value, dealBreaker: false, weight: 2 } : undefined);
      this.render();
    });
    card.append(el('label', { className: 'full check' }, enabled, tr('options.criteria.amenities')));
    if (!current) return card;
    const save = () => this.update('amenities', { ...current, value: { ...current.value, kinds: [...current.value.kinds] } });

    const minutes = el('input', { type: 'text', inputMode: 'numeric', value: String(current.value.minutes) });
    minutes.dataset.role = 'minutes';
    minutes.addEventListener('change', () => {
      const typed = parseDecimal(minutes.value);
      current.value.minutes = Math.round(clamp(typed ?? current.value.minutes, 1, MAX_AMENITY_MINUTES));
      minutes.value = String(current.value.minutes);
      save();
    });

    // Kinds: at least one stays checked.
    const kinds = el('div', { className: 'full prices' });
    const boxes = AMENITIES.map((shop) => {
      const box = el('input', { type: 'checkbox', checked: current.value.kinds.includes(shop), value: shop });
      box.dataset.amenity = shop;
      box.addEventListener('change', () => {
        const next = AMENITIES.filter((s) => boxes.find((b) => b.value === s)?.checked);
        if (next.length === 0) {
          box.checked = true;
          return;
        }
        current.value.kinds = next;
        save();
      });
      kinds.append(el('label', { className: 'check' }, box, tr(`badge.amenityKind.${shop}` as MessageKey)));
      return box;
    });

    card.append(
      el('label', {}, tr('options.criteria.supermarketMinutes'), minutes),
      el('span', { className: 'full field-label', textContent: tr('options.criteria.shopsKinds') }),
      kinds,
      ...this.weighting(current, save, tr),
      el('p', { className: 'full hint-text', textContent: tr('options.criteria.amenitiesHint') }),
    );
    return card;
  }

  private renderCriterion(key: CriterionKey, tr: (key: MessageKey) => string): HTMLElement {
    const current = this.criteria[key] as Criterion<number | EnergyClass> | undefined;
    const card = el('div', { className: `card criterion${current ? '' : ' off'}`, dataset: { criterion: key } });

    const enabled = el('input', { type: 'checkbox', checked: current !== undefined });
    enabled.addEventListener('change', () => {
      this.update(key, enabled.checked ? { value: CRITERION_DEFAULTS[key], dealBreaker: false, weight: 2 } : undefined);
      this.render();
    });
    card.append(el('label', { className: 'full check' }, enabled, tr(`options.criteria.${key}` as MessageKey)));
    if (!current) return card;

    let value: HTMLInputElement | HTMLSelectElement;
    if (key === 'energyClass') {
      value = el('select');
      for (const letter of ENERGY_CLASSES) value.append(el('option', { value: letter, textContent: letter, selected: current.value === letter }));
      value.addEventListener('change', () => {
        current.value = value.value as EnergyClass;
        this.update(key, { ...current });
      });
    } else {
      const [min, max] = CRITERION_LIMITS[key];
      const input = el('input', { type: 'text', inputMode: 'decimal', value: formatDecimal(this.locale, current.value as number) });
      input.addEventListener('change', () => {
        const typed = parseDecimal(input.value);
        const next = clamp(typed ?? (current.value as number), min, max);
        const rounded = key === 'minRooms' ? Math.round(next) : next;
        input.value = formatDecimal(this.locale, rounded);
        current.value = rounded;
        this.update(key, { ...current });
      });
      value = input;
    }
    value.dataset.role = 'value';
    value.setAttribute('aria-label', tr(`options.criteria.${key}` as MessageKey));

    card.append(el('label', {}, tr('options.criteria.value'), value), ...this.weighting(current, () => this.update(key, { ...current }), tr));
    return card;
  }
}

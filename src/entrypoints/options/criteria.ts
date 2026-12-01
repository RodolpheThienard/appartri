/**
 * "My criteria" section (MAP-06): limits on the listing itself (price, price per m², surface,
 * rooms, energy class), each one optional, weighted and possibly a deal-breaker.
 * Saved to the profile on every change; content scripts re-score live.
 */
import { formatDecimal, parseDecimal, t, type Locale, type MessageKey } from '@/lib/i18n';
import {
  CRITERION_DEFAULTS,
  CRITERION_KEYS,
  CRITERION_LIMITS,
  ENERGY_CLASSES,
  type Criterion,
  type CriterionKey,
  type EnergyClass,
  type ListingCriteria,
} from '@/lib/profile';
import { saveCriteria } from '@/lib/storage';
import { $, clamp, el, weightSelect } from './dom';

export class CriteriaEditor {
  constructor(
    private criteria: ListingCriteria,
    private locale: Locale,
  ) {
    this.render();
  }

  setLocale(locale: Locale): void {
    this.locale = locale;
    this.render();
  }

  private update(key: CriterionKey, criterion: Criterion<number | EnergyClass> | undefined): void {
    const next: Record<string, unknown> = { ...this.criteria };
    if (criterion) next[key] = criterion;
    else delete next[key];
    this.criteria = next as ListingCriteria;
    void saveCriteria(this.criteria);
  }

  private render(): void {
    const tr = (key: MessageKey) => t(this.locale, key);
    $('criteria-list').replaceChildren(...CRITERION_KEYS.map((key) => this.renderCriterion(key, tr)));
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

    const weight = weightSelect(current.weight, [tr('options.places.weightLow'), tr('options.places.weightMedium'), tr('options.places.weightHigh')]);
    weight.addEventListener('change', () => {
      current.weight = Number(weight.value) as Criterion['weight'];
      this.update(key, { ...current });
    });

    const dealBreaker = el('input', { type: 'checkbox', checked: current.dealBreaker });
    dealBreaker.addEventListener('change', () => {
      current.dealBreaker = dealBreaker.checked;
      this.update(key, { ...current });
    });

    card.append(
      el('label', {}, tr('options.criteria.value'), value),
      el('label', {}, tr('options.places.weight'), weight),
      el('div', { className: 'actions' }, el('label', { className: 'check' }, dealBreaker, tr('options.places.dealBreaker'))),
    );
    return card;
  }
}

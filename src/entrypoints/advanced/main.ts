/**
 * Advanced settings page: values that tune the scoring and the badges (src/lib/advanced.ts), with
 * a warning, a reset to the defaults, and how the 100 points of the score are shared.
 * Saved to the profile on every change; content scripts and the settings map follow live.
 */
import '@/lib/font.css';
import '../options/style.css';
import { browser } from 'wxt/browser';
import { BADGE_LINE_GROUPS, LINE_DISPLAYS, defaultAdvanced, MAX_BIKE_KMH, MAX_CARD_LINES, MAX_WEIGHT_POINTS, MIN_BIKE_KMH, sanitizeAdvanced, weightShares, type AdvancedSettings } from '@/lib/advanced';
import { DENSITY_LEVELS } from '@/lib/density';
import { loadLocale, resolveLocale, t, translatePage, type Locale, type MessageKey } from '@/lib/i18n';
import type { Profile } from '@/lib/profile';
import { eraseEverything, loadProfile, saveAdvanced, watchProfile } from '@/lib/storage';
import type { VibeScale } from '@/lib/vibe';
import { $, confirmInline, el } from '../options/dom';
import { initBackup } from './backup';

let profile: Profile;
let locale: Locale = 'en';
const tr = (key: MessageKey, params?: Record<string, string | number>) => t(locale, key, params);

/** Saves the settings being edited, sanitized (out-of-range values are brought back in range). */
function save(): void {
  profile = { ...profile, advanced: sanitizeAdvanced(pending) };
  void saveAdvanced(profile.advanced);
  renderShares();
}

/** A number field showing `value`; `write` puts a new value in the settings being edited. */
function numberField(label: string, value: number, attrs: { min: number; max: number; step: number; id: string }, write: (value: number) => void) {
  const input = el('input', { type: 'number', value: String(value), min: String(attrs.min), max: String(attrs.max), step: String(attrs.step), id: attrs.id });
  input.addEventListener('change', () => {
    const number = Number(input.value);
    if (input.value.trim() === '' || !Number.isFinite(number)) return;
    write(number);
    save();
    // Show the values kept (clamped, levels kept in order).
    render();
  });
  return el('label', { className: 'field' }, el('span', {}, label), input);
}

function renderWeights(): void {
  const levels: [MessageKey, number][] = [
    ['options.places.weightLow', 0],
    ['options.places.weightMedium', 1],
    ['options.places.weightHigh', 2],
  ];
  $('weight-fields').replaceChildren(
    ...levels.map(([key, i]) =>
      numberField(tr(key), profile.advanced.weights[i]!, { min: 0, max: MAX_WEIGHT_POINTS, step: 0.5, id: `weight-${i + 1}` }, (value) => {
        pending.weights[i] = value;
      }),
    ),
  );
}

function renderShares(): void {
  const levelNames = ['options.places.weightLow', 'options.places.weightMedium', 'options.places.weightHigh'] as const;
  const levelName = (level: 1 | 2 | 3) => tr(levelNames[level - 1]!);
  const shares = weightShares(profile);
  $('weight-shares').replaceChildren(
    ...(shares.length === 0
      ? [el('tr', {}, el('td', { colSpan: 3, className: 'empty', textContent: tr('advanced.weights.none') }))]
      : shares.map((share) =>
          el(
            'tr',
            { dataset: { share: share.name } },
            el('td', { textContent: share.kind === 'place' ? share.name : criterionName(share.name) }),
            el('td', { textContent: levelName(share.level) }),
            el('td', { textContent: `${share.points} / 100` }),
          ),
        )),
  );
}

function criterionName(key: string): string {
  const names: Record<string, MessageKey> = {
    maxPrice: 'badge.criterionName.maxPrice',
    maxPricePerM2: 'badge.criterionName.maxPricePerM2',
    minSurface: 'badge.criterionName.minSurface',
    minRooms: 'badge.criterionName.minRooms',
    energyClass: 'badge.criterionName.energyClass',
    supermarket: 'options.criteria.supermarket',
    shops: 'options.criteria.shops',
    amenities: 'options.criteria.amenities',
    stations: 'options.criteria.stations',
    noise: 'options.criteria.noise',
    vibe: 'options.criteria.vibe',
    marketGap: 'badge.criterionName.marketGap',
    risks: 'badge.criterionName.risks',
    energyBill: 'badge.criterionName.energyBill',
  };
  return names[key] ? tr(names[key]!) : key;
}

function renderLines(): void {
  $('line-fields').replaceChildren(
    ...BADGE_LINE_GROUPS.map((group) => {
      // Always shown / behind "Show all" / never.
      const select = el('select');
      select.dataset.line = group;
      for (const display of LINE_DISPLAYS) {
        select.append(el('option', { value: display, textContent: tr(`advanced.lines.display.${display}` as MessageKey), selected: profile.advanced.lines[group] === display }));
      }
      select.addEventListener('change', () => {
        pending.lines[group] = select.value as (typeof LINE_DISPLAYS)[number];
        save();
        select.closest('.line-choice')!.setAttribute('data-display', select.value);
      });
      return el('label', { className: 'line-choice', dataset: { display: profile.advanced.lines[group] } }, el('span', {}, tr(`advanced.lines.${group}` as MessageKey)), select);
    }),
  );
}

function renderCardLines(): void {
  $('card-lines-field').replaceChildren(
    numberField(tr('advanced.cardLines'), profile.advanced.cardLines, { min: 1, max: MAX_CARD_LINES, step: 1, id: 'card-lines' }, (value) => {
      pending.cardLines = value;
    }),
  );
}

function renderTravel(): void {
  $('bike-fields').replaceChildren(
    numberField(tr('advanced.travel.bikeKmh'), profile.advanced.bikeKmh, { min: MIN_BIKE_KMH, max: MAX_BIKE_KMH, step: 0.5, id: 'bike-kmh' }, (value) => {
      pending.bikeKmh = value;
    }),
  );
}

function renderVibe(): void {
  const fields: [keyof VibeScale, number, number][] = [
    ['barPoints', 10, 0.5],
    ['foodPoints', 10, 0.5],
    ['latePoints', 10, 0.5],
    ['calmMax', 500, 1],
    ['livelyMin', 1000, 1],
  ];
  $('vibe-fields').replaceChildren(
    ...fields.map(([key, max, step]) =>
      numberField(tr(`advanced.vibe.${key}` as MessageKey), profile.advanced.vibe[key], { min: 0, max, step, id: `vibe-${key}` }, (value) => {
        pending.vibe[key] = value;
      }),
    ),
  );
}

function renderDensity(): void {
  const levels = DENSITY_LEVELS.filter((level) => level !== 'sparse');
  $('density-fields').replaceChildren(
    ...levels.map((level) =>
      numberField(
        tr('advanced.density.from', { level: tr(`badge.densityLevel.${level}` as MessageKey) }),
        profile.advanced.density[level],
        { min: 1, max: 200_000, step: 100, id: `density-${level}` },
        (value) => {
          pending.density[level] = value;
        },
      ),
    ),
  );
}

/**
 * Settings being edited: fields write into it, `update` saves a sanitized copy. Reset after each
 * render from the saved settings.
 */
let pending: AdvancedSettings = defaultAdvanced();

function render(): void {
  pending = structuredClone(profile.advanced);
  renderWeights();
  renderShares();
  renderLines();
  renderCardLines();
  renderTravel();
  renderVibe();
  renderDensity();
}

async function init(): Promise<void> {
  profile = await loadProfile();
  locale = await loadLocale(resolveLocale(profile.language, [browser.i18n.getUILanguage(), ...navigator.languages]));
  translatePage(document, locale);
  const version = browser.runtime.getManifest().version;
  for (const element of document.querySelectorAll<HTMLElement>('[data-role="version"]')) element.textContent = `v${version}`;
  render();
  initBackup(() => locale);

  $('reset-advanced').addEventListener('click', async () => {
    if (!(await confirmInline($('reset-advanced'), tr('advanced.resetConfirm'), tr('common.confirm'), tr('common.cancel')))) return;
    profile = { ...profile, advanced: defaultAdvanced() };
    void saveAdvanced(profile.advanced);
    render();
    $('reset-status').textContent = tr('advanced.resetDone');
  });

  $('reset-all').addEventListener('click', async () => {
    if (!(await confirmInline($('reset-all'), tr('advanced.resetAllConfirm'), tr('advanced.resetAllYes'), tr('common.cancel')))) return;
    await eraseEverything();
    // The settings page, as on first run (it asks for the city).
    location.href = browser.runtime.getURL('/options.html');
  });

  // Places and criteria edited on the settings page meanwhile: the shares follow.
  watchProfile((next) => {
    const changedHere = JSON.stringify(next.advanced) === JSON.stringify(profile.advanced);
    profile = next;
    if (changedHere) renderShares();
    else render();
    document.body.dataset.advancedSaved = String(Date.now());
  });
  document.body.dataset.advancedReady = '1';
}

void init();

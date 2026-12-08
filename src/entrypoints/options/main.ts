import '@/lib/font.css';
import './style.css';
import { browser } from 'wxt/browser';
import {
  LANGUAGE_NAMES,
  LOCALE_CODES,
  isLanguagePreference,
  loadLocale,
  resolveLocale,
  t,
  translatePage,
  type LanguagePreference,
  type Locale,
} from '@/lib/i18n';
import { loadProfile, saveLanguage } from '@/lib/storage';
import { initGuide } from './guide';
import { initFeedback } from './feedback';
import { initCity, type CityChoice } from './city';
import { initDataStatus, type DataStatus } from './data-status';
import { packOf, setPagePack } from '@/lib/data-pack';
import { CriteriaEditor } from './criteria';
import { showMapError } from './dom';
import type { MapViews } from './map-app';
import { initSections } from './sections';

// The map and its views (MapLibre, ~1 MB) start loading now: the browser parses them off the main
// thread while the side panel below is set up, so the settings are usable before the map is.
const mapApp = import('./map-app');

let criteria: CriteriaEditor | null = null;
let cityChoice: CityChoice | null = null;
let dataStatus: DataStatus | null = null;
let mapViews: MapViews | null = null;
let currentLocale: Locale = 'en';

function browserLanguages(): string[] {
  return [browser.i18n.getUILanguage(), ...navigator.languages];
}

/** Latest language asked for: a slower load of an earlier choice does not win. */
let languageAsked = 0;

async function applyLanguage(preference: LanguagePreference): Promise<Locale> {
  const asked = ++languageAsked;
  const locale = await loadLocale(resolveLocale(preference, browserLanguages()));
  if (asked !== languageAsked) return currentLocale;
  currentLocale = locale;
  translatePage(document, locale);
  renderLanguageSelect(preference, locale);
  cityChoice?.setLocale(locale);
  dataStatus?.setLocale(locale);
  criteria?.setLocale(locale);
  mapViews?.setLocale(locale);
  return locale;
}

function renderLanguageSelect(preference: LanguagePreference, locale: Locale): void {
  const select = document.getElementById('language-select') as HTMLSelectElement | null;
  if (!select) return;
  const choices: [LanguagePreference, string][] = [
    ['auto', t(locale, 'options.languageAuto')],
    ...LOCALE_CODES.map((code): [Locale, string] => [code, LANGUAGE_NAMES[code]]),
  ];
  select.replaceChildren(
    ...choices.map(([value, label]) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      option.lang = value === 'auto' ? locale : value;
      return option;
    }),
  );
  select.value = preference;
}

function initLanguageSelect(): void {
  const select = document.getElementById('language-select') as HTMLSelectElement | null;
  select?.addEventListener('change', () => {
    if (!isLanguagePreference(select.value)) return;
    void applyLanguage(select.value);
    void saveLanguage(select.value);
  });
}

async function init(): Promise<void> {
  const profile = await loadProfile();
  initLanguageSelect();
  const locale = await applyLanguage(profile.language);
  cityChoice = initCity(profile, locale);
  setPagePack(packOf(profile.city));
  dataStatus = initDataStatus(profile.city, locale);
  void initGuide(profile);
  void initSections(() => currentLocale);
  initFeedback(() => currentLocale);

  criteria = new CriteriaEditor(profile.criteria, locale, profile.city);
  try {
    const { startMap } = await mapApp;
    // Read again: the language or the criteria may have changed while the map was loading.
    mapViews = startMap(await loadProfile(), currentLocale);
  } catch (error) {
    const container = document.getElementById('map');
    if (container) showMapError(container, currentLocale, error);
  }
}

void init();

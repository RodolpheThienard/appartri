import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import { Map, NavigationControl, ScaleControl, setWorkerUrl } from 'maplibre-gl';
// The worker is served from the extension: the MV3 CSP forbids blob: workers.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { browser } from 'wxt/browser';
import {
  LANGUAGE_NAMES,
  LOCALES,
  isLanguagePreference,
  resolveLocale,
  t,
  translatePage,
  type LanguagePreference,
  type Locale,
} from '@/lib/i18n';
import { baseStyle } from '@/lib/map-style';
import type { MapView } from '@/lib/profile';
import { loadProfile, saveLanguage, saveMapView } from '@/lib/storage';

setWorkerUrl(workerUrl);

function browserLanguages(): string[] {
  return [browser.i18n.getUILanguage(), ...navigator.languages];
}

function applyLanguage(preference: LanguagePreference): Locale {
  const locale = resolveLocale(preference, browserLanguages());
  translatePage(document, locale);
  renderLanguageSelect(preference, locale);
  return locale;
}

function renderLanguageSelect(preference: LanguagePreference, locale: Locale): void {
  const select = document.getElementById('language-select') as HTMLSelectElement | null;
  if (!select) return;
  const choices: [LanguagePreference, string][] = [
    ['auto', t(locale, 'options.languageAuto')],
    ...(Object.keys(LOCALES) as Locale[]).map((code): [Locale, string] => [code, LANGUAGE_NAMES[code]]),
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
    applyLanguage(select.value);
    void saveLanguage(select.value);
  });
}

function initMap(container: HTMLElement, view: MapView, locale: Locale): void {
  let map: Map;
  try {
    map = new Map({ container, style: baseStyle, center: view.center, zoom: view.zoom });
  } catch (error) {
    const message = document.createElement('p');
    message.className = 'map-error';
    message.dataset.i18n = 'options.mapError';
    message.textContent = t(locale, 'options.mapError');
    container.replaceChildren(message);
    document.body.dataset.mapState = 'error';
    document.body.dataset.mapError = String(error);
    console.error(error);
    return;
  }

  map.addControl(new NavigationControl(), 'top-right');
  map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-left');

  map.on('moveend', () => {
    const { lng, lat } = map.getCenter();
    void saveMapView({ center: [lng, lat], zoom: map.getZoom() });
  });
  // Markers read by the E2E tests.
  map.once('load', () => {
    document.body.dataset.mapZoom = map.getZoom().toFixed(3);
    document.body.dataset.mapState = 'ready';
  });
}

async function init(): Promise<void> {
  const profile = await loadProfile();
  initLanguageSelect();
  const locale = applyLanguage(profile.language);

  const container = document.getElementById('map');
  if (!container) return;
  initMap(container, profile.mapView, locale);
}

void init();

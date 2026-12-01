import '@fontsource-variable/space-grotesk';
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
import { parseAroundHash, parsePlacementHash } from '@/lib/placements';
import type { MapView } from '@/lib/profile';
import { SITE_ORIGINS } from '@/lib/sites';
import { loadProfile, saveLanguage, saveMapView, watchProfile } from '@/lib/storage';
import { initBackup } from './backup';
import { initFeedback } from './feedback';
import { CriteriaEditor } from './criteria';
import { Editor } from './editor';
import { PlacementsView } from './placements';
import { initSections } from './sections';
import { densityLayer, noiseLayer, setAdvanced, vibeLayer, type GradientLayer } from './gradient-layers';
import { MapFocus } from './map-focus';
import { StoresView } from './stores';

setWorkerUrl(workerUrl);

let editor: Editor | null = null;
let criteria: CriteriaEditor | null = null;
let placements: PlacementsView | null = null;
let stores: StoresView | null = null;
let gradients: GradientLayer[] = [];
let currentLocale: Locale = 'en';

function browserLanguages(): string[] {
  return [browser.i18n.getUILanguage(), ...navigator.languages];
}

function applyLanguage(preference: LanguagePreference): Locale {
  const locale = resolveLocale(preference, browserLanguages());
  currentLocale = locale;
  translatePage(document, locale);
  renderLanguageSelect(preference, locale);
  editor?.setLocale(locale);
  criteria?.setLocale(locale);
  placements?.setLocale(locale);
  stores?.setLocale(locale);
  for (const layer of gradients) layer.setLocale(locale);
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

/** Shows a banner until the user lets the extension read the portals (optional on Firefox MV3). */
async function initPermissionBanner(): Promise<void> {
  const banner = document.getElementById('permission-banner');
  const button = document.getElementById('grant-permission');
  if (!banner || !button) return;
  const refresh = async () => {
    const granted = await browser.permissions.contains({ origins: SITE_ORIGINS });
    banner.hidden = granted;
    document.body.dataset.sitePermission = granted ? 'granted' : 'missing';
  };
  // permissions.request must run directly in the click handler (user gesture).
  button.addEventListener('click', () => {
    void browser.permissions.request({ origins: SITE_ORIGINS }).then(refresh);
  });
  browser.permissions.onAdded.addListener(() => void refresh());
  browser.permissions.onRemoved.addListener(() => void refresh());
  await refresh();
}

function initMap(container: HTMLElement, view: MapView, locale: Locale): Map | null {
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
    return null;
  }

  map.addControl(new NavigationControl(), 'top-right');
  map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-left');

  map.on('moveend', () => {
    const { lng, lat } = map.getCenter();
    void saveMapView({ center: [lng, lat], zoom: map.getZoom() });
  });
  // Markers read by the E2E tests: whether the map is moving (a fly-to ends on moveend), its zoom.
  map.on('movestart', () => (document.body.dataset.mapMoving = '1'));
  map.on('moveend', () => {
    document.body.dataset.mapMoving = '0';
    document.body.dataset.mapZoom = map.getZoom().toFixed(3);
  });
  map.once('load', () => {
    document.body.dataset.mapZoom = map.getZoom().toFixed(3);
    document.body.dataset.mapState = 'ready';
  });
  return map;
}

async function init(): Promise<void> {
  const profile = await loadProfile();
  initLanguageSelect();
  const locale = applyLanguage(profile.language);
  void initPermissionBanner();
  void initSections(() => currentLocale);
  initBackup(() => currentLocale);
  initFeedback(() => currentLocale);

  const container = document.getElementById('map');
  const map = container ? initMap(container, profile.mapView, locale) : null;
  // First: it watches the layers the other views add.
  new MapFocus(map);
  translatePage(document, locale);
  criteria = new CriteriaEditor(profile.criteria, locale);
  placements = new PlacementsView(map, locale);
  editor = new Editor(profile, locale, map, (id) => placements?.highlight(id));
  stores = new StoresView(map, locale, profile.criteria.supermarket?.value, profile.criteria.shops?.value);
  gradients = [noiseLayer(map, locale), vibeLayer(map, locale), densityLayer(map, locale)];
  // Vibe and density scales come from the advanced settings (edited on their own page).
  setAdvanced(profile.advanced, gradients);
  let advanced = JSON.stringify(profile.advanced);
  watchProfile((next) => {
    if (JSON.stringify(next.advanced) === advanced) return;
    advanced = JSON.stringify(next.advanced);
    setAdvanced(next.advanced, gradients);
  });

  // Opened from a badge's "Place on map" or "Shops around": the listing is in the URL hash.
  const placeFromHash = () => {
    const target = parsePlacementHash(location.hash);
    const around = parseAroundHash(location.hash);
    if (!target && !around) return;
    history.replaceState(null, '', location.pathname + location.search);
    if (target) editor?.startListingPlacement(target);
    if (around) stores?.showAround(around);
  };
  window.addEventListener('hashchange', placeFromHash);
  if (map && !map.loaded()) map.once('load', placeFromHash);
  else placeFromHash();
}

void init();

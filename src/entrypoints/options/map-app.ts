/**
 * The settings page's map and everything drawn on it (places, areas, listings, shops, gradient
 * maps, transit lines). Loaded by main.ts with a dynamic import: MapLibre (~1 MB) is then parsed
 * off the main thread while the side panel is set up, so the settings are usable at once and the
 * map follows.
 */
import 'maplibre-gl/dist/maplibre-gl.css';
import { Map, NavigationControl, ScaleControl, setWorkerUrl } from 'maplibre-gl';
// The worker is served from the extension: the MV3 CSP forbids blob: workers.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { translatePage, type Locale } from '@/lib/i18n';
import { baseStyle } from '@/lib/map-style';
import { parseAroundHash, parsePlacementHash } from '@/lib/placements';
import type { MapView, Profile } from '@/lib/profile';
import { saveMapView, watchProfile } from '@/lib/storage';
import { showMapError } from './dom';
import { Editor } from './editor';
import { densityLayer, noiseLayer, setAdvanced, vibeLayer } from './gradient-layers';
import { MapFocus } from './map-focus';
import { PlacementsView } from './placements';
import { StoresView } from './stores';
import { TransitLayer } from './transit-layer';

setWorkerUrl(workerUrl);

/** What main.ts keeps of the map views: they follow the language. */
export interface MapViews {
  setLocale(locale: Locale): void;
}

function initMap(container: HTMLElement, view: MapView, locale: Locale): Map | null {
  let map: Map;
  try {
    map = new Map({ container, style: baseStyle, center: view.center, zoom: view.zoom });
  } catch (error) {
    showMapError(container, locale, error);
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

/** Creates the map and the views that use it, with the profile loaded by main.ts. */
export function startMap(profile: Profile, locale: Locale): MapViews {
  const container = document.getElementById('map');
  const map = container ? initMap(container, profile.mapView, locale) : null;
  // First: it watches the layers the other views add.
  new MapFocus(map);
  const transit = new TransitLayer(map);
  transit.setPicked(profile.criteria.stations?.value.lines);
  watchProfile((next) => transit.setPicked(next.criteria.stations?.value.lines));
  translatePage(document, locale);
  const placements = new PlacementsView(map, locale);
  const editor = new Editor(profile, locale, map, (id) => placements.highlight(id));
  const stores = new StoresView(map, locale, profile.criteria.supermarket?.value, profile.criteria.shops?.value, profile.criteria.amenities?.value);
  const gradients = [noiseLayer(map, locale), vibeLayer(map, locale), densityLayer(map, locale)];
  // Vibe and density scales come from the advanced settings (edited on their own page).
  setAdvanced(profile.advanced, gradients);
  let advanced = JSON.stringify(profile.advanced);
  watchProfile((next) => {
    if (JSON.stringify(next.advanced) === advanced) return;
    advanced = JSON.stringify(next.advanced);
    setAdvanced(next.advanced, gradients);
    editor.setBikeKmh(next.advanced.bikeKmh);
  });

  // Opened from a badge's "Place on map" or "Shops around": the listing is in the URL hash.
  const placeFromHash = () => {
    const target = parsePlacementHash(location.hash);
    const around = parseAroundHash(location.hash);
    if (!target && !around) return;
    history.replaceState(null, '', location.pathname + location.search);
    if (target) editor.startListingPlacement(target);
    if (around) stores.showAround(around);
  };
  window.addEventListener('hashchange', placeFromHash);
  if (map && !map.loaded()) map.once('load', placeFromHash);
  else placeFromHash();

  return {
    setLocale(next) {
      editor.setLocale(next);
      placements.setLocale(next);
      stores.setLocale(next);
      for (const layer of gradients) layer.setLocale(next);
    },
  };
}

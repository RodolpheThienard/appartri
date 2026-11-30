import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import { Map, NavigationControl, ScaleControl, setWorkerUrl } from 'maplibre-gl';
// Le worker est servi depuis l'extension : la CSP MV3 interdit les workers blob:.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { baseStyle } from '@/lib/map-style';
import { loadProfile, saveMapView } from '@/lib/storage';

setWorkerUrl(workerUrl);

async function init(): Promise<void> {
  const container = document.getElementById('map');
  if (!container) return;
  const { mapView } = await loadProfile();

  let map: Map;
  try {
    map = new Map({ container, style: baseStyle, center: mapView.center, zoom: mapView.zoom });
  } catch (error) {
    container.innerHTML = '<p class="map-error">Impossible d’afficher la carte (WebGL indisponible ?).</p>';
    document.body.dataset.mapState = 'error';
    console.error(error);
    return;
  }

  map.addControl(new NavigationControl(), 'top-right');
  map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-left');

  map.on('moveend', () => {
    const { lng, lat } = map.getCenter();
    void saveMapView({ center: [lng, lat], zoom: map.getZoom() });
  });
  // Marqueurs utilisés par les tests E2E.
  map.once('load', () => {
    document.body.dataset.mapZoom = map.getZoom().toFixed(3);
    document.body.dataset.mapState = 'ready';
  });
}

void init();

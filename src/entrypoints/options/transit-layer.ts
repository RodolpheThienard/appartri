/**
 * Metro, RER and tram lines on the settings map (box "Show metro, RER and tram lines" in the
 * Neighborhood section, remembered): each line in its official color between its stations
 * (transit-lines.ts), stations as white dots giving their name and lines on a click. With the
 * "station of my lines" criterion, the lines picked stand out and the others fade. Where the
 * city's network has main bus lines (Bordeaux: Lianes), a second box adds them, in blue under
 * the trams (off by default, remembered).
 */
import { pageJson } from '@/lib/data-pack';
import { Marker, type Map as MapLibre, type MapLayerMouseEvent } from 'maplibre-gl';
import { browser } from 'wxt/browser';
import { lineLogo, LINE_LOGO_STYLE } from '@/lib/line-logos';
import { sanitizeStations, STATIONS_PATH, type StationData, type StationLine } from '@/lib/stations';
import { loadShowBuses, loadShowTransit, saveShowBuses, saveShowTransit } from '@/lib/storage';
import { sanitizeNetwork, TRANSIT_NETWORK_PATH } from '@/lib/transit';
import { mainBusLinesGeoJson, transitLinesGeoJson } from '@/lib/transit-lines';
import { $, el } from './dom';

const LINES = 'appartri-transit-lines';
const STATIONS = 'appartri-transit-stations';
const BUSES = 'appartri-transit-buses';
const BUS_COLOR = '#1597d4';

export class TransitLayer {
  private shown = false;
  private picked: StationLine[] = [];
  private stations: StationData | null = null;
  private loading: Promise<boolean> | null = null;
  /** Name and lines of the clicked station. */
  private label: Marker | null = null;
  private buses = false;
  /** The network has main bus lines (known once loaded). */
  private hasBuses = false;

  constructor(private map: MapLibre | null) {
    const busBox = $<HTMLInputElement>('show-buses');
    busBox.addEventListener('change', () => {
      this.buses = busBox.checked;
      void saveShowBuses(busBox.checked);
      this.applyVisibility();
    });
    void loadShowBuses().then((show) => {
      busBox.checked = show;
      this.buses = show;
      this.applyVisibility();
    });
    const box = $<HTMLInputElement>('show-transit');
    box.addEventListener('change', () => {
      void saveShowTransit(box.checked);
      void this.show(box.checked);
    });
    void loadShowTransit().then((show) => {
      box.checked = show;
      if (show) void this.show(true);
      else document.body.dataset.transitShown = '0';
    });
  }

  /** Lines of the "station of my lines" criterion: they stand out (none: every line alike). */
  setPicked(lines: StationLine[] | undefined): void {
    this.picked = lines ?? [];
    this.paint();
  }

  private async show(show: boolean): Promise<void> {
    this.shown = show;
    if (!show) {
      this.label?.remove();
      this.label = null;
    }
    const map = this.map;
    if (!map) return;
    if (show && !(await this.load(map))) {
      document.body.dataset.transitShown = 'error';
      return;
    }
    this.applyVisibility();
    document.body.dataset.transitShown = this.shown ? '1' : '0';
  }

  /** Lines and stations with the main box; the buses with both boxes; the bus box shown with the lines. */
  private applyVisibility(): void {
    $('show-buses-row').hidden = !(this.shown && this.hasBuses);
    const map = this.map;
    if (!map) return;
    for (const layer of ['transit-lines', 'transit-stations']) {
      if (map.getLayer(layer)) map.setLayoutProperty(layer, 'visibility', this.shown ? 'visible' : 'none');
    }
    const buses = this.shown && this.buses && this.hasBuses;
    if (map.getLayer('transit-buses')) map.setLayoutProperty('transit-buses', 'visibility', buses ? 'visible' : 'none');
    document.body.dataset.busesShown = buses ? '1' : '0';
  }

  /** Adds the sources and layers once (the network is ~65 KB, the stations ~30 KB). */
  private load(map: MapLibre): Promise<boolean> {
    return (this.loading ??= (async () => {
      const [network, stations] = await Promise.all([
        pageJson(TRANSIT_NETWORK_PATH).then(sanitizeNetwork),
        pageJson(STATIONS_PATH).then(sanitizeStations),
      ]).catch(() => [null, null] as const);
      if (!network || !stations) {
        this.loading = null;
        return false;
      }
      this.stations = stations;
      if (!document.getElementById('line-logo-style')) document.head.append(el('style', { id: 'line-logo-style', textContent: LINE_LOGO_STYLE }));
      await new Promise<void>((done) => (map.isStyleLoaded() ? done() : map.once('idle', () => done())));
      map.addSource(LINES, { type: 'geojson', data: transitLinesGeoJson(network) });
      const buses = mainBusLinesGeoJson(network);
      this.hasBuses = buses.features.length > 0;
      if (this.hasBuses) map.addSource(BUSES, { type: 'geojson', data: buses });
      map.addSource(STATIONS, {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: stations.stations.map((s, i) => ({ type: 'Feature', properties: { i }, geometry: { type: 'Point', coordinates: [s[0] as number, s[1] as number] } })),
        },
      });
      // Under the places, areas and markers: above the base map and the gradient maps.
      const before = map.getLayer('isochrones-fill') ? 'isochrones-fill' : undefined;
      // Buses under the trams and trains, thinner, hidden until asked.
      if (this.hasBuses) {
        map.addLayer(
          {
            id: 'transit-buses',
            type: 'line',
            source: BUSES,
            layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
            paint: { 'line-color': BUS_COLOR, 'line-opacity': 0.8, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1, 12, 2, 15, 4] },
          },
          before,
        );
      }
      map.addLayer(
        {
          id: 'transit-lines',
          type: 'line',
          source: LINES,
          layout: { 'line-cap': 'round', 'line-join': 'round', 'line-sort-key': ['get', 'order'] },
          paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.5, 12, 3, 15, 6] },
        },
        before,
      );
      map.addLayer(
        {
          id: 'transit-stations',
          type: 'circle',
          source: STATIONS,
          minzoom: 11,
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 2, 14, 5],
            'circle-color': '#ffffff',
            'circle-stroke-color': '#141414',
            'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 11, 1, 14, 2],
          },
        },
        before,
      );
      map.on('click', 'transit-stations', (event) => this.popup(map, event));
      map.on('mouseenter', 'transit-stations', () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', 'transit-stations', () => (map.getCanvas().style.cursor = ''));
      this.paint();
      return true;
    })());
  }

  /** The lines picked in full color, the others faded. */
  private paint(): void {
    const map = this.map;
    if (!map?.getLayer('transit-lines')) return;
    map.setPaintProperty('transit-lines', 'line-opacity', this.picked.length ? ['case', ['in', ['get', 'line'], ['literal', this.picked]], 1, 0.25] : 0.9);
    document.body.dataset.transitPicked = this.picked.join(' ');
  }

  /** A station's name and the logos of its lines. */
  private popup(map: MapLibre, event: MapLayerMouseEvent): void {
    const feature = event.features?.[0];
    const station = this.stations?.stations[Number(feature?.properties?.i)];
    if (!station || !this.stations) return;
    const lines = (station.slice(3) as number[]).map((i) => this.stations!.lines[i] as StationLine);
    const content = el('div', { className: 'store-popup station-popup' }, el('div', { className: 'line-logos' }, ...lines.map((line) => lineLogo(document, line))), el('b', {}, String(station[2])));
    // A marker, not MapLibre's Popup (its setHTML brings innerHTML code into the package); a click closes it.
    this.label?.remove();
    const label = new Marker({ element: content, anchor: 'bottom', offset: [0, -8] }).setLngLat([station[0] as number, station[1] as number]).addTo(map);
    this.label = label;
    content.addEventListener('click', () => {
      label.remove();
      if (this.label === label) this.label = null;
    });
  }
}

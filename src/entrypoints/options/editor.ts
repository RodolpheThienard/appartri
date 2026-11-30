/**
 * Settings editor: places, areas and badge thresholds, edited in the sidebar and on the map.
 * Every change is saved to the profile immediately (content scripts pick it up live).
 */
import { Marker, type GeoJSONSource, type Map, type MapMouseEvent } from 'maplibre-gl';
import { distanceKm, type LngLat } from '@/lib/geo';
import { t, type Locale, type MessageKey } from '@/lib/i18n';
import {
  DEFAULT_MAX_DISTANCE_KM,
  MAX_DISTANCE_LIMIT_KM,
  newId,
  sanitizeThresholds,
  type Place,
  type Profile,
  type Zone,
} from '@/lib/profile';
import { savePlaces, saveThresholds, saveZones } from '@/lib/storage';

type Mode = { kind: 'idle' } | { kind: 'add-place' } | { kind: 'draw'; zoneKind: Zone['kind']; points: LngLat[] };

const ZONES_SOURCE = 'apapartri-zones';
const DRAFT_SOURCE = 'apapartri-draft';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { dataset?: Record<string, string> } = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  const { dataset, ...rest } = props;
  Object.assign(node, rest);
  if (dataset) Object.assign(node.dataset, dataset);
  node.append(...children);
  return node;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class Editor {
  private mode: Mode = { kind: 'idle' };
  private markers = new globalThis.Map<string, Marker>();

  constructor(
    private profile: Profile,
    private locale: Locale,
    private map: Map | null,
  ) {
    $('add-place').addEventListener('click', () => this.setMode({ kind: 'add-place' }));
    $('draw-include').addEventListener('click', () => this.setMode({ kind: 'draw', zoneKind: 'include', points: [] }));
    $('draw-exclude').addEventListener('click', () => this.setMode({ kind: 'draw', zoneKind: 'exclude', points: [] }));
    $('mode-finish').addEventListener('click', () => this.finishDrawing());
    $('mode-cancel').addEventListener('click', () => this.setMode({ kind: 'idle' }));
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.setMode({ kind: 'idle' });
    });

    const green = $<HTMLInputElement>('threshold-green');
    const red = $<HTMLInputElement>('threshold-red');
    const onThresholdChange = () => {
      this.profile.thresholds = sanitizeThresholds({ green: Number(green.value), red: Number(red.value) });
      green.value = String(this.profile.thresholds.green);
      red.value = String(this.profile.thresholds.red);
      void saveThresholds(this.profile.thresholds);
    };
    green.addEventListener('change', onThresholdChange);
    red.addEventListener('change', onThresholdChange);

    if (map) this.bindMap(map);
    this.render();
  }

  setLocale(locale: Locale): void {
    this.locale = locale;
    this.render();
  }

  // ---- Map ----------------------------------------------------------------

  private bindMap(map: Map): void {
    const addLayers = () => {
      map.addSource(ZONES_SOURCE, { type: 'geojson', data: this.zonesGeoJson() });
      map.addSource(DRAFT_SOURCE, { type: 'geojson', data: this.draftGeoJson() });
      const color = ['match', ['get', 'kind'], 'include', '#1f883d', '#cf222e'] as const;
      map.addLayer({ id: 'zones-fill', type: 'fill', source: ZONES_SOURCE, paint: { 'fill-color': color as never, 'fill-opacity': 0.15 } });
      map.addLayer({ id: 'zones-line', type: 'line', source: ZONES_SOURCE, paint: { 'line-color': color as never, 'line-width': 2 } });
      map.addLayer({
        id: 'draft-line',
        type: 'line',
        source: DRAFT_SOURCE,
        filter: ['==', ['geometry-type'], 'LineString'],
        paint: { 'line-color': '#0b57d0', 'line-width': 2, 'line-dasharray': [2, 2] },
      });
      map.addLayer({
        id: 'draft-points',
        type: 'circle',
        source: DRAFT_SOURCE,
        filter: ['==', ['geometry-type'], 'Point'],
        paint: { 'circle-radius': 4, 'circle-color': '#0b57d0', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 },
      });
    };
    if (map.isStyleLoaded()) addLayers();
    else map.once('load', addLayers);

    map.on('click', (event: MapMouseEvent) => this.onMapClick([event.lngLat.lng, event.lngLat.lat]));
    map.on('dblclick', (event: MapMouseEvent) => {
      if (this.mode.kind !== 'draw') return;
      event.preventDefault();
      this.finishDrawing();
    });
  }

  private onMapClick(lngLat: LngLat): void {
    if (this.mode.kind === 'add-place') {
      const n = this.profile.places.length + 1;
      const place: Place = {
        id: newId(),
        name: t(this.locale, 'options.places.defaultName', { n }),
        lngLat,
        maxDistanceKm: DEFAULT_MAX_DISTANCE_KM,
        dealBreaker: false,
        weight: 2,
      };
      this.setPlaces([...this.profile.places, place]);
      this.setMode({ kind: 'idle' });
    } else if (this.mode.kind === 'draw') {
      this.mode.points.push(lngLat);
      this.updateDraft();
    }
  }

  private finishDrawing(): void {
    if (this.mode.kind !== 'draw') return;
    // A double-click also fires two clicks: drop consecutive near-duplicate points.
    const points = this.mode.points.filter(
      (p, i, all) => i === 0 || distanceKm(p, all[i - 1]!) > 0.001,
    );
    if (points.length >= 3) {
      const n = this.profile.zones.length + 1;
      const zone: Zone = {
        id: newId(),
        name: t(this.locale, 'options.zones.defaultName', { n }),
        kind: this.mode.zoneKind,
        ring: points,
      };
      this.setZones([...this.profile.zones, zone]);
    }
    this.setMode({ kind: 'idle' });
  }

  private setMode(mode: Mode): void {
    this.mode = mode;
    const hint = $('mode-hint');
    hint.hidden = mode.kind === 'idle';
    $('mode-finish').hidden = mode.kind !== 'draw';
    const hintKey: MessageKey = mode.kind === 'draw' ? 'options.zones.drawHint' : 'options.places.addHint';
    $('mode-hint-text').textContent = t(this.locale, hintKey);
    $('add-place').setAttribute('aria-pressed', String(mode.kind === 'add-place'));
    $('draw-include').setAttribute('aria-pressed', String(mode.kind === 'draw' && mode.zoneKind === 'include'));
    $('draw-exclude').setAttribute('aria-pressed', String(mode.kind === 'draw' && mode.zoneKind === 'exclude'));
    document.body.dataset.editorMode = mode.kind;
    if (this.map) {
      this.map.getCanvas().style.cursor = mode.kind === 'idle' ? '' : 'crosshair';
      if (mode.kind === 'draw') this.map.doubleClickZoom.disable();
      else this.map.doubleClickZoom.enable();
    }
    this.updateDraft();
  }

  private zonesGeoJson(): GeoJSON.FeatureCollection {
    return {
      type: 'FeatureCollection',
      features: this.profile.zones.map((zone) => ({
        type: 'Feature',
        properties: { kind: zone.kind, name: zone.name },
        geometry: { type: 'Polygon', coordinates: [[...zone.ring, zone.ring[0]!]] },
      })),
    };
  }

  private draftGeoJson(): GeoJSON.FeatureCollection {
    const points = this.mode.kind === 'draw' ? this.mode.points : [];
    const features: GeoJSON.Feature[] = points.map((p) => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'Point', coordinates: p },
    }));
    if (points.length >= 2) {
      features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points } });
    }
    return { type: 'FeatureCollection', features };
  }

  private updateDraft(): void {
    (this.map?.getSource(DRAFT_SOURCE) as GeoJSONSource | undefined)?.setData(this.draftGeoJson());
  }

  private updateZonesLayer(): void {
    (this.map?.getSource(ZONES_SOURCE) as GeoJSONSource | undefined)?.setData(this.zonesGeoJson());
  }

  private updateMarkers(): void {
    if (!this.map) return;
    const ids = new Set(this.profile.places.map((p) => p.id));
    for (const [id, marker] of this.markers) {
      if (!ids.has(id)) {
        marker.remove();
        this.markers.delete(id);
      }
    }
    for (const place of this.profile.places) {
      let marker = this.markers.get(place.id);
      if (!marker) {
        const element = el('div', { className: 'place-marker' });
        element.dataset.placeId = place.id;
        marker = new Marker({ element, draggable: true }).setLngLat(place.lngLat).addTo(this.map);
        marker.on('dragend', () => {
          const { lng, lat } = marker!.getLngLat();
          this.setPlaces(this.profile.places.map((p) => (p.id === place.id ? { ...p, lngLat: [lng, lat] } : p)), false);
        });
        this.markers.set(place.id, marker);
      }
      marker.setLngLat(place.lngLat);
      marker.getElement().textContent = place.name;
    }
  }

  // ---- Data ---------------------------------------------------------------

  private setPlaces(places: Place[], rerender = true): void {
    this.profile.places = places;
    void savePlaces(places);
    this.updateMarkers();
    if (rerender) this.renderPlaces();
  }

  private setZones(zones: Zone[], rerender = true): void {
    this.profile.zones = zones;
    void saveZones(zones);
    this.updateZonesLayer();
    if (rerender) this.renderZones();
  }

  private updatePlace(id: string, patch: Partial<Place>): void {
    this.setPlaces(this.profile.places.map((p) => (p.id === id ? { ...p, ...patch } : p)), false);
  }

  // ---- Sidebar ------------------------------------------------------------

  render(): void {
    this.renderPlaces();
    this.renderZones();
    $<HTMLInputElement>('threshold-green').value = String(this.profile.thresholds.green);
    $<HTMLInputElement>('threshold-red').value = String(this.profile.thresholds.red);
    this.setMode(this.mode);
    this.updateMarkers();
  }

  private renderPlaces(): void {
    const list = $('places-list');
    const tr = (key: MessageKey) => t(this.locale, key);
    if (this.profile.places.length === 0) {
      list.replaceChildren(el('p', { className: 'empty' }, tr('options.places.empty')));
      return;
    }
    list.replaceChildren(
      ...this.profile.places.map((place) => {
        const name = el('input', { type: 'text', value: place.name, maxLength: 80 });
        name.addEventListener('change', () => this.updatePlace(place.id, { name: name.value.trim() || place.name }));

        const max = el('input', { type: 'number', min: '0.1', max: String(MAX_DISTANCE_LIMIT_KM), step: '0.5', value: String(place.maxDistanceKm) });
        max.addEventListener('change', () => {
          const value = Math.min(MAX_DISTANCE_LIMIT_KM, Math.max(0.1, Number(max.value) || DEFAULT_MAX_DISTANCE_KM));
          max.value = String(value);
          this.updatePlace(place.id, { maxDistanceKm: value });
        });

        const weight = el('select');
        for (const [value, key] of [[1, 'options.places.weightLow'], [2, 'options.places.weightMedium'], [3, 'options.places.weightHigh']] as const) {
          weight.append(el('option', { value: String(value), textContent: tr(key), selected: place.weight === value }));
        }
        weight.addEventListener('change', () => this.updatePlace(place.id, { weight: Number(weight.value) as Place['weight'] }));

        const dealBreaker = el('input', { type: 'checkbox', checked: place.dealBreaker });
        dealBreaker.addEventListener('change', () => this.updatePlace(place.id, { dealBreaker: dealBreaker.checked }));

        const remove = el('button', { type: 'button', className: 'danger', textContent: tr('common.delete') });
        remove.addEventListener('click', () => this.setPlaces(this.profile.places.filter((p) => p.id !== place.id)));

        return el(
          'div',
          { className: 'card', dataset: { placeId: place.id } },
          el('label', { className: 'full' }, tr('options.places.name'), name),
          el('label', {}, tr('options.places.maxDistance'), max),
          el('label', {}, tr('options.places.weight'), weight),
          el('div', { className: 'actions' }, el('label', { className: 'check' }, dealBreaker, tr('options.places.dealBreaker')), remove),
        );
      }),
    );
  }

  private renderZones(): void {
    const list = $('zones-list');
    const tr = (key: MessageKey) => t(this.locale, key);
    if (this.profile.zones.length === 0) {
      list.replaceChildren(el('p', { className: 'empty' }, tr('options.zones.empty')));
      return;
    }
    list.replaceChildren(
      ...this.profile.zones.map((zone) => {
        const name = el('input', { type: 'text', value: zone.name, maxLength: 80 });
        name.addEventListener('change', () =>
          this.setZones(this.profile.zones.map((z) => (z.id === zone.id ? { ...z, name: name.value.trim() || zone.name } : z)), false),
        );
        const remove = el('button', { type: 'button', className: 'danger', textContent: tr('common.delete') });
        remove.addEventListener('click', () => this.setZones(this.profile.zones.filter((z) => z.id !== zone.id)));
        const tag = el('span', { className: 'tag' }, tr(zone.kind === 'include' ? 'options.zones.include' : 'options.zones.exclude'));
        return el(
          'div',
          { className: `card ${zone.kind}`, dataset: { zoneId: zone.id } },
          el('label', { className: 'full' }, tr('options.places.name'), name),
          el('div', { className: 'actions' }, tag, remove),
        );
      }),
    );
  }
}

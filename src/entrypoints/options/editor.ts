/**
 * Settings editor: places, areas and badge thresholds, edited in the sidebar and on the map.
 * Every change is saved to the profile immediately (content scripts pick it up live).
 *
 * - Places: searched by address, or dropped on the map; measured by straight-line distance or
 *   by travel time on foot, by car or by public transport (isochrone drawn on the map, see
 *   isochrones.ts; public transport needs the user's PRIM API key, asked for in the card).
 * - Areas: a radius around an address / a transit stop, or a polygon drawn on the map.
 * - Placing a listing by hand (GEO-04): the next click on the map sets its position.
 */
import { getPagePack, pageJson } from '@/lib/data-pack';
import { Marker, type GeoJSONSource, type Map, type MapMouseEvent } from 'maplibre-gl';
import { distanceKm, type LngLat } from '@/lib/geo';
import { formatDecimal, parseDecimal, t, type Locale, type MessageKey } from '@/lib/i18n';
import { PRIM_SIGNUP_URL, type Isochrone } from '@/lib/isochrone';
import type { PlacementTarget } from '@/lib/placements';
import {
  DEFAULT_MAX_DISTANCE_KM,
  DEFAULT_TRAVEL_MINUTES,
  MAX_TRAVEL_MINUTES,
  TRAVEL_MODES,
  DEFAULT_ZONE_RADIUS_KM,
  MAX_DISTANCE_LIMIT_KM,
  MAX_ZONE_RADIUS_KM,
  newId,
  sanitizeThresholds,
  zoneOutline,
  type Place,
  type Profile,
  type TravelMode,
  type Zone,
} from '@/lib/profile';
import { sanitizeLocalStops, searchAddresses, searchAddressesAndStops, type LocalStop, type SearchResult } from '@/lib/search';
import { loadIsochrones, placeListing, savePlaces, saveThresholds, saveZones, watchIsochrones } from '@/lib/storage';
import { $, clamp, el } from './dom';
import { IsochroneManager } from './isochrones';
import { PlacesAreaLayer } from './places-area-layer';
import { SearchBox } from './search-box';

type Mode =
  | { kind: 'idle' }
  | { kind: 'add-place' }
  | { kind: 'draw'; zoneKind: Zone['kind']; points: LngLat[] }
  | { kind: 'place-listing'; target: PlacementTarget };

const ZONES_SOURCE = 'appartri-zones';
const DRAFT_SOURCE = 'appartri-draft';

export class Editor {
  private mode: Mode = { kind: 'idle' };
  private markers = new globalThis.Map<string, Marker>();
  private searchBoxes: SearchBox[] = [];
  private isochrones: IsochroneManager;
  /** The places' area (zone of shape `places`), drawn from the stored reachable areas. */
  private placesArea: PlacesAreaLayer;
  private storedIsochrones: Record<string, Isochrone> = {};
  private localStops: Promise<LocalStop[] | null> | null = null;
  /** Cycling speed (advanced settings, edited on their own page). */
  private bikeKmh: number;

  constructor(
    private profile: Profile,
    private locale: Locale,
    private map: Map | null,
    /** Called with a listing's ID once the user placed it on the map. */
    private onListingPlaced: (id: string) => void = () => undefined,
  ) {
    $('add-place').addEventListener('click', () => this.setMode({ kind: 'add-place' }));
    $('draw-include').addEventListener('click', () => this.setMode({ kind: 'draw', zoneKind: 'include', points: [] }));
    $('draw-exclude').addEventListener('click', () => this.setMode({ kind: 'draw', zoneKind: 'exclude', points: [] }));
    $('mode-finish').addEventListener('click', () => this.finishDrawing());
    $('mode-cancel').addEventListener('click', () => this.setMode({ kind: 'idle' }));
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.setMode({ kind: 'idle' });
    });

    const radius = $<HTMLInputElement>('zone-radius');
    radius.value = formatDecimal(locale, DEFAULT_ZONE_RADIUS_KM);
    radius.addEventListener('change', () => {
      radius.value = formatDecimal(this.locale, this.newZoneRadius());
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

    this.mountSearchBoxes();
    if (map) this.bindMap(map);
    this.isochrones = new IsochroneManager(map, () => this.renderPlaceStatuses());
    this.bikeKmh = profile.advanced.bikeKmh;
    this.isochrones.setBikeKmh(this.bikeKmh);
    this.placesArea = new PlacesAreaLayer(map);
    // "Only where all my places are reachable": a wanted area of shape `places` (listed in My areas too).
    const toggle = $<HTMLInputElement>('places-zone-toggle');
    toggle.addEventListener('change', () => {
      const others = this.profile.zones.filter((z) => z.shape.type !== 'places');
      const zone: Zone = { id: crypto.randomUUID(), name: t(this.locale, 'options.zones.placesName'), kind: 'include', shape: { type: 'places' } };
      this.setZones(toggle.checked ? [...others, zone] : others);
    });
    const setIsochrones = (isochrones: Record<string, Isochrone>) => {
      this.storedIsochrones = isochrones;
      this.updatePlacesArea();
    };
    void loadIsochrones().then(setIsochrones);
    watchIsochrones(setIsochrones);
    this.render();
    void this.isochrones.sync(profile.places);
  }

  /** New cycling speed (advanced settings): cycling areas computed again, status lines updated. */
  setBikeKmh(kmh: number): void {
    if (kmh === this.bikeKmh) return;
    this.bikeKmh = kmh;
    this.isochrones.setBikeKmh(kmh);
    this.updatePlacesArea();
    this.renderPlaceStatuses();
  }

  /** Waits for a click on the map to place a listing (opened from a badge's "Place on map"). */
  startListingPlacement(target: PlacementTarget): void {
    this.setMode({ kind: 'place-listing', target });
    if (target.near) this.map?.flyTo({ center: target.near, zoom: Math.max(this.map.getZoom(), 15) });
  }

  setLocale(locale: Locale): void {
    const radius = $<HTMLInputElement>('zone-radius');
    const typed = parseDecimal(radius.value);
    this.locale = locale;
    if (typed !== null) radius.value = formatDecimal(locale, typed);
    this.render();
  }

  // ---- Search -------------------------------------------------------------

  private mountSearchBoxes(): void {
    const texts = () => ({
      searching: t(this.locale, 'search.searching'),
      noResult: t(this.locale, 'search.noResult'),
      error: t(this.locale, 'search.error'),
    });
    const kindLabel = (kind: SearchResult['kind']) => t(this.locale, `search.kind.${kind}` as MessageKey);
    const near = (): LngLat | undefined => {
      const center = this.map?.getCenter();
      return center ? [center.lng, center.lat] : undefined;
    };

    this.searchBoxes = [
      new SearchBox($('places-search'), {
        id: 'places-search-input',
        placeholder: () => t(this.locale, 'options.places.searchPlaceholder'),
        search: (query, signal) => searchAddresses(query, near(), signal),
        onPick: (result) => this.addPlaceFromSearch(result),
        texts,
        kindLabel,
      }),
      new SearchBox($('zones-search'), {
        id: 'zones-search-input',
        placeholder: () => t(this.locale, 'options.zones.searchPlaceholder'),
        search: (query, signal) => searchAddressesAndStops(query, near(), signal, getPagePack() === 'idf', () => this.loadLocalStops()),
        onPick: (result) => this.addZoneFromSearch(result),
        texts,
        kindLabel,
      }),
    ];
  }

  /** The city pack's stops (outside Île-de-France), loaded on the first search. */
  private loadLocalStops(): Promise<LocalStop[] | null> {
    this.localStops ??= pageJson('stops.json')
      .then(sanitizeLocalStops)
      .catch(() => {
        this.localStops = null;
        return null;
      });
    return this.localStops;
  }

  private addPlaceFromSearch(result: SearchResult): void {
    const place: Place = {
      id: newId(),
      name: result.name,
      lngLat: result.lngLat,
      maxDistanceKm: DEFAULT_MAX_DISTANCE_KM,
      dealBreaker: false,
      weight: 2,
      address: [result.name, result.detail].filter(Boolean).join(', '),
    };
    this.setPlaces([...this.profile.places, place]);
    this.map?.flyTo({ center: result.lngLat, zoom: Math.max(this.map.getZoom(), 13) });
  }

  /** Radius typed for the next area ("0.8" or "0,8"), clamped; default if unreadable. */
  private newZoneRadius(): number {
    const typed = parseDecimal($<HTMLInputElement>('zone-radius').value);
    return clamp(typed ?? DEFAULT_ZONE_RADIUS_KM, 0.1, MAX_ZONE_RADIUS_KM);
  }

  private addZoneFromSearch(result: SearchResult): void {
    const kind = $<HTMLSelectElement>('zone-kind').value === 'exclude' ? 'exclude' : 'include';
    const radiusKm = this.newZoneRadius();
    const kindLabel = result.kind === 'address' ? '' : ` (${t(this.locale, `search.kind.${result.kind}` as MessageKey)})`;
    const zone: Zone = {
      id: newId(),
      name: `${result.name}${kindLabel}`,
      kind,
      shape: { type: 'circle', center: result.lngLat, radiusKm },
    };
    this.setZones([...this.profile.zones, zone]);
    this.map?.flyTo({ center: result.lngLat, zoom: Math.max(this.map.getZoom(), 13) });
  }

  // ---- Map ----------------------------------------------------------------

  private bindMap(map: Map): void {
    const addLayers = () => {
      map.addSource(ZONES_SOURCE, { type: 'geojson', data: this.zonesGeoJson() });
      map.addSource(DRAFT_SOURCE, { type: 'geojson', data: this.draftGeoJson() });
      // Same palette as the theme (style.css): teal = wanted, red = avoided.
      const color = ['match', ['get', 'kind'], 'include', '#3cc8b4', '#ff6b6b'] as const;
      map.addLayer({ id: 'zones-fill', type: 'fill', source: ZONES_SOURCE, paint: { 'fill-color': color as never, 'fill-opacity': 0.25 } });
      map.addLayer({ id: 'zones-line', type: 'line', source: ZONES_SOURCE, paint: { 'line-color': '#141414', 'line-width': 2.5 } });
      map.addLayer({
        id: 'draft-line',
        type: 'line',
        source: DRAFT_SOURCE,
        filter: ['==', ['geometry-type'], 'LineString'],
        paint: { 'line-color': '#141414', 'line-width': 2.5, 'line-dasharray': [2, 1.5] },
      });
      map.addLayer({
        id: 'draft-points',
        type: 'circle',
        source: DRAFT_SOURCE,
        filter: ['==', ['geometry-type'], 'Point'],
        paint: { 'circle-radius': 5, 'circle-color': '#a28bf5', 'circle-stroke-color': '#141414', 'circle-stroke-width': 2.5 },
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
    if (this.mode.kind === 'place-listing') {
      const { id, label, url, facts } = this.mode.target;
      void placeListing(id, { lngLat, label, ...(url ? { url } : {}), ...(facts ? { facts } : {}), at: Date.now() }).then(() => {
        document.body.dataset.listingPlaced = id;
        this.onListingPlaced(id);
      });
      this.setMode({ kind: 'idle' });
    } else if (this.mode.kind === 'add-place') {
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
    const points = this.mode.points.filter((p, i, all) => i === 0 || distanceKm(p, all[i - 1]!) > 0.001);
    if (points.length >= 3) {
      const n = this.profile.zones.length + 1;
      const zone: Zone = {
        id: newId(),
        name: t(this.locale, 'options.zones.defaultName', { n }),
        kind: this.mode.zoneKind,
        shape: { type: 'polygon', ring: points },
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
    $('mode-hint-text').textContent =
      mode.kind === 'place-listing'
        ? t(this.locale, 'options.placements.placeHint', { label: mode.target.label })
        : t(this.locale, mode.kind === 'draw' ? 'options.zones.drawHint' : 'options.places.addHint');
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
      features: this.profile.zones.flatMap((zone) => {
        const ring = zoneOutline(zone);
        // The places' area is drawn apart (PlacesAreaLayer).
        if (ring.length === 0) return [];
        return {
          type: 'Feature',
          properties: { kind: zone.kind, name: zone.name },
          geometry: { type: 'Polygon' as const, coordinates: [[...ring, ring[0]!]] },
        };
      }),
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

  private updatePlacesArea(): void {
    this.placesArea.update(
      this.profile.zones.find((z) => z.shape.type === 'places'),
      this.profile.places,
      this.storedIsochrones,
      this.bikeKmh,
    );
    const toggle = $<HTMLInputElement>('places-zone-toggle');
    toggle.checked = this.profile.zones.some((z) => z.shape.type === 'places');
    toggle.disabled = this.profile.places.length === 0 && !toggle.checked;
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
          // A moved marker no longer matches the searched address.
          this.setPlaces(
            this.profile.places.map((p) => {
              if (p.id !== place.id) return p;
              const { address: _address, ...rest } = p;
              return { ...rest, lngLat: [lng, lat] };
            }),
          );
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
    void this.isochrones.sync(places);
    this.updatePlacesArea();
    // Its card counts the places.
    if (this.profile.zones.some((z) => z.shape.type === 'places')) this.renderZones();
    if (rerender) this.renderPlaces();
  }

  private setZones(zones: Zone[], rerender = true): void {
    this.profile.zones = zones;
    void saveZones(zones);
    this.updateZonesLayer();
    this.updatePlacesArea();
    if (rerender) this.renderZones();
  }

  private updatePlace(id: string, patch: Partial<Place>): void {
    this.setPlaces(this.profile.places.map((p) => (p.id === id ? { ...p, ...patch } : p)), false);
  }

  private updateZone(id: string, update: (zone: Zone) => Zone): void {
    this.setZones(this.profile.zones.map((z) => (z.id === id ? update(z) : z)), false);
  }

  // ---- Sidebar ------------------------------------------------------------

  render(): void {
    this.renderPlaces();
    this.renderZones();
    for (const box of this.searchBoxes) box.refresh();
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

        // Straight-line distance, or travel time (walking / cycling / driving / public transport) with its isochrone.
        const measure = el('select', { className: 'measure' });
        const measureKeys: Record<TravelMode | 'straight', MessageKey> = {
          straight: 'options.places.straight',
          walk: 'options.places.walk',
          bike: 'options.places.bike',
          car: 'options.places.car',
          transit: 'options.places.transit',
        };
        for (const value of ['straight', ...TRAVEL_MODES] as const) {
          measure.append(el('option', { value, textContent: tr(measureKeys[value]), selected: (place.travel?.mode ?? 'straight') === value }));
        }
        measure.addEventListener('change', () => {
          const mode = measure.value as TravelMode | 'straight';
          const { travel: _travel, ...rest } = this.profile.places.find((p) => p.id === place.id) ?? place;
          const next: Place = mode === 'straight' ? rest : { ...rest, travel: { mode, minutes: place.travel?.minutes ?? DEFAULT_TRAVEL_MINUTES } };
          this.setPlaces(this.profile.places.map((p) => (p.id === place.id ? next : p)));
        });

        let limit: HTMLElement;
        if (place.travel) {
          const travel = place.travel;
          const minutes = el('input', { type: 'text', inputMode: 'numeric', value: String(travel.minutes), className: 'minutes' });
          minutes.addEventListener('change', () => {
            const value = Math.round(clamp(parseDecimal(minutes.value) ?? travel.minutes, 1, MAX_TRAVEL_MINUTES));
            minutes.value = String(value);
            this.updatePlace(place.id, { travel: { ...travel, minutes: value } });
          });
          limit = el('label', {}, tr('options.places.maxMinutes'), minutes);
        } else {
          const max = el('input', { type: 'text', inputMode: 'decimal', value: formatDecimal(this.locale, place.maxDistanceKm) });
          max.addEventListener('change', () => {
            const value = clamp(parseDecimal(max.value) ?? place.maxDistanceKm, 0.1, MAX_DISTANCE_LIMIT_KM);
            max.value = formatDecimal(this.locale, value);
            this.updatePlace(place.id, { maxDistanceKm: value });
          });
          limit = el('label', {}, tr('options.places.maxDistance'), max);
        }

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
          ...(place.address ? [el('p', { className: 'address' }, place.address)] : []),
          el('label', {}, tr('options.places.measure'), measure),
          limit,
          ...(place.travel ? [el('p', { className: 'status', dataset: { isochroneStatus: place.id } })] : []),
          // PRIM: Île-de-France only.
          ...(place.travel?.mode === 'transit' && getPagePack() === 'idf' ? [this.primKeyField()] : []),
          el('label', { className: 'full' }, tr('options.places.weight'), weight),
          el('div', { className: 'actions' }, el('label', { className: 'check' }, dealBreaker, tr('options.places.dealBreaker')), remove),
        );
      }),
    );
    this.renderPlaceStatuses();
  }

  /**
   * PRIM API key field (public transport places), optional: the user's own free key for exact
   * timetables with buses; kept on this device only (not in backups), sent only to PRIM.
   */
  private primKeyField(): HTMLElement {
    const tr = (key: MessageKey) => t(this.locale, key);
    const input = el('input', { type: 'password', className: 'prim-key', autocomplete: 'off', spellcheck: false });
    void this.isochrones.primApiKey().then((key) => {
      if (document.activeElement !== input) input.value = key;
    });
    input.addEventListener('change', () => {
      for (const other of document.querySelectorAll<HTMLInputElement>('input.prim-key')) other.value = input.value.trim();
      void this.isochrones.setPrimApiKey(input.value);
    });
    const link = el('a', { href: PRIM_SIGNUP_URL, target: '_blank', rel: 'noopener noreferrer', textContent: tr('options.places.primKeyLink') });
    return el(
      'div',
      { className: 'full prim' },
      el('label', { className: 'full' }, tr('options.places.primKey'), input),
      el('p', { className: 'hint-text' }, tr('options.places.primKeyHint'), ' ', link),
    );
  }

  /** Status line of each place measured by travel time (isochrone loading / shown / unavailable). */
  private renderPlaceStatuses(): void {
    const keys = {
      loading: 'options.places.isochroneLoading',
      ready: 'options.places.isochroneReady',
      estimated: getPagePack() === 'idf' ? 'options.places.isochroneEstimated' : 'options.places.isochroneEstimatedCity',
      outside: 'options.places.isochroneOutside',
      failed: 'options.places.isochroneError',
      'key-refused': 'options.places.isochroneKeyRefused',
      quota: 'options.places.isochroneQuota',
    } as const;
    for (const line of document.querySelectorAll<HTMLElement>('[data-isochrone-status]')) {
      const status = this.isochrones.status(line.dataset.isochroneStatus!);
      const bike = this.profile.places.find((p) => p.id === line.dataset.isochroneStatus)?.travel?.mode === 'bike';
      // Cycling: the speed it was computed at, changed on the advanced settings page.
      line.textContent = !status ? '' : bike && status === 'ready' ? t(this.locale, 'options.places.isochroneReadyBike', { kmh: this.bikeKmh }) : t(this.locale, keys[status]);
      line.classList.toggle('error', status !== undefined && !['loading', 'ready', 'estimated'].includes(status));
      line.dataset.state = status ?? '';
    }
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
        name.addEventListener('change', () => this.updateZone(zone.id, (z) => ({ ...z, name: name.value.trim() || zone.name })));

        const fields: HTMLElement[] = [];
        if (zone.shape.type === 'places') {
          fields.push(el('p', { className: 'hint-text full' }, t(this.locale, 'options.zones.placesInfo', { n: this.profile.places.length })));
        }
        if (zone.shape.type === 'circle') {
          const current = zone.shape.radiusKm;
          const radius = el('input', { type: 'text', inputMode: 'decimal', value: formatDecimal(this.locale, current) });
          radius.addEventListener('change', () => {
            const value = clamp(parseDecimal(radius.value) ?? current, 0.1, MAX_ZONE_RADIUS_KM);
            radius.value = formatDecimal(this.locale, value);
            this.updateZone(zone.id, (z) => (z.shape.type === 'circle' ? { ...z, shape: { ...z.shape, radiusKm: value } } : z));
          });
          fields.push(el('label', {}, tr('options.zones.radius'), radius));
        }

        const remove = el('button', { type: 'button', className: 'danger', textContent: tr('common.delete') });
        remove.addEventListener('click', () => this.setZones(this.profile.zones.filter((z) => z.id !== zone.id)));
        const tag = el('span', { className: 'tag' }, tr(zone.kind === 'include' ? 'options.zones.include' : 'options.zones.exclude'));
        return el(
          'div',
          { className: `card ${zone.kind}`, dataset: { zoneId: zone.id, shape: zone.shape.type } },
          el('label', { className: 'full' }, tr('options.places.name'), name),
          ...fields,
          el('div', { className: 'actions' }, tag, remove),
        );
      }),
    );
  }
}

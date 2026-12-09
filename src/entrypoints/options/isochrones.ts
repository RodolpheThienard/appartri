/**
 * Isochrones of the places with a travel time (MAP-03), computed when a place gets or changes
 * its travel time, stored for the content scripts, drawn on the map:
 * - walking, driving: IGN service;
 * - public transport: PRIM calculator when the user gave an API key (exact), otherwise, or when
 *   PRIM fails, the estimate from the rail network shipped with the extension (transit.ts).
 * One computation at a time; a request is cancelled when its place changes again.
 */
import { getPagePack, pageJson } from '@/lib/data-pack';
import type { GeoJSONSource, Map } from 'maplibre-gl';
import { DEFAULT_BIKE_KMH } from '@/lib/advanced';
import { fetchIsochrone, IsochroneError, isochroneKey, type Isochrone, type IsochroneErrorCode } from '@/lib/isochrone';
import type { Place } from '@/lib/profile';
import { loadIsochrones, loadPrimApiKey, savePrimApiKey, saveIsochrones } from '@/lib/storage';
import { discsOutline, estimateTransitIsochrone, sanitizeNetwork, TRANSIT_NETWORK_PATH, type TransitNetwork } from '@/lib/transit';

/**
 * - `ready`: exact area; `estimated`: public transport estimate (no key);
 * - `key-refused`, `quota`: PRIM failed, estimate shown meanwhile;
 * - `outside`: public transport out of Île-de-France; `failed`: service unavailable
 *   (both: straight line at average speed meanwhile).
 */
export type IsochroneStatus = 'loading' | 'ready' | 'estimated' | 'outside' | Exclude<IsochroneErrorCode, 'no-key'>;

const SOURCE = 'appartri-isochrones';

type TravelPlace = Place & { travel: NonNullable<Place['travel']> };
const hasTravel = (place: Place): place is TravelPlace => place.travel !== undefined;

export class IsochroneManager {
  private isochrones: Record<string, Isochrone> = {};
  /** Status of each place's isochrone, for the parameters (key) it was computed with. */
  private statuses = new globalThis.Map<string, { key: string; status: IsochroneStatus }>();
  private places: Place[] = [];
  private running: { id: string; key: string; controller: AbortController } | null = null;
  private ready: Promise<void>;
  private apiKey = '';
  private network: Promise<TransitNetwork | null> | null = null;
  /** Cycling speed (advanced settings): part of a cycling area's key. */
  private bikeKmh = DEFAULT_BIKE_KMH;
  private synced = false;

  constructor(
    private map: Map | null,
    private onStatusChange: () => void,
  ) {
    this.ready = Promise.all([loadIsochrones(), loadPrimApiKey()]).then(([stored, apiKey]) => {
      this.isochrones = stored;
      this.apiKey = apiKey;
    });
    if (map) {
      const addLayers = () => {
        map.addSource(SOURCE, { type: 'geojson', data: this.geoJson() });
        // Below the areas and markers: a light violet patch with a dashed outline.
        const before = map.getLayer('zones-fill') ? 'zones-fill' : undefined;
        map.addLayer({ id: 'isochrones-fill', type: 'fill', source: SOURCE, paint: { 'fill-color': '#a28bf5', 'fill-opacity': 0.18 } }, before);
        map.addLayer(
          { id: 'isochrones-line', type: 'line', source: SOURCE, paint: { 'line-color': '#6b4fd8', 'line-width': 2, 'line-dasharray': [2, 1] } },
          before,
        );
      };
      if (map.isStyleLoaded()) addLayers();
      else map.once('load', addLayers);
    }
  }

  /** PRIM (Île-de-France Mobilités) covers Île-de-France only: no request about another city. */
  get primKey(): string {
    return getPagePack() === 'idf' ? this.apiKey : '';
  }

  status(placeId: string): IsochroneStatus | undefined {
    return this.statuses.get(placeId)?.status;
  }

  /** The PRIM API key (public transport), saved locally. */
  async primApiKey(): Promise<string> {
    await this.ready;
    return this.apiKey;
  }

  /** Saves a new PRIM API key and computes again the public transport areas not exact yet. */
  async setPrimApiKey(key: string): Promise<void> {
    await this.ready;
    this.apiKey = key.trim();
    await savePrimApiKey(this.apiKey);
    for (const place of this.places) {
      if (place.travel?.mode === 'transit' && this.statuses.get(place.id)?.status !== 'ready' && this.running?.id !== place.id) {
        this.statuses.delete(place.id);
      }
    }
    this.onStatusChange();
    void this.next();
  }

  /** The rail network, loaded once (only when a place uses public transport). */
  private loadNetwork(): Promise<TransitNetwork | null> {
    this.network ??= pageJson(TRANSIT_NETWORK_PATH)
      .then(sanitizeNetwork)
      .catch(() => null);
    return this.network;
  }

  /** True when the place's stored area should be computed (again). */
  private needsWork(place: TravelPlace): boolean {
    if (this.statuses.has(place.id)) return false;
    const isochrone = this.isochrones[place.id];
    // An estimate is replaced by PRIM's exact area once a key is given (tried once per page).
    return !isochrone || (isochrone.estimate === true && this.primKey !== '');
  }

  /** New cycling speed: the cycling areas are computed again. */
  setBikeKmh(kmh: number): void {
    if (kmh === this.bikeKmh) return;
    this.bikeKmh = kmh;
    // Before the first sync the places are not known yet (syncing none would drop every area).
    if (this.synced) void this.sync(this.places);
  }

  /** Brings the stored isochrones in line with the places: drops old ones, fetches missing ones. */
  async sync(places: Place[]): Promise<void> {
    this.places = places;
    this.synced = true;
    await this.ready;
    const wanted = new globalThis.Map(places.filter(hasTravel).map((p) => [p.id, isochroneKey(p, this.bikeKmh)]));

    let changed = false;
    for (const id of Object.keys(this.isochrones)) {
      if (wanted.get(id) !== this.isochrones[id]!.key) {
        delete this.isochrones[id];
        changed = true;
      }
    }
    for (const [id, { key }] of [...this.statuses]) if (wanted.get(id) !== key) this.statuses.delete(id);
    for (const [id, key] of wanted) {
      const isochrone = this.isochrones[id];
      if (!isochrone || this.statuses.has(id) || (isochrone.estimate && this.apiKey)) continue;
      this.statuses.set(id, { key, status: isochrone.estimate ? 'estimated' : 'ready' });
    }
    if (changed) await saveIsochrones(this.isochrones);
    this.updateLayer();

    // The running request is for a place that changed or disappeared: cancel it.
    if (this.running && wanted.get(this.running.id) !== this.running.key) {
      this.running.controller.abort();
      this.running = null;
    }
    this.onStatusChange();
    void this.next();
  }

  private async next(): Promise<void> {
    if (this.running) return;
    const place = this.places.filter(hasTravel).find((p) => this.needsWork(p));
    if (!place) return;
    const key = isochroneKey(place, this.bikeKmh);
    const controller = new AbortController();
    this.running = { id: place.id, key, controller };
    this.statuses.set(place.id, { key, status: 'loading' });
    this.onStatusChange();
    try {
      const { isochrone, status } = await this.compute(place, controller.signal);
      if (this.running?.key !== key) return;
      this.statuses.set(place.id, { key, status });
      if (isochrone) {
        this.isochrones[place.id] = isochrone;
        await saveIsochrones(this.isochrones);
        this.updateLayer();
      }
    } catch {
      if (controller.signal.aborted) return;
      // Retried when the place or the key changes, or the page is reopened; scoring falls back to a straight line.
      this.statuses.set(place.id, { key, status: 'failed' });
    } finally {
      if (this.running?.key === key) this.running = null;
      this.onStatusChange();
      void this.next();
    }
  }

  /** Area of a place, and the status to show. Throws on network / service errors (abort included). */
  private async compute(place: TravelPlace, signal: AbortSignal): Promise<{ isochrone?: Isochrone; status: IsochroneStatus }> {
    if (place.travel.mode !== 'transit') return { isochrone: await fetchIsochrone(place, fetch, signal, Date.now(), '', this.bikeKmh), status: 'ready' };

    let primError: IsochroneStatus | undefined;
    if (this.primKey) {
      try {
        return { isochrone: await fetchIsochrone(place, fetch, signal, Date.now(), this.primKey), status: 'ready' };
      } catch (error) {
        if (signal.aborted) throw error;
        // Refused key or quota: said so. Other failures (outside its area, service down): the estimate speaks.
        if (error instanceof IsochroneError && (error.code === 'key-refused' || error.code === 'quota')) primError = error.code;
      }
    }
    const network = await this.loadNetwork();
    if (signal.aborted) throw new Error('aborted');
    if (!network) return { status: 'failed' };
    const discs = estimateTransitIsochrone(network, place.lngLat, place.travel.minutes);
    if (!discs) return { status: 'outside' };
    return {
      isochrone: { key: isochroneKey(place), rings: [], discs, at: Date.now(), estimate: true },
      status: primError ?? 'estimated',
    };
  }

  private geoJson(): GeoJSON.FeatureCollection {
    const close = (ring: [number, number][]) => [...ring, ring[0]!];
    const feature = (placeId: string, polygon: [number, number][][]) => ({
      type: 'Feature' as const,
      properties: { placeId },
      geometry: { type: 'Polygon' as const, coordinates: polygon.map(close) },
    });
    return {
      type: 'FeatureCollection',
      features: Object.entries(this.isochrones).flatMap(([id, isochrone]) => [
        ...isochrone.rings.map((ring) => feature(id, [ring])),
        // Public transport estimate: the circles merged into one outline, like the other areas.
        ...discsOutline(isochrone.discs ?? []).map((polygon) => feature(id, polygon)),
      ]),
    };
  }

  private updateLayer(): void {
    (this.map?.getSource(SOURCE) as GeoJSONSource | undefined)?.setData(this.geoJson());
    document.body.dataset.isochrones = String(Object.keys(this.isochrones).length);
  }
}

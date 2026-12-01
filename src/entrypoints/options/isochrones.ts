/**
 * Isochrones of the places with a travel time (MAP-03): fetched from the IGN service when a
 * place gets or changes its travel time, stored for the content scripts, drawn on the map.
 * One request at a time; a request is cancelled when its place changes again.
 */
import type { GeoJSONSource, Map } from 'maplibre-gl';
import { fetchIsochrone, isochroneKey, type Isochrone } from '@/lib/isochrone';
import type { Place } from '@/lib/profile';
import { loadIsochrones, saveIsochrones } from '@/lib/storage';

export type IsochroneStatus = 'loading' | 'ready' | 'error';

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

  constructor(
    private map: Map | null,
    private onStatusChange: () => void,
  ) {
    this.ready = loadIsochrones().then((stored) => {
      this.isochrones = stored;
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

  status(placeId: string): IsochroneStatus | undefined {
    return this.statuses.get(placeId)?.status;
  }

  /** Brings the stored isochrones in line with the places: drops old ones, fetches missing ones. */
  async sync(places: Place[]): Promise<void> {
    this.places = places;
    await this.ready;
    const wanted = new globalThis.Map(places.filter(hasTravel).map((p) => [p.id, isochroneKey(p)]));

    let changed = false;
    for (const id of Object.keys(this.isochrones)) {
      if (wanted.get(id) !== this.isochrones[id]!.key) {
        delete this.isochrones[id];
        changed = true;
      }
    }
    for (const [id, { key }] of [...this.statuses]) if (wanted.get(id) !== key) this.statuses.delete(id);
    for (const [id, key] of wanted) if (this.isochrones[id]) this.statuses.set(id, { key, status: 'ready' });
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
    const place = this.places.filter(hasTravel).find((p) => !this.isochrones[p.id] && this.statuses.get(p.id)?.status !== 'error');
    if (!place) return;
    const key = isochroneKey(place);
    const controller = new AbortController();
    this.running = { id: place.id, key, controller };
    this.statuses.set(place.id, { key, status: 'loading' });
    this.onStatusChange();
    try {
      const isochrone = await fetchIsochrone(place, fetch, controller.signal);
      if (this.running?.key !== key) return;
      this.isochrones[place.id] = isochrone;
      this.statuses.set(place.id, { key, status: 'ready' });
      await saveIsochrones(this.isochrones);
      this.updateLayer();
    } catch {
      if (controller.signal.aborted) return;
      // Retried when the place changes or the page is reopened; scoring falls back to a straight line.
      this.statuses.set(place.id, { key, status: 'error' });
    } finally {
      if (this.running?.key === key) this.running = null;
      this.onStatusChange();
      void this.next();
    }
  }

  private geoJson(): GeoJSON.FeatureCollection {
    return {
      type: 'FeatureCollection',
      features: Object.entries(this.isochrones).flatMap(([id, isochrone]) =>
        isochrone.rings.map((ring) => ({
          type: 'Feature' as const,
          properties: { placeId: id },
          geometry: { type: 'Polygon' as const, coordinates: [[...ring, ring[0]!]] },
        })),
      ),
    };
  }

  private updateLayer(): void {
    (this.map?.getSource(SOURCE) as GeoJSONSource | undefined)?.setData(this.geoJson());
    document.body.dataset.isochrones = String(Object.keys(this.isochrones).length);
  }
}

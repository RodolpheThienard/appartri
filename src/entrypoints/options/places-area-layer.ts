/**
 * Draws the places' area (zone of shape `places`: where every place is within its time or
 * distance) on the settings map, as an image over the intersection of the places' boxes, in the
 * zone's color (teal wanted, red avoided). Recomputed when the places, their reachable areas or
 * the zone change.
 */
import type { Map, ImageSource } from 'maplibre-gl';
import type { Isochrone } from '@/lib/isochrone';
import { placesAreaMask } from '@/lib/places-area';
import type { Place, Zone } from '@/lib/profile';

const SOURCE = 'appartri-places-area';
const LAYER = 'places-area';
const COLORS = { include: [60, 200, 180], exclude: [255, 107, 107] } as const;

export class PlacesAreaLayer {
  private key = '';

  constructor(private map: Map | null) {}

  /** `zone`: the places' area of the profile, if any. */
  update(zone: Zone | undefined, places: readonly Place[], isochrones: Record<string, Isochrone>, bikeKmh?: number): void {
    const map = this.map;
    const key = JSON.stringify([zone?.kind, places.map((p) => [p.id, p.lngLat, p.maxDistanceKm, p.travel]), places.map((p) => isochrones[p.id]?.key ?? ''), bikeKmh]);
    if (key === this.key) return;
    this.key = key;
    const mask = zone ? placesAreaMask(places, isochrones, undefined, bikeKmh) : null;
    document.body.dataset.placesArea = !zone ? 'none' : mask && mask.filled > 0 ? 'drawn' : 'empty';
    if (!map) return;
    const apply = () => {
      if (!mask || mask.filled === 0) {
        if (map.getLayer(LAYER)) map.removeLayer(LAYER);
        if (map.getSource(SOURCE)) map.removeSource(SOURCE);
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = mask.width;
      canvas.height = mask.height;
      const context = canvas.getContext('2d')!;
      const image = context.createImageData(mask.width, mask.height);
      const [r, g, b] = COLORS[zone!.kind];
      mask.data.forEach((inside, i) => {
        if (!inside) return;
        image.data.set([r, g, b, 110], i * 4);
      });
      context.putImageData(image, 0, 0);
      const url = canvas.toDataURL();
      const source = map.getSource(SOURCE) as ImageSource | undefined;
      if (source) source.updateImage({ url, coordinates: mask.corners });
      else {
        map.addSource(SOURCE, { type: 'image', url, coordinates: mask.corners });
        // Under the drawn areas' outlines, above the places' reachable areas.
        map.addLayer({ id: LAYER, type: 'raster', source: SOURCE, paint: { 'raster-resampling': 'linear', 'raster-opacity': 1 } }, map.getLayer('zones-fill') ? 'zones-fill' : undefined);
      }
    };
    if (map.isStyleLoaded()) apply();
    else map.once('idle', apply);
  }
}

/**
 * The places' area (a zone of shape `places`): where every place is within its travel time or
 * distance, i.e. the intersection of their reachable areas, the most restrictive of them. Scoring
 * tests a listing directly (isInZone); this draws it for the settings map, as a mask sampled on a
 * grid over the intersection of the places' bounding boxes (no polygon clipping needed).
 */
import { isPointInPolygon, type LngLat } from './geo';
import { fallbackDistanceKm, isochroneKey, type Isochrone } from './isochrone';
import type { Place } from './profile';
import { fromMercator, toMercator } from './raster';

/** West, south, east, north (degrees). */
type Box = [number, number, number, number];

const KM_PER_DEGREE = 111.32;

function circleBox(center: LngLat, km: number): Box {
  const dLat = km / KM_PER_DEGREE;
  const dLng = km / (KM_PER_DEGREE * Math.cos((center[1] * Math.PI) / 180));
  return [center[0] - dLng, center[1] - dLat, center[0] + dLng, center[1] + dLat];
}

/** Bounding box of what a place reaches (its isochrone when current, else its distance circle). */
export function placeBox(place: Place, isochrones: Record<string, Isochrone> | undefined, bikeKmh?: number): Box {
  const isochrone = place.travel ? isochrones?.[place.id] : undefined;
  if (place.travel && isochrone && isochrone.key === isochroneKey({ lngLat: place.lngLat, travel: place.travel }, bikeKmh)) {
    const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
    const grow = ([w, s, e, n]: Box) => {
      box[0] = Math.min(box[0], w);
      box[1] = Math.min(box[1], s);
      box[2] = Math.max(box[2], e);
      box[3] = Math.max(box[3], n);
    };
    for (const ring of isochrone.rings) for (const [lng, lat] of ring) grow([lng, lat, lng, lat]);
    for (const [lng, lat, meters] of isochrone.discs ?? []) grow(circleBox([lng, lat], meters / 1000));
    if (Number.isFinite(box[0])) return box;
  }
  return circleBox(place.lngLat, place.travel ? fallbackDistanceKm(place.travel, bikeKmh) : place.maxDistanceKm);
}

export interface PlacesAreaMask {
  width: number;
  height: number;
  /** 1 where every place is reached, row by row from the north-west corner. */
  data: Uint8Array;
  /** NW, NE, SE, SW corners, for a map image source. */
  corners: [LngLat, LngLat, LngLat, LngLat];
  /** Share of the cells inside (0: the places have no common area). */
  filled: number;
}

/**
 * The places' area on a grid of at most `maxSide` cells a side (Web Mercator); null without places
 * or common box. Each place paints the cells it reaches (its discs, rings or distance circle cover
 * only their own cells), then the cells every place painted are kept: testing every cell against
 * every disc of a public transport area took seconds.
 */
export function placesAreaMask(places: readonly Place[], isochrones: Record<string, Isochrone> | undefined, maxSide = 300, bikeKmh?: number): PlacesAreaMask | null {
  if (places.length === 0) return null;
  const box = places.map((place) => placeBox(place, isochrones, bikeKmh)).reduce((a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
  if (box[0] >= box[2] || box[1] >= box[3]) return null;
  const [west, north] = toMercator([box[0], box[3]]);
  const [east, south] = toMercator([box[2], box[1]]);
  const cell = Math.max(east - west, north - south) / maxSide;
  const width = Math.max(1, Math.ceil((east - west) / cell));
  const height = Math.max(1, Math.ceil((north - south) / cell));
  const reached = new Uint8Array(width * height);
  const counts = new Uint8Array(width * height);
  const colOf = (x: number) => (x - west) / cell - 0.5;
  const rowOf = (y: number) => (north - y) / cell - 0.5;
  const range = (from: number, to: number, size: number): [number, number] => [Math.max(0, Math.ceil(from)), Math.min(size - 1, Math.floor(to))];

  /** Cells whose center is within `meters` of `center` (Mercator scale at that latitude). */
  const paintCircle = (center: LngLat, meters: number) => {
    const [cx, cy] = toMercator(center);
    const r = meters / Math.cos((center[1] * Math.PI) / 180);
    const [r0, r1] = range(rowOf(cy + r), rowOf(cy - r), height);
    const [c0, c1] = range(colOf(cx - r), colOf(cx + r), width);
    const rr = r * r;
    for (let row = r0; row <= r1; row++) {
      const dy = north - (row + 0.5) * cell - cy;
      for (let col = c0; col <= c1; col++) {
        const dx = west + (col + 0.5) * cell - cx;
        if (dx * dx + dy * dy <= rr) reached[row * width + col] = 1;
      }
    }
  };
  /** Cells whose center is inside the ring (tested within the ring's box only). */
  const paintRing = (ring: readonly LngLat[]) => {
    const points = ring.map(toMercator);
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    const [r0, r1] = range(rowOf(Math.max(...ys)), rowOf(Math.min(...ys)), height);
    const [c0, c1] = range(colOf(Math.min(...xs)), colOf(Math.max(...xs)), width);
    for (let row = r0; row <= r1; row++) {
      const y = north - (row + 0.5) * cell;
      for (let col = c0; col <= c1; col++) {
        if (isPointInPolygon([west + (col + 0.5) * cell, y], points)) reached[row * width + col] = 1;
      }
    }
  };

  for (const place of places) {
    reached.fill(0);
    const isochrone = place.travel ? isochrones?.[place.id] : undefined;
    if (place.travel && isochrone && isochrone.key === isochroneKey({ lngLat: place.lngLat, travel: place.travel }, bikeKmh)) {
      for (const [lng, lat, meters] of isochrone.discs ?? []) paintCircle([lng, lat], meters);
      for (const ring of isochrone.rings) paintRing(ring);
    } else {
      paintCircle(place.lngLat, (place.travel ? fallbackDistanceKm(place.travel, bikeKmh) : place.maxDistanceKm) * 1000);
    }
    for (let i = 0; i < counts.length; i++) counts[i] = counts[i]! + reached[i]!;
  }

  const data = new Uint8Array(width * height);
  let inside = 0;
  for (let i = 0; i < counts.length; i++) {
    if (counts[i] === places.length) {
      data[i] = 1;
      inside++;
    }
  }
  const x1 = west + width * cell;
  const y1 = north - height * cell;
  return {
    width,
    height,
    data,
    corners: [fromMercator(west, north), fromMercator(x1, north), fromMercator(x1, y1), fromMercator(west, y1)],
    filled: inside / (width * height),
  };
}

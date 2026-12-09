/**
 * Public transport estimate without an API key (DATA-01): the Île-de-France rail network
 * shipped with the extension (website/data/v1/idf/transit.json) and the routing on it.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { LngLat } from '@/lib/geo';
import { isInIsochrone, sanitizeIsochrones, type Disc } from '@/lib/isochrone';
import { isPointInPolygon } from '@/lib/geo';
import { MAX_WALK, discsOutline, estimateTransitIsochrone, sanitizeNetwork, stationTimes, type TransitNetwork } from '@/lib/transit';

const network = sanitizeNetwork(JSON.parse(readFileSync(resolve(import.meta.dirname, '../../website/data/v1/idf/transit.json'), 'utf8')))!;

const CHATELET: LngLat = [2.347, 48.8583];
const LA_DEFENSE: LngLat = [2.2389, 48.8919];
const NATION: LngLat = [2.3959, 48.8484];
const VERSAILLES_RG: LngLat = [2.1347, 48.8];
const CDG_AIRPORT: LngLat = [2.5711, 49.004];
const LYON: LngLat = [4.8357, 45.764];

const inside = (origin: LngLat, minutes: number, point: LngLat) =>
  isInIsochrone(point, { rings: [], discs: estimateTransitIsochrone(network, origin, minutes)! });

describe('rail network file', () => {
  it('is valid, small and covers Île-de-France', () => {
    expect(network.stations.length / 2).toBeGreaterThan(800);
    expect(network.lines.length).toBeGreaterThan(80);
    for (const name of ['1', '14', 'A', 'B', 'T3a', 'P']) expect(network.lines.some((l) => l.n === name)).toBe(true);
    expect(readFileSync(resolve(import.meta.dirname, '../../website/data/v1/idf/transit.json')).length).toBeLessThan(150_000);
  });

  it('rejects broken files', () => {
    expect(sanitizeNetwork(null)).toBeNull();
    expect(sanitizeNetwork({ v: 2 })).toBeNull();
    const broken = { v: 1, date: '20261208', source: '', stations: [2.3, 48.8], lines: [{ n: 'x', s: [5, 60], e: [0, 0, 60] }] };
    expect(sanitizeNetwork(broken)!.lines).toHaveLength(0);
  });
});

describe('estimated public transport times', () => {
  it('reaches places at realistic times from Châtelet', () => {
    expect(inside(CHATELET, 15, NATION)).toBe(true);
    expect(inside(CHATELET, 25, LA_DEFENSE)).toBe(true);
    expect(inside(CHATELET, 12, LA_DEFENSE)).toBe(false);
    expect(inside(CHATELET, 30, VERSAILLES_RG)).toBe(false);
    expect(inside(CHATELET, 50, VERSAILLES_RG)).toBe(true);
    expect(inside(CHATELET, 35, CDG_AIRPORT)).toBe(false);
    expect(inside(CHATELET, 60, CDG_AIRPORT)).toBe(true);
  });

  it('starts with a walk to the stations, no longer than the max walk', () => {
    const times = stationTimes(network, CHATELET, 30 * 60)!;
    const reached = [...times].filter(Number.isFinite);
    expect(reached.length).toBeGreaterThan(20);
    expect(Math.min(...reached)).toBeLessThan(5 * 60);
    expect(MAX_WALK).toBe(1200);
  });

  it('gives nothing outside the network', () => {
    expect(estimateTransitIsochrone(network, LYON, 30)).toBeNull();
    expect(stationTimes(network, LYON, 3600)).toBeNull();
  });

  it('keeps the area light: discs, no disc inside another', () => {
    const discs = estimateTransitIsochrone(network, CHATELET, 45)!;
    expect(discs.length).toBeLessThan(1000);
    expect(JSON.stringify(discs).length).toBeLessThan(40_000);
    // The first one is the walk from the place itself.
    expect(discs.some(([lng, lat]) => lng === CHATELET[0] && lat === CHATELET[1])).toBe(true);
  });

  it('works on a tiny network: wait, ride, walk', () => {
    // Two stations 10 km apart, one line: 5 min wait (+1 min to the platform), 10 min ride.
    const tiny: TransitNetwork = { v: 1, date: 'x', source: '', stations: [2.3, 48.85, 2.4365, 48.85], lines: [{ n: 'X', s: [0, 300], e: [0, 1, 600] }] };
    const times = stationTimes(tiny, [2.3, 48.85], 3600)!;
    expect(times[0]).toBe(0);
    expect(times[1]).toBe(960);
    expect(stationTimes(tiny, [2.3, 48.85], 900)![1]).toBe(Infinity);
    // 20 min: 4 min left at the far station → a 4 min walking disc (240 s × 1 m/s).
    const discs = estimateTransitIsochrone(tiny, [2.3, 48.85], 20)!;
    expect(discs).toContainEqual([2.4365, 48.85, 240]);
  });
});

describe('estimated isochrones in storage', () => {
  it('keeps discs and the estimate flag, drops bad discs', () => {
    const stored = sanitizeIsochrones({
      w: { key: 'k', rings: [], discs: [[2.3, 48.8, 500], [2.3, 99, 500], [2.3, 48.8, -1]], at: 1, estimate: true },
      empty: { key: 'k', rings: [], discs: [], at: 1 },
    });
    expect(stored).toEqual({ w: { key: 'k', rings: [], discs: [[2.3, 48.8, 500]], at: 1, estimate: true } });
  });

});

describe('outline of the estimate (map)', () => {
  /** Inside the polygon: in its outer ring, not in a hole. */
  const inOutline = (polygons: LngLat[][][], point: LngLat) =>
    polygons.some(([outer, ...holes]) => isPointInPolygon(point, outer!) && !holes.some((h) => isPointInPolygon(point, h)));

  it('merges overlapping circles into one shape, keeps apart ones apart', () => {
    const near: Disc[] = [[2.35, 48.85, 500], [2.356, 48.85, 500]]; // ~440 m apart
    expect(discsOutline(near)).toHaveLength(1);
    const apart: Disc[] = [[2.35, 48.85, 300], [2.40, 48.85, 300]]; // ~3.7 km apart
    expect(discsOutline(apart)).toHaveLength(2);
    expect(discsOutline([])).toEqual([]);
  });

  it('keeps holes inside a ring of circles', () => {
    const ring: Disc[] = Array.from({ length: 48 }, (_, k) => {
      const a = (2 * Math.PI * k) / 48;
      return [2.35 + 0.03 * Math.cos(a), 48.85 + 0.02 * Math.sin(a), 400];
    });
    const [polygon] = discsOutline(ring);
    expect(polygon!.length).toBe(2); // outer ring + hole
    expect(inOutline([polygon!], [2.35, 48.85])).toBe(false);
    expect(inOutline([polygon!], [2.38, 48.85])).toBe(true);
  });

  it('follows the real estimate closely, with few points', () => {
    const discs = estimateTransitIsochrone(network, CHATELET, 45)!;
    const started = performance.now();
    const polygons = discsOutline(discs);
    expect(performance.now() - started).toBeLessThan(500);
    const points = polygons.flat().reduce((n, ring) => n + ring.length, 0);
    expect(points).toBeLessThan(15_000);
    // Same answer as the discs on a sample of points, away from the edges.
    let agree = 0;
    let total = 0;
    for (let lng = 2.0; lng <= 2.7; lng += 0.02) {
      for (let lat = 48.65; lat <= 49.05; lat += 0.02) {
        total++;
        if (inOutline(polygons, [lng, lat]) === isInIsochrone([lng, lat], { rings: [], discs })) agree++;
      }
    }
    expect(agree / total).toBeGreaterThan(0.97);
  });
});

describe('Bordeaux network', () => {
  const bordeaux = sanitizeNetwork(JSON.parse(readFileSync(resolve(import.meta.dirname, '../../website/data/v1/bordeaux/transit.json'), 'utf8')))!;

  it('estimates a 30 min public transport area from the Comédie (trams, buses, TER)', () => {
    const discs = estimateTransitIsochrone(bordeaux, [-0.5751, 44.8425], 30)!;
    expect(discs.length).toBeGreaterThan(10);
    // Gare Saint-Jean, ~2.5 km away on tram C, is reached.
    expect(discs.some(([lng, lat, r]) => Math.hypot((lng + 0.5562) * 79_000, (lat - 44.8259) * 111_000) <= r)).toBe(true);
  });

  it('takes the buses: Saint-Médard-en-Jalles, far from the tram, reaches beyond its walk', () => {
    expect(estimateTransitIsochrone(bordeaux, [-0.7186, 44.8961], 30)!.length).toBeGreaterThan(10);
  });

  it('gives the walk alone far from any stop but inside the network area, nothing outside it', () => {
    // In the pine forest west of Martignas: no stop within 20 min on foot.
    const minutes = 30;
    expect(estimateTransitIsochrone(bordeaux, [-0.85, 44.83], minutes)).toEqual([[-0.85, 44.83, 1800]]);
    expect(estimateTransitIsochrone(bordeaux, [4.835, 45.76], minutes)).toBeNull();
  });

  it('is light', () => {
    expect(readFileSync(resolve(import.meta.dirname, '../../website/data/v1/bordeaux/transit.json')).length).toBeLessThan(200_000);
  });
});

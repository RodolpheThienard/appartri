/**
 * Public transport times without an API key: an estimate from the Île-de-France rail network
 * (metro, RER, Transilien / TER, tram, cable car), built from the IDFM open timetables by
 * scripts/build-transit-network.mjs and shipped with the extension (src/public/transit/idf.json,
 * ~65 KB, loaded by the settings page only).
 *
 * Model: walk to nearby stations, wait half the time between departures (weekday morning),
 * ride, change (walk between close stations), walk to the destination. Buses are not included;
 * with a PRIM API key the exact calculator is used instead (see isochrone.ts).
 *
 * The result is an isochrone made of discs: walking circles around the place and around every
 * station reached in time (radius: the time left).
 */
import type { DataFile } from './data-pack';
import { distanceKm, isPointInPolygon, METERS_PER_DEGREE_LAT, type LngLat } from './geo';
import type { Disc } from './isochrone';

export interface TransitLine {
  /** Route short name ("A", "14", "T3a"): for debugging. */
  n: string;
  /** Boarding stations and their average wait (s), flat: [station, wait, station, wait…]. */
  s: number[];
  /** Hops, flat: [from station, to station, ride time (s)…]. */
  e: number[];
}

export interface TransitNetwork {
  v: 1;
  /** Timetable day it was built from (YYYYMMDD). */
  date: string;
  source: string;
  /** Station positions, flat: [lng, lat, lng, lat…]. */
  stations: number[];
  lines: TransitLine[];
}

export const TRANSIT_NETWORK_PATH: DataFile = 'transit.json';

/** Walking speed (m/s, 4.5 km/h) and street detour over the straight line. */
const WALK_SPEED = 1.25;
const DETOUR = 1.25;
/** Longest walk to the first station or from the last one (s). */
export const MAX_WALK = 20 * 60;
/**
 * A place with no station within walking distance but one within this distance (m) is still in
 * the network's area (a suburb between tram lines, buses not in the network): its area is the
 * walk alone. Farther, it is outside the city's network.
 */
const NETWORK_AREA = 15_000;
/** Changing stations on foot: up to this distance (m). */
const TRANSFER_DISTANCE = 500;
/** Reaching the platform, each time a line is boarded (s). */
const BOARDING_TIME = 60;

const walkSeconds = (meters: number) => (meters * DETOUR) / WALK_SPEED;
const walkMeters = (seconds: number) => (seconds * WALK_SPEED) / DETOUR;

const isIntArray = (value: unknown, width: number): value is number[] =>
  Array.isArray(value) && value.length % width === 0 && value.every((n) => Number.isFinite(n));

/** Validates the network file (shipped with the extension, still checked). */
export function sanitizeNetwork(input: unknown): TransitNetwork | null {
  const n = input as Partial<TransitNetwork> | null;
  if (!n || n.v !== 1 || typeof n.date !== 'string' || !isIntArray(n.stations, 2) || !Array.isArray(n.lines)) return null;
  const count = n.stations.length / 2;
  const valid = (i: number) => Number.isInteger(i) && i >= 0 && i < count;
  const lines = n.lines.filter(
    (l): l is TransitLine =>
      !!l &&
      isIntArray(l.s, 2) &&
      isIntArray(l.e, 3) &&
      l.s.every((v, i) => i % 2 === 1 || valid(v)) &&
      l.e.every((v, i) => i % 3 === 2 || valid(v)),
  );
  return { v: 1, date: n.date, source: typeof n.source === 'string' ? n.source : '', stations: n.stations, lines };
}

interface Graph {
  stations: LngLat[];
  /** Adjacency per node: flat [to, cost…]. Nodes: stations first, then (line, station) pairs. */
  edges: number[][];
}

const graphs = new WeakMap<TransitNetwork, Graph>();

function buildGraph(network: TransitNetwork): Graph {
  const cached = graphs.get(network);
  if (cached) return cached;
  const stations: LngLat[] = [];
  for (let i = 0; i < network.stations.length; i += 2) stations.push([network.stations[i]!, network.stations[i + 1]!]);
  const edges: number[][] = stations.map(() => []);

  for (const line of network.lines) {
    // One node per station the line serves.
    const nodes = new Map<number, number>();
    const node = (station: number) => {
      let id = nodes.get(station);
      if (id === undefined) {
        id = edges.length;
        edges.push([]);
        nodes.set(station, id);
        edges[id]!.push(station, 0); // getting off
      }
      return id;
    };
    for (let i = 0; i < line.e.length; i += 3) edges[node(line.e[i]!)]!.push(node(line.e[i + 1]!), line.e[i + 2]!);
    for (let i = 0; i < line.s.length; i += 2) {
      const station = line.s[i]!;
      if (nodes.has(station)) edges[station]!.push(nodes.get(station)!, line.s[i + 1]! + BOARDING_TIME);
    }
  }
  // Changes on foot between close stations (grid of ~1 km cells to avoid comparing all pairs).
  const cells = new Map<string, number[]>();
  const cell = ([lng, lat]: LngLat) => [Math.floor(lng * 70), Math.floor(lat * 110)];
  stations.forEach((p, i) => {
    const key = cell(p).join();
    const list = cells.get(key);
    if (list) list.push(i);
    else cells.set(key, [i]);
  });
  stations.forEach((p, i) => {
    const [cx, cy] = cell(p);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const j of cells.get(`${cx! + dx},${cy! + dy}`) ?? []) {
          if (j === i) continue;
          const meters = distanceKm(p, stations[j]!) * 1000;
          if (meters <= TRANSFER_DISTANCE) edges[i]!.push(j, walkSeconds(meters));
        }
      }
    }
  });
  const graph = { stations, edges };
  graphs.set(network, graph);
  return graph;
}

/** Binary heap of [cost, node]. */
class Queue {
  private items: [number, number][] = [];
  get size() {
    return this.items.length;
  }
  push(item: [number, number]) {
    const a = this.items;
    a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p]![0] <= a[i]![0]) break;
      [a[p], a[i]] = [a[i]!, a[p]!];
      i = p;
    }
  }
  pop(): [number, number] {
    const a = this.items;
    const top = a[0]!;
    const last = a.pop()!;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l]![0] < a[m]![0]) m = l;
        if (r < a.length && a[r]![0] < a[m]![0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i]!, a[m]!];
        i = m;
      }
    }
    return top;
  }
}

/**
 * Fastest time (s) from `origin` to each station, within `maxSeconds` (Infinity beyond), or
 * null when no station is within walking distance (outside the network).
 */
export function stationTimes(network: TransitNetwork, origin: LngLat, maxSeconds: number): Float64Array | null {
  const graph = buildGraph(network);
  const best = new Float64Array(graph.edges.length).fill(Infinity);
  const queue = new Queue();
  const walkLimit = Math.min(maxSeconds, MAX_WALK);
  graph.stations.forEach((station, i) => {
    const seconds = walkSeconds(distanceKm(origin, station) * 1000);
    if (seconds <= walkLimit) {
      best[i] = seconds;
      queue.push([seconds, i]);
    }
  });
  if (queue.size === 0) return null;
  while (queue.size > 0) {
    const [cost, node] = queue.pop();
    if (cost > best[node]!) continue;
    const out = graph.edges[node]!;
    for (let k = 0; k < out.length; k += 2) {
      const next = cost + out[k + 1]!;
      const to = out[k]!;
      if (next <= maxSeconds && next < best[to]!) {
        best[to] = next;
        queue.push([next, to]);
      }
    }
  }
  return best.subarray(0, graph.stations.length);
}

/**
 * Area reachable from `origin` within `minutes` by public transport (estimate), as discs;
 * the walk alone when no station is within walking distance (but one is in the network's area),
 * null outside the network.
 */
export function estimateTransitIsochrone(network: TransitNetwork, origin: LngLat, minutes: number): Disc[] | null {
  const max = minutes * 60;
  const graph = buildGraph(network);
  const times = stationTimes(network, origin, max);
  if (!times) {
    const near = graph.stations.some((station) => distanceKm(origin, station) * 1000 <= NETWORK_AREA);
    return near ? [[origin[0], origin[1], Math.round(walkMeters(max))]] : null;
  }
  // Walking all the way, then from each station reached with time left.
  const discs: { center: LngLat; radius: number }[] = [{ center: origin, radius: walkMeters(max) }];
  times.forEach((t, i) => {
    const left = Math.min(max - t, MAX_WALK);
    if (left >= 60) discs.push({ center: graph.stations[i]!, radius: walkMeters(left) });
  });
  // Drop circles inside bigger ones (most of them near the place), biggest first. A circle can
  // only be inside a kept one whose center is closer than that one's radius: station circles
  // (at most MAX_WALK) are looked up in a grid of cells a bit wider than that, the few bigger
  // ones (the walk from the place) are all tried.
  discs.sort((a, b) => b.radius - a.radius);
  const kept: typeof discs = [];
  const big: typeof discs = [];
  const reach = walkMeters(MAX_WALK);
  // Cells of `reach` and a margin (degrees of longitude shrink away from the place's latitude).
  const cellLat = (reach * 1.1) / METERS_PER_DEGREE_LAT;
  const cellLng = cellLat / Math.cos((origin[1] * Math.PI) / 180);
  const grid = new Map<string, typeof discs>();
  const cellOf = ([lng, lat]: LngLat) => [Math.floor(lng / cellLng), Math.floor(lat / cellLat)] as const;
  const inside = (d: (typeof discs)[number], k: (typeof discs)[number]) =>
    // The north–south gap alone rules most pairs out before the full distance.
    Math.abs(k.center[1] - d.center[1]) * METERS_PER_DEGREE_LAT + d.radius <= k.radius && distanceKm(k.center, d.center) * 1000 + d.radius <= k.radius;
  for (const d of discs) {
    const [cx, cy] = cellOf(d.center);
    let covered = big.some((k) => inside(d, k));
    for (let dx = -1; dx <= 1 && !covered; dx++) {
      for (let dy = -1; dy <= 1 && !covered; dy++) covered = (grid.get(`${cx + dx},${cy + dy}`) ?? []).some((k) => inside(d, k));
    }
    if (covered) continue;
    kept.push(d);
    if (d.radius > reach) big.push(d);
    else {
      const key = `${cx},${cy}`;
      const list = grid.get(key);
      if (list) list.push(d);
      else grid.set(key, [d]);
    }
  }
  return kept.map((d): Disc => [d.center[0], d.center[1], Math.round(d.radius)]);
}

/**
 * Outline of the union of discs, for the map: polygons (outer ring, then holes), like the
 * walking / driving areas. The discs are drawn on a grid (cells of ~1/400 of the area's width,
 * 40 m at least), the grid's outline is traced, then simplified; small holes and specks are
 * left out (the discs stay the reference for scoring).
 */
export function discsOutline(discs: readonly Disc[]): LngLat[][][] {
  if (discs.length === 0) return [];
  // Local metric projection around the area's center.
  const lat0 = discs.reduce((sum, d) => sum + d[1], 0) / discs.length;
  const mLat = 111_320;
  const mLng = mLat * Math.cos((lat0 * Math.PI) / 180);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [lng, lat, r] of discs) {
    const x = lng * mLng;
    const y = lat * mLat;
    minX = Math.min(minX, x - r);
    maxX = Math.max(maxX, x + r);
    minY = Math.min(minY, y - r);
    maxY = Math.max(maxY, y + r);
  }
  const cell = Math.max(40, Math.max(maxX - minX, maxY - minY) / 400);
  // One empty cell all around, so every outline closes inside the grid.
  const ox = minX - cell;
  const oy = minY - cell;
  const width = Math.ceil((maxX - minX) / cell) + 3;
  const height = Math.ceil((maxY - minY) / cell) + 3;
  const inside = new Uint8Array(width * height);
  for (const [lng, lat, r] of discs) {
    const cx = (lng * mLng - ox) / cell;
    const cy = (lat * mLat - oy) / cell;
    const rc = r / cell;
    for (let j = Math.max(1, Math.floor(cy - rc)); j <= Math.min(height - 2, Math.ceil(cy + rc)); j++) {
      const dy = j + 0.5 - cy;
      const half = Math.sqrt(Math.max(0, rc * rc - dy * dy));
      for (let i = Math.max(1, Math.ceil(cx - half - 0.5)); i <= Math.min(width - 2, Math.floor(cx + half - 0.5)); i++) {
        inside[i + j * width] = 1;
      }
    }
  }

  // Boundary edges, inside on the left (outer rings counter-clockwise, holes clockwise).
  const vw = width + 1;
  const outgoing = new Map<number, number[]>();
  const add = (fi: number, fj: number, ti: number, tj: number) => {
    const from = fi + fj * vw;
    const list = outgoing.get(from);
    if (list) list.push(ti + tj * vw);
    else outgoing.set(from, [ti + tj * vw]);
  };
  for (let j = 1; j < height - 1; j++) {
    for (let i = 1; i < width - 1; i++) {
      if (!inside[i + j * width]) continue;
      if (!inside[i + (j - 1) * width]) add(i, j, i + 1, j);
      if (!inside[i + 1 + j * width]) add(i + 1, j, i + 1, j + 1);
      if (!inside[i + (j + 1) * width]) add(i + 1, j + 1, i, j + 1);
      if (!inside[i - 1 + j * width]) add(i, j + 1, i, j);
    }
  }
  const rings: [number, number][][] = [];
  // Each vertex has as many edges in as out: a walk from `start` can only end back there.
  for (const start of [...outgoing.keys()]) {
    while ((outgoing.get(start)?.length ?? 0) > 0) {
      const ring: [number, number][] = [];
      let at = start;
      for (;;) {
        const next = outgoing.get(at);
        if (!next?.length) break;
        ring.push([at % vw, Math.floor(at / vw)]);
        at = next.pop()!;
        if (at === start) break;
      }
      rings.push(ring);
    }
  }

  const toLngLat = ([i, j]: [number, number]): LngLat => [
    Math.round(((ox + i * cell) / mLng) * 1e5) / 1e5,
    Math.round(((oy + j * cell) / mLat) * 1e5) / 1e5,
  ];
  const area = (ring: [number, number][]) =>
    ring.reduce((sum, [x1, y1], k) => {
      const [x2, y2] = ring[(k + 1) % ring.length]!;
      return sum + x1 * y2 - x2 * y1;
    }, 0) / 2;
  const outers: { ring: LngLat[]; holes: LngLat[][] }[] = [];
  const holes: LngLat[][] = [];
  for (const raw of rings) {
    const a = area(raw);
    const squareMeters = Math.abs(a) * cell * cell;
    // Small gaps between station circles would clutter the shape with outlines: dropped (holes
    // under 1 km², specks under 0.03 km², i.e. a disc of ~100 m).
    if (a > 0 ? squareMeters < 30_000 : squareMeters < 1_000_000) continue;
    const ring = simplify(raw, 0.8).map(toLngLat);
    if (ring.length < 3) continue;
    if (a > 0) outers.push({ ring, holes: [] });
    else holes.push(ring);
  }
  for (const hole of holes) outers.find((o) => isPointInPolygon(hole[0]!, o.ring))?.holes.push(hole);
  return outers.map((o) => [o.ring, ...o.holes]);
}

/** Douglas–Peucker on a closed ring (grid units), smoothing the grid's staircase. */
function simplify(ring: [number, number][], tolerance: number): [number, number][] {
  if (ring.length <= 4) return ring;
  // Split at the point farthest from the first one, simplify both halves.
  const first = ring[0]!;
  let far = 0;
  let farDist = -1;
  ring.forEach(([x, y], k) => {
    const d = (x - first[0]) ** 2 + (y - first[1]) ** 2;
    if (d > farDist) (farDist = d), (far = k);
  });
  const run = (points: [number, number][]): [number, number][] => {
    if (points.length <= 2) return points;
    const [ax, ay] = points[0]!;
    const [bx, by] = points[points.length - 1]!;
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let worst = 0;
    let index = 0;
    for (let k = 1; k < points.length - 1; k++) {
      const [px, py] = points[k]!;
      const d = Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len;
      if (d > worst) (worst = d), (index = k);
    }
    if (worst <= tolerance) return [points[0]!, points[points.length - 1]!];
    return [...run(points.slice(0, index + 1)).slice(0, -1), ...run(points.slice(index))];
  };
  const a = run(ring.slice(0, far + 1));
  const b = run([...ring.slice(far), first]);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

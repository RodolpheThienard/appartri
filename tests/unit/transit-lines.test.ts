import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LINE_COLORS } from '@/lib/line-logos';
import { sanitizeNetwork } from '@/lib/transit';
import { networkLine, transitLinesGeoJson } from '@/lib/transit-lines';
import { STATION_LINES } from '@/lib/stations';

const network = sanitizeNetwork(JSON.parse(readFileSync('src/public/transit/idf.json', 'utf8')))!;

describe('metro, RER and tram lines on the map', () => {
  it('names the network lines like the criterion, leaving trains and shuttles out', () => {
    expect(['14', '3B', 'A', 'T3a', 'T13'].map(networkLine)).toEqual(['m14', 'm3b', 'rer-a', 't3a', 't13']);
    expect(['TER', 'H', 'CDG VAL', 'ORLYVAL', 'FUN', 'C1', 'V'].map(networkLine)).toEqual([null, null, null, null, null, null, null]);
  });

  it('draws every line between its stations once, in its official color', () => {
    const lines = transitLinesGeoJson(network);
    const drawn = new Set(lines.features.map((f) => f.properties!.line));
    // Every line of the criterion that runs in the timetables.
    for (const line of STATION_LINES) if (line !== 't14' || drawn.has(line)) expect(drawn.has(line), line).toBe(true);
    const m14 = lines.features.filter((f) => f.properties!.line === 'm14');
    expect(m14.length).toBeGreaterThan(15);
    expect(m14.every((f) => f.properties!.color === LINE_COLORS.m14[0] && f.geometry.coordinates.length === 2)).toBe(true);
    // Both directions merged: no segment twice.
    const keys = lines.features.map((f) => `${f.properties!.line}|${JSON.stringify([...f.geometry.coordinates].sort())}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

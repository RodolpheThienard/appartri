import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LINE_COLORS } from '@/lib/line-logos';
import { sanitizeNetwork } from '@/lib/transit';
import { mainBusLinesGeoJson, networkLine, transitLinesGeoJson } from '@/lib/transit-lines';
import { stationLinesOf } from '@/lib/stations';

const network = sanitizeNetwork(JSON.parse(readFileSync('website/data/v1/idf/transit.json', 'utf8')))!;

describe('metro, RER and tram lines on the map', () => {
  it('names the network lines like the criterion, leaving trains and shuttles out', () => {
    expect(['14', '3B', 'A', 'T3a', 'T13'].map(networkLine)).toEqual(['m14', 'm3b', 'rer-a', 't3a', 't13']);
    expect(['TER', 'H', 'CDG VAL', 'ORLYVAL', 'FUN', 'C1', 'V'].map(networkLine)).toEqual([null, null, null, null, null, null, null]);
  });

  it('draws every line between its stations once, in its official color', () => {
    const lines = transitLinesGeoJson(network);
    const drawn = new Set(lines.features.map((f) => f.properties!.line));
    // Every line of the criterion that runs in the timetables.
    for (const line of stationLinesOf('paris')) if (line !== 't14' || drawn.has(line)) expect(drawn.has(line), line).toBe(true);
    const m14 = lines.features.filter((f) => f.properties!.line === 'm14');
    expect(m14.length).toBeGreaterThan(15);
    expect(m14.every((f) => f.properties!.color === LINE_COLORS.m14[0] && f.geometry.coordinates.length === 2)).toBe(true);
    // Both directions merged: no segment twice.
    const keys = lines.features.map((f) => `${f.properties!.line}|${JSON.stringify([...f.geometry.coordinates].sort())}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('Bordeaux lines on the map', () => {
  it('draws the trams A to F in their colors, not the trains and river shuttles', () => {
    const bordeaux = sanitizeNetwork(JSON.parse(readFileSync('website/data/v1/bordeaux/transit.json', 'utf8')))!;
    const features = transitLinesGeoJson(bordeaux).features;
    const drawn = new Set(features.map((f) => f.properties!.line));
    expect([...drawn].sort()).toEqual(stationLinesOf('bordeaux'));
    expect(features.find((f) => f.properties!.line === 'bdx-tb')!.properties!.color).toBe(LINE_COLORS['bdx-tb'][0]);
    // Trains and shuttles still count for travel times.
    expect(bordeaux.lines.length).toBeGreaterThan(drawn.size);
  });

  it('has the main bus lines (Lianes) apart, never among the metro or tram lines; Paris has none', () => {
    const bordeaux = sanitizeNetwork(JSON.parse(readFileSync('website/data/v1/bordeaux/transit.json', 'utf8')))!;
    const lianes = new Set(mainBusLinesGeoJson(bordeaux).features.map((f) => f.properties!.line));
    expect([...lianes].sort((a, b) => Number(a) - Number(b))).toEqual(['1', '2', '4', '5', '7', '8', '9', '15', '16', '31', '35', '39']);
    // Bus 5 is not Paris metro 5.
    expect(transitLinesGeoJson(bordeaux).features.some((f) => String(f.properties!.line).startsWith('m'))).toBe(false);
    expect(mainBusLinesGeoJson(network).features).toEqual([]);
  });
});

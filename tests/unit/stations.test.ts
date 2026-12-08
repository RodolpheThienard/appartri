import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { describeReason, linesText } from '@/lib/badge';
import { DEFAULT_THRESHOLDS, sanitizeProfile } from '@/lib/profile';
import { scoreListing } from '@/lib/scoring';
import { defaultStationsRule, lineCity, lineName, nearestStation, sanitizeStations, sanitizeStationsRule, stationLinesOf, STATION_LINES, type StationsRule } from '@/lib/stations';

const data = sanitizeStations(JSON.parse(readFileSync('website/data/v1/idf/stations.json', 'utf8')))!;
/** Rue de Richelieu, a few minutes from Pyramides (7, 14) and Palais Royal (1, 7). */
const RICHELIEU: [number, number] = [2.3365, 48.8647];

describe('metro, RER and tram stations of my lines', () => {
  it('ships every metro, RER and tram line of Île-de-France, with named stations', () => {
    expect(data.lines).toEqual(stationLinesOf('paris'));
    expect(data.stations.length).toBeGreaterThan(700);
    const chatelet = data.stations.find((s) => s[2] === 'Châtelet')!;
    expect(chatelet.slice(3).map((i) => data.lines[i as number])).toEqual(['m1', 'm4', 'm7', 'm11', 'm14']);
  });

  it('finds the nearest station serving a line picked', () => {
    const rule: StationsRule = { minutes: 8, lines: ['m14'] };
    const found = nearestStation(data, RICHELIEU, rule);
    expect(found.status).toBe('found');
    expect(found.status === 'found' && found.station?.name).toBe('Pyramides');
    expect(found.status === 'found' && found.station?.lines).toEqual(['m14']);
    // A line far away: none within twice the time.
    expect(nearestStation(data, RICHELIEU, { minutes: 5, lines: ['t11'] })).toEqual({ status: 'found' });
    // Outside Île-de-France: no data.
    expect(nearestStation(data, [4.83, 45.76], rule)).toEqual({ status: 'outside' });
  });

  it('says it in the badge, with the lines by mode', () => {
    expect(linesText(['m7', 'm14', 'rer-a', 't3a'], 'en')).toBe('Metro 7, 14 · RER A · T3a');
    expect(linesText(['m3b'], 'fr')).toBe('Métro 3bis');
    expect(lineName('rer-b')).toBe('B');
    const context = { places: [], zones: [], thresholds: DEFAULT_THRESHOLDS, criteria: { stations: { value: { minutes: 8, lines: ['m14', 'rer-a'] } as StationsRule, dealBreaker: true, weight: 2 as const } } };
    const listing = { id: 'x', price: 1000, location: { lngLat: RICHELIEU, approximate: false, source: 'address' as const } };
    const near = scoreListing(listing, context, { stations: nearestStation(data, RICHELIEU, context.criteria.stations.value) });
    expect(describeReason(near.reasons.find((r) => r.type === 'station')!, 'en')).toMatch(/^Metro 14 \(Pyramides\): \d min on foot \(max 8\)$/);
    expect(near.color).not.toBe('red');
    const none = scoreListing(listing, context, { stations: { status: 'found' } });
    expect(none.color).toBe('red');
    expect(describeReason(none.reasons.find((r) => r.type === 'station')!, 'fr')).toContain('Aucune station de vos lignes à moins de 8 min à pied');
  });

  it('keeps the criterion in the settings, lines checked', () => {
    expect(sanitizeStationsRule({ minutes: 99, lines: ['m14', 'x', 'rer-a'] })).toEqual({ minutes: 30, lines: ['m14', 'rer-a'] });
    expect(sanitizeStationsRule({ minutes: 5, lines: [] })).toBeNull();
    const profile = sanitizeProfile({ criteria: { stations: { value: { minutes: 6, lines: ['t3a'] }, dealBreaker: false, weight: 3 } } });
    expect(profile.criteria.stations).toEqual({ value: { minutes: 6, lines: ['t3a'] }, dealBreaker: false, weight: 3 });
  });
});

describe('Bordeaux tram stations', () => {
  const bordeaux = sanitizeStations(JSON.parse(readFileSync('website/data/v1/bordeaux/stations.json', 'utf8')))!;
  /** Place de la Comédie, on tram B. */
  const COMEDIE: [number, number] = [-0.5751, 44.8425];

  it('ships the trams A to F, picked in Bordeaux only', () => {
    expect(bordeaux.lines).toEqual(stationLinesOf('bordeaux'));
    expect(stationLinesOf('bordeaux')).toEqual(['bdx-ta', 'bdx-tb', 'bdx-tc', 'bdx-td', 'bdx-te', 'bdx-tf']);
    expect(stationLinesOf('paris').some((line) => lineCity(line) === 'bordeaux')).toBe(false);
    expect(STATION_LINES.length).toBe(stationLinesOf('paris').length + stationLinesOf('bordeaux').length);
    expect(stationLinesOf('bordeaux').map(lineName)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    expect(bordeaux.stations.length).toBeGreaterThan(100);
  });

  it('finds a tram stop near a Bordeaux listing, and says nothing about Paris with it', () => {
    const found = nearestStation(bordeaux, COMEDIE, defaultStationsRule('bordeaux'));
    expect(found.status === 'found' && found.station?.lines).toContain('bdx-tb');
    expect(found.status === 'found' && found.station!.meters).toBeLessThan(300);
    expect(nearestStation(bordeaux, [2.3365, 48.8647], defaultStationsRule('bordeaux')).status).toBe('outside');
    expect(nearestStation(data, COMEDIE, defaultStationsRule('paris')).status).toBe('outside');
  });

  it('keeps a Bordeaux rule through the profile sanitizer', () => {
    expect(sanitizeStationsRule({ minutes: 5, lines: ['bdx-tc', 'oops'] })).toEqual({ minutes: 5, lines: ['bdx-tc'] });
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { describeReason } from '@/lib/badge';
import type { LngLat } from '@/lib/geo';
import { rememberLocation, resolveListingLocation } from '@/lib/locate';
import { extractStreetHints, parseStreetAnswer, pickStreetPoint, sanitizeStreetPoints, streetKey, streetUrl } from '@/lib/street';

const fixture = (name: string) => JSON.parse(readFileSync(`tests/fixtures/api/${name}`, 'utf8'));
/** Jardin des Plantes district center (75005), as the portal estimate. */
const JARDIN_DES_PLANTES: LngLat = [2.3555, 48.8435];

describe('streets and stations named in the listing (GEO-02)', () => {
  it('reads street names, capitalized, with their small words', () => {
    expect(extractStreetHints('Charmant studio meublé, situé rue Monge, dans le 5e arrondissement.').streets).toEqual(['rue Monge']);
    expect(extractStreetHints('Au calme, Rue de la Pompe. Proche av. Victor Hugo et du bd Saint-Germain').streets).toEqual([
      'rue de la Pompe',
      'avenue Victor Hugo',
      'boulevard Saint-Germain',
    ]);
    expect(extractStreetHints('Bel appartement rue du 4 Septembre Paris 2e').streets).toEqual(['rue du 4 Septembre']);
  });

  it('ignores what only looks like a street', () => {
    const hints = extractStreetHints('Côté rue calme, place de parking, cours intérieure, sur rue et sur cour.');
    expect(hints.streets).toEqual([]);
  });

  it('reads metro and train stations', () => {
    expect(extractStreetHints('À deux pas du métro Censier-Daubenton et des commerces.').stations).toEqual(['Censier-Daubenton']);
    expect(extractStreetHints('Proche Gare de Lyon, M° Bastille').stations).toEqual(['Gare de Lyon', 'Bastille']);
    expect(extractStreetHints('métro ligne 4 à proximité').stations).toEqual([]);
  });

  it('asks the Géoplateforme for a street within the postcode, a station among points of interest', () => {
    const street = new URL(streetUrl('street', 'rue Monge', '75005'));
    expect(Object.fromEntries(street.searchParams)).toMatchObject({ q: 'rue Monge', index: 'address', type: 'street', postcode: '75005' });
    expect(new URL(streetUrl('station', 'Gare de Lyon', '75012')).searchParams.get('index')).toBe('poi');
    expect(streetKey('street', 'Rue  Monge', '75005')).toBe('street|75005|rue monge');
  });

  it('keeps the street itself (not a house number, not "place Monge")', () => {
    const points = parseStreetAnswer(fixture('geopf-street-rue-monge.json'), 'street', 'rue Monge');
    expect(points.map((p) => p.name)).toEqual(['Rue Monge']);
    // A house number of the street is not the street.
    expect(parseStreetAnswer(fixture('geopf-address-rue-monge.json'), 'street', 'rue Monge')).toEqual([]);
    expect(parseStreetAnswer(fixture('geopf-address-rue-monge.json'), 'street', 'place Monge').every((p) => p.name === 'Place Monge')).toBe(true);
  });

  it('keeps stations only among points of interest of transport', () => {
    const points = parseStreetAnswer(fixture('geopf-poi-gare-de-lyon.json'), 'station', 'Gare de Lyon');
    expect(points.map((p) => p.name)).toContain('Gare de Lyon');
    expect(() => parseStreetAnswer({ nope: 1 }, 'station', 'x')).toThrow();
  });

  it('keeps a point only near the portal estimate', () => {
    const near = { lngLat: [2.3525, 48.8445] as LngLat, name: 'Rue Monge' };
    const far = { lngLat: [2.2, 48.9] as LngLat, name: 'Rue Monge' };
    expect(pickStreetPoint([[far, near]], JARDIN_DES_PLANTES)).toEqual(near);
    expect(pickStreetPoint([[far]], JARDIN_DES_PLANTES)).toBeNull();
    // Streets come before stations.
    const station = { lngLat: [2.356, 48.84] as LngLat, name: 'Censier - Daubenton' };
    expect(pickStreetPoint([[near], [station]], JARDIN_DES_PLANTES)).toEqual(near);
    expect(pickStreetPoint([[far], [station]], JARDIN_DES_PLANTES)).toEqual(station);
  });

  it('checks what the cache holds', () => {
    expect(sanitizeStreetPoints([{ lngLat: [2, 48], name: 'Rue X' }, { lngLat: 'x', name: 1 }])).toEqual([{ lngLat: [2, 48], name: 'Rue X' }]);
    expect(sanitizeStreetPoints('x')).toEqual([]);
  });

  it('remembers a street position for the result cards, as approximate', () => {
    const remembered = rememberLocation({}, 'lbc:1', { lngLat: [2.35, 48.84], approximate: true, source: 'street', label: 'Rue Monge' }, 1);
    expect(resolveListingLocation({ id: 'lbc:1' }, remembered, null)).toEqual({ lngLat: [2.35, 48.84], approximate: true, source: 'street', label: 'Rue Monge' });
  });

  it('says in the badge which street the position comes from', () => {
    expect(describeReason({ type: 'location-approximate', source: 'street', street: 'Rue Monge' }, 'en')).toBe('Approximate location: Rue Monge, named in the listing.');
    expect(describeReason({ type: 'location-approximate', source: 'street', street: 'Rue Monge' }, 'fr')).toBe('Position approximative : Rue Monge, cité dans l’annonce.');
  });
});

describe('positions remembered from an energy rating (GEO-03)', () => {
  it('stay exact when matched on the consumption figure', () => {
    const exact = rememberLocation({}, 'b:1', { lngLat: [2.35, 48.84], approximate: false, source: 'dpe', label: '5 Rue Gracieuse' }, 1);
    expect(resolveListingLocation({ id: 'b:1' }, exact, null)).toEqual({ lngLat: [2.35, 48.84], approximate: false, source: 'dpe', label: '5 Rue Gracieuse' });
    const likely = rememberLocation({}, 'b:2', { lngLat: [2.35, 48.84], approximate: true, source: 'dpe', label: '5 Rue Gracieuse' }, 1);
    expect(resolveListingLocation({ id: 'b:2' }, likely, null)?.approximate).toBe(true);
  });
});

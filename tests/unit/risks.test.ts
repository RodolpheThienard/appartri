import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { describeReason } from '@/lib/badge';
import { DEFAULT_THRESHOLDS } from '@/lib/profile';
import { parseRisks, riskLevel, risksUrl, sanitizeRisks } from '@/lib/risks';
import { scoreListing } from '@/lib/scoring';

const report = JSON.parse(readFileSync('tests/fixtures/api/georisques-rue-monge.json', 'utf8'));

describe('risks at a listing (DATA-04)', () => {
  it('asks Géorisques for the report of the position', () => {
    const url = new URL(risksUrl([2.3515, 48.8441]));
    expect(url.host).toBe('georisques.gouv.fr');
    expect(url.searchParams.get('latlon')).toBe('2.35150,48.84410');
  });

  it('reads the levels Géorisques gives at the address', () => {
    expect(riskLevel('Risque Existant - important')).toBe('high');
    expect(riskLevel('Risque Existant - faible')).toBe('low');
    expect(riskLevel('Risque Existant')).toBe('known');
    expect(riskLevel('Risque Concerne')).toBe('known');
    expect(riskLevel('Risque non Connu')).toBeNull();
    expect(riskLevel('Risque non Concerne')).toBeNull();
    expect(riskLevel(null)).toBeNull();
  });

  it('keeps what is known at the address, most serious first (rue Monge)', () => {
    expect(parseRisks(report)).toEqual([
      ['remonteeNappe', 'known'],
      ['pollutionSols', 'known'],
      ['canalisationsMatieresDangereuses', 'known'],
      ['seisme', 'low'],
      ['radon', 'low'],
    ]);
    expect(() => parseRisks({ nope: 1 })).toThrow();
  });

  it('says them in the badge, around the estimate when the position is approximate', () => {
    const context = { places: [], zones: [], thresholds: DEFAULT_THRESHOLDS, criteria: { maxPrice: { value: 2000, dealBreaker: false, weight: 2 as const } } };
    const line = (approximate: boolean, risks = parseRisks(report)) =>
      scoreListing({ id: 'x', price: 1000, location: { lngLat: [2.3515, 48.8441], approximate, source: approximate ? 'district' : 'address' } }, context, { risks: { status: 'found', risks } }).reasons.find(
        (reason) => reason.type === 'risks',
      )!;
    expect(describeReason(line(false), 'en')).toBe(
      'Risks at the address (Géorisques): rising groundwater, polluted soil nearby, hazardous materials pipeline, earthquake (low), radon (low).',
    );
    expect(describeReason(line(true, []), 'en')).toBe('Risks around the estimated position (Géorisques): none known.');
    expect(describeReason(line(false, [['inondation', 'high']]), 'fr')).toBe('Risques à l’adresse (Géorisques) : inondation (fort).');
  });

  it('checks what the cache holds', () => {
    expect(sanitizeRisks([['radon', 'low'], ['x', 'low'], ['radon', 'huge'], 'no'])).toEqual([['radon', 'low']]);
  });
});

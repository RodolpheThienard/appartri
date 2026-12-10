import { describe, expect, it } from 'vitest';
import { describeReason } from '@/lib/badge';
import type { BuildingDpe } from '@/lib/energy';
import type { LngLat } from '@/lib/geo';
import type { Listing } from '@/lib/listing';
import type { Sale } from '@/lib/market';
import { DEFAULT_THRESHOLDS, sanitizeCriteria, type ListingCriteria } from '@/lib/profile';
import { needsLocation, scoreListing, type Nearby, type Reason } from '@/lib/scoring';

const AT: LngLat = [2.35, 48.86];
const year = new Date().getFullYear();
// Ten flats sold at 10,000 €/m² this year.
const sales: Sale[] = Array.from({ length: 10 }, (_, i): Sale => [10_000, 40 + i, year * 100 + 1, 2]);
const building: BuildingDpe = {
  address: '1 Rue de Test',
  meters: 5,
  records: [
    ['D', 50, year, 1500],
    ['E', 30, year, 1200],
    ['C', 60, year, 1200],
  ],
};

const forSale = (price: number, approximate = false): Listing => ({
  id: 'l1',
  price,
  surface: 50,
  location: { lngLat: AT, approximate, source: approximate ? 'district' : 'address' },
});
const context = (criteria: ListingCriteria) => ({ places: [], zones: [], thresholds: DEFAULT_THRESHOLDS, criteria });
const page: Nearby = { listingPage: true, market: { status: 'found', sales }, risks: { status: 'found', risks: [] }, energy: { status: 'found', building } };
const find = (reasons: Reason[], type: Reason['type']) => reasons.find((r) => r.type === type);

describe('online criteria (SCORE-08)', () => {
  it('turns a listing far above the nearby sales red when a deal-breaker', () => {
    const criteria: ListingCriteria = { marketGap: { value: 10, dealBreaker: true, weight: 2 } };
    expect(needsLocation(context(criteria))).toBe(true);
    const ok = scoreListing(forSale(525_000), context(criteria), page);
    expect(ok.color).toBe('green');
    expect(find(ok.reasons, 'market')).toMatchObject({ gap: 5, limit: 10, ok: true });
    const over = scoreListing(forSale(600_000), context(criteria), page);
    expect(over.color).toBe('red');
    expect(find(over.reasons, 'market')).toMatchObject({ gap: 20, ok: false, dealBreaker: true });
    // One line only: the information line became the criterion.
    expect(over.reasons.filter((r) => r.type === 'market')).toHaveLength(1);
    expect(describeReason(find(over.reasons, 'market')!, 'en')).toContain('Over your limit (+10%): not met (deal-breaker)');
  });

  it('skips the price criterion for rentals', () => {
    const criteria: ListingCriteria = { marketGap: { value: 10, dealBreaker: true, weight: 2 }, maxPrice: { value: 2000, dealBreaker: false, weight: 2 } };
    const result = scoreListing(forSale(1500), context(criteria), page);
    expect(result.reasons.some((r) => r.type === 'market' || r.type === 'online-unknown')).toBe(false);
    expect(result.color).toBe('green');
  });

  it('refuses high risks, or medium ones too', () => {
    const risks: Nearby = { ...page, risks: { status: 'found', risks: [['inondation', 'medium']] } };
    const high = scoreListing(forSale(500_000), context({ risks: { value: 'high', dealBreaker: true, weight: 2 } }), risks);
    expect(high.color).toBe('green');
    const medium = scoreListing(forSale(500_000), context({ risks: { value: 'medium', dealBreaker: true, weight: 2 } }), risks);
    expect(medium.color).toBe('red');
    expect(describeReason(find(medium.reasons, 'risks')!, 'en')).toMatch(/: not met \(deal-breaker\)$/);
  });

  it('checks the energy bill of the flat, else of the building per m²', () => {
    const criteria: ListingCriteria = { energyBill: { value: 1400, dealBreaker: false, weight: 2 } };
    const own = scoreListing(forSale(500_000), context(criteria), page);
    expect(find(own.reasons, 'energy-bill')).toMatchObject({ bill: 1500, own: true, ok: false });
    expect(find(own.reasons, 'energy-records')).toBeDefined();
    const other = scoreListing({ ...forSale(500_000), surface: 40 }, context(criteria), page);
    expect(find(other.reasons, 'energy-bill')).toMatchObject({ own: false, ok: true });
    // Around a district center: the building is not known.
    const approximate = scoreListing(forSale(500_000, true), context(criteria), page);
    expect(find(approximate.reasons, 'online-unknown')).toMatchObject({ key: 'energyBill', why: 'approximate' });
  });

  it('says to open the listing on result cards, without holding green there', () => {
    const criteria: ListingCriteria = { marketGap: { value: 10, dealBreaker: true, weight: 2 }, maxPrice: { value: 600_000, dealBreaker: false, weight: 2 } };
    const card = scoreListing(forSale(500_000), context(criteria), {});
    expect(find(card.reasons, 'online-unknown')).toMatchObject({ key: 'marketGap', why: 'card' });
    expect(card.color).toBe('green');
    expect(describeReason(find(card.reasons, 'online-unknown')!, 'fr')).toBe('Prix face aux ventes voisines : ouvrez l’annonce pour vérifier');
    // On the listing page, an unknown deal-breaker keeps it from green.
    const pending = scoreListing(forSale(500_000), context(criteria), { listingPage: true, pending: ['market'] });
    expect(find(pending.reasons, 'online-unknown')).toMatchObject({ why: 'pending' });
    expect(pending.color).toBe('yellow');
  });

  it('keeps the criteria through a save', () => {
    const stored = JSON.parse(
      JSON.stringify({
        marketGap: { value: 12.4, dealBreaker: true, weight: 3 },
        risks: { value: 'medium', dealBreaker: false, weight: 1 },
        energyBill: { value: 99_999, dealBreaker: false, weight: 2 },
      }),
    );
    expect(sanitizeCriteria(stored)).toEqual({
      marketGap: { value: 12, dealBreaker: true, weight: 3 },
      risks: { value: 'medium', dealBreaker: false, weight: 1 },
      energyBill: { value: 20_000, dealBreaker: false, weight: 2 },
    });
    expect(sanitizeCriteria({ risks: { value: 'low' } })).toEqual({});
  });
});

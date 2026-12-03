import { describe, expect, it } from 'vitest';
import { condenseForCard } from '@/lib/badge';
import type { Reason, ScoreResult } from '@/lib/scoring';

const result = (reasons: Reason[], folded?: Reason[]): ScoreResult => ({ score: 86, color: 'red', reasons, ...(folded ? { folded } : {}) }) as ScoreResult;

describe('result card lines', () => {
  const met = (name: string): Reason => ({ type: 'place', name, distanceKm: 1, maxDistanceKm: 5, ok: true, dealBreaker: false });
  const price: Reason = { type: 'criterion', key: 'maxPrice', actual: 1500, limit: 2000, ok: true, dealBreaker: false };
  const tooFar: Reason = { type: 'place-travel', name: 'Work', mode: 'transit', minutes: 55, ok: false, dealBreaker: true };
  const tooSmall: Reason = { type: 'criterion', key: 'minSurface', actual: 30, limit: 40, ok: false, dealBreaker: false };
  const outside: Reason = { type: 'zone-outside-all' };

  it('keeps what fails first, in the usual order, and puts the rest behind "Show all"', () => {
    const folded: Reason = { type: 'density', perKm2: 20_000, level: 'dense' };
    const card = condenseForCard(result([met('School'), price, tooSmall, outside, tooFar], [folded]), 3);
    expect(card.reasons).toEqual([tooSmall, outside, tooFar]);
    expect(card.folded).toEqual([met('School'), price, folded]);
  });

  it('leaves short badges as they are', () => {
    const short = result([price, tooSmall]);
    expect(condenseForCard(short, 3)).toBe(short);
  });

  it('fills the free lines with what is met', () => {
    expect(condenseForCard(result([met('A'), tooSmall, met('B'), price]), 3).reasons).toEqual([met('A'), tooSmall, met('B')]);
  });
});

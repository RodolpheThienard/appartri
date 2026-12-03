import { describe, expect, it } from 'vitest';
import { guideComplete, guideSteps, showGuideOnOpen } from '@/lib/guide';
import { defaultProfile } from '@/lib/profile';

describe('getting-started guide', () => {
  const fresh = defaultProfile();
  const withPlace = { ...fresh, places: [{ id: 'w', name: 'Work', lngLat: [2.35, 48.85] as [number, number], maxDistanceKm: 3, dealBreaker: false, weight: 2 as const }] };
  const withCriterion = { ...fresh, criteria: { maxPrice: { value: 1500, dealBreaker: false, weight: 2 as const } } };

  it('ticks each step from the settings and the site access', () => {
    expect(guideSteps(fresh, false)).toEqual({ access: false, place: false, criteria: false });
    expect(guideSteps(withPlace, true)).toEqual({ access: true, place: true, criteria: false });
    expect(guideSteps({ ...fresh, zones: [{ id: 'z', name: 'Z', kind: 'include', shape: { type: 'circle', center: [2.35, 48.85], radiusKm: 1 } }] }, false).place).toBe(true);
    expect(guideSteps(withCriterion, false).criteria).toBe(true);
  });

  it('is complete with the site access and a place, an area or a criterion', () => {
    expect(guideComplete(guideSteps(withPlace, true))).toBe(true);
    expect(guideComplete(guideSteps(withCriterion, true))).toBe(true);
    expect(guideComplete(guideSteps(withPlace, false))).toBe(false);
    expect(guideComplete(guideSteps(fresh, true))).toBe(false);
  });

  it('opens by itself only when something is missing and the user did not close it', () => {
    expect(showGuideOnOpen(guideSteps(fresh, false), false)).toBe(true);
    expect(showGuideOnOpen(guideSteps(fresh, false), true)).toBe(false);
    // Already set up (an update): not shown.
    expect(showGuideOnOpen(guideSteps(withPlace, true), false)).toBe(false);
  });
});

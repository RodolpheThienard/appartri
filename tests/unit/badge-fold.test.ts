// @vitest-environment happy-dom
/**
 * Badge lines behind "Show all" (advanced settings), in a real DOM: the button unfolds them, and a
 * badge left on the page by an earlier version of the extension gets the current style sheet.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { BADGE_TAG, renderFloatingBadge } from '@/lib/badge';
import type { ScoreResult } from '@/lib/scoring';

const result: ScoreResult = {
  color: 'yellow',
  score: 67,
  reasons: [{ type: 'zone-inside', name: 'Home' }],
  folded: [{ type: 'location-manual' }, { type: 'density', perKm2: 15_600, level: 'dense' }],
};
const actions = { openSettings: () => {} };
const root = () => document.querySelector(BADGE_TAG)!.shadowRoot!;

describe('lines behind "Show all"', () => {
  beforeEach(() => {
    document.documentElement.querySelectorAll(BADGE_TAG).forEach((host) => host.remove());
  });

  it('are folded, unfolded by the button, folded again', () => {
    renderFloatingBadge(document, result, 'en', actions);
    const badge = root().querySelector('.badge')!;
    expect([...root().querySelectorAll('li.more')].map((li) => li.textContent)).toEqual(['Placed on the map by you.', 'Population density 15,600 inhab./km² (dense)']);
    expect(root().querySelector('style')!.textContent).toContain('.expanded .details li.more');
    const unfold = root().querySelector<HTMLButtonElement>('.unfold')!;
    expect(unfold.textContent).toBe('Show all (2 more)');
    expect(badge.classList.contains('expanded')).toBe(false);
    unfold.click();
    expect(badge.classList.contains('expanded')).toBe(true);
    expect(unfold.textContent).toBe('Show less');
    // Kept when the badge is drawn again.
    renderFloatingBadge(document, result, 'en', actions);
    expect(root().querySelector('.badge')!.classList.contains('expanded')).toBe(true);
    root().querySelector<HTMLButtonElement>('.unfold')!.click();
    expect(root().querySelector('.badge')!.classList.contains('expanded')).toBe(false);
  });

  it('get the current style sheet on a badge left by an earlier version', () => {
    // As an earlier version left it, extension reloaded without reloading the page.
    const host = document.createElement(BADGE_TAG);
    document.documentElement.append(host);
    const old = document.createElement('style');
    old.textContent = '.badge { color: red; }';
    host.attachShadow({ mode: 'open' }).append(old, Object.assign(document.createElement('div'), { className: 'badge floating' }));
    renderFloatingBadge(document, result, 'en', actions);
    expect(root().querySelectorAll('style')).toHaveLength(1);
    expect(root().querySelector('style')!.textContent).toContain('li.more');
    expect(root().querySelectorAll('.badge')).toHaveLength(1);
  });
});

describe('"Save" button', () => {
  it('saves the listing, then says it is saved and opens the saved listings page', () => {
    const calls: string[] = [];
    renderFloatingBadge(document, result, 'fr', { openSettings: () => {}, save: () => calls.push('save') });
    const save = () => root().querySelector<HTMLButtonElement>('.save')!;
    expect(save().textContent).toBe('Enregistrer');
    save().click();
    renderFloatingBadge(document, result, 'fr', { openSettings: () => {}, save: () => calls.push('save'), saved: true, openSaved: () => calls.push('open') });
    expect(save().textContent).toBe('Enregistrée ✓');
    save().click();
    expect(calls).toEqual(['save', 'open']);
    // No position yet: nothing to save.
    renderFloatingBadge(document, result, 'fr', { openSettings: () => {} });
    expect(root().querySelector('.save')).toBeNull();
  });
});

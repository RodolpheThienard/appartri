/**
 * Getting-started guide at the top of the settings page (opened on install): let Appartri read
 * the listing sites, add a place or an area, pick criteria, open a portal. Each step is ticked as
 * soon as it is done; the guide can be closed (remembered) and reopened from the Feedback section.
 * When it is closed, a banner still asks for the site access while it is missing.
 */
import { browser } from 'wxt/browser';
import { guideComplete, guideSteps, PORTAL_LINKS, showGuideOnOpen } from '@/lib/guide';
import type { Profile } from '@/lib/profile';
import { SITE_ORIGINS } from '@/lib/sites';
import { loadGuideHidden, saveGuideHidden, watchProfile } from '@/lib/storage';

/** Opens a sidebar section (if the user closed it) and scrolls to it. */
function openSection(name: string): HTMLElement | null {
  const section = document.querySelector<HTMLElement>(`section[data-section="${name}"]`);
  if (!section) return null;
  if (section.querySelector<HTMLElement>('.section-body')?.hidden) section.querySelector<HTMLButtonElement>('.section-toggle')?.click();
  section.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return section;
}

export async function initGuide(profile: Profile): Promise<void> {
  const guide = document.getElementById('guide');
  const banner = document.getElementById('permission-banner');
  if (!guide || !banner) return;
  const done = guide.querySelector<HTMLElement>('.guide-done');

  let current = profile;
  let access = await browser.permissions.contains({ origins: SITE_ORIGINS });
  let shown = showGuideOnOpen(guideSteps(profile, access), await loadGuideHidden());

  const render = () => {
    const steps = guideSteps(current, access);
    guide.hidden = !shown;
    for (const [name, ok] of Object.entries(steps)) guide.querySelector(`[data-step="${name}"]`)?.classList.toggle('done', ok);
    if (done) done.hidden = !guideComplete(steps);
    banner.hidden = access || shown;
    document.body.dataset.sitePermission = access ? 'granted' : 'missing';
    document.body.dataset.guide = !shown ? 'hidden' : guideComplete(steps) ? 'complete' : 'open';
  };
  const refreshAccess = async () => {
    access = await browser.permissions.contains({ origins: SITE_ORIGINS });
    render();
  };

  // permissions.request must run directly in the click handler (user gesture).
  const askAccess = () => void browser.permissions.request({ origins: SITE_ORIGINS }).then(refreshAccess);
  document.getElementById('guide-access')?.addEventListener('click', askAccess);
  document.getElementById('grant-permission')?.addEventListener('click', askAccess);
  browser.permissions.onAdded.addListener(() => void refreshAccess());
  browser.permissions.onRemoved.addListener(() => void refreshAccess());

  document.getElementById('guide-place')?.addEventListener('click', () => {
    openSection('places')?.querySelector<HTMLInputElement>('.search-input')?.focus({ preventScroll: true });
  });
  document.getElementById('guide-criteria')?.addEventListener('click', () => openSection('criteria'));
  document.getElementById('guide-links')?.replaceChildren(
    ...PORTAL_LINKS.map(([name, url]) => {
      const link = document.createElement('a');
      link.className = 'button';
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = name;
      return link;
    }),
  );
  document.getElementById('guide-hide')?.addEventListener('click', () => {
    shown = false;
    void saveGuideHidden(true);
    render();
  });
  document.getElementById('guide-show')?.addEventListener('click', () => {
    shown = true;
    void saveGuideHidden(false);
    render();
    guide.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  watchProfile((next) => {
    current = next;
    render();
  });
  render();
}

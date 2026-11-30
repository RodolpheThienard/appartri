import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { BADGE_TAG, removeBadge, renderFloatingBadge } from '@/lib/badge';
import { resolveLocale } from '@/lib/i18n';
import type { Profile } from '@/lib/profile';
import { scoreListing } from '@/lib/scoring';
import { SELOGER_MATCHES, parseSelogerDetail } from '@/lib/sites/seloger';
import { loadProfile, watchProfile } from '@/lib/storage';

export default defineContentScript({
  matches: SELOGER_MATCHES,
  runAt: 'document_idle',
  async main() {
    let profile: Profile = await loadProfile();
    let lastKey = '';

    const update = () => {
      const listing = parseSelogerDetail(document);
      if (!listing) {
        removeBadge(document);
        lastKey = '';
        return;
      }
      // Skip identical re-renders (the observer also fires for our own badge).
      const key = JSON.stringify([listing.id, listing.location, profile]);
      if (key === lastKey && document.querySelector(BADGE_TAG)) return;
      lastKey = key;
      const locale = resolveLocale(profile.language, [browser.i18n.getUILanguage(), ...navigator.languages]);
      renderFloatingBadge(document, scoreListing(listing, profile), locale, () => {
        void browser.runtime.sendMessage({ type: 'open-options' });
      });
    };

    update();
    watchProfile((next) => {
      profile = next;
      update();
    });

    // SeLoger is a single-page app: re-check when the page content changes (debounced).
    let timer: ReturnType<typeof setTimeout> | undefined;
    new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(update, 400);
    }).observe(document.documentElement, { childList: true, subtree: true });
  },
});

/**
 * Extension version (top bar) and the "Feedback" section: suggest a feature, report a bug (pages
 * of the project website, prefilled with the version and browser) and share the extension (the
 * system share sheet when the browser has one, otherwise the link is copied).
 */
import { browser } from 'wxt/browser';
import { browserLabel, feedbackUrl, WEBSITE_URL, type FeedbackKind } from '@/lib/feedback';
import { t, type Locale } from '@/lib/i18n';
import { $ } from './dom';

export function initFeedback(getLocale: () => Locale): void {
  const version = browser.runtime.getManifest().version;
  for (const element of document.querySelectorAll<HTMLElement>('[data-role="version"]')) element.textContent = `v${version}`;

  const context = { version, browser: browserLabel(navigator.userAgent) };
  for (const kind of ['idea', 'bug'] as FeedbackKind[]) {
    const link = document.querySelector<HTMLAnchorElement>(`a[data-feedback="${kind}"]`);
    if (link) link.href = feedbackUrl(kind, context);
  }

  const status = $<HTMLParagraphElement>('share-status');
  const show = (text: string) => {
    status.textContent = text;
    status.hidden = false;
  };
  $('share-extension').addEventListener('click', () => {
    void (async () => {
      const locale = getLocale();
      const text = t(locale, 'options.feedback.shareText');
      if (typeof navigator.share === 'function') {
        try {
          await navigator.share({ title: 'Appartri', text, url: WEBSITE_URL });
          return;
        } catch (error) {
          // Closed by the user: nothing to do. Otherwise fall back on copying.
          if ((error as Error).name === 'AbortError') return;
        }
      }
      try {
        await navigator.clipboard.writeText(`${text} ${WEBSITE_URL}`);
        show(t(locale, 'options.feedback.copied'));
      } catch {
        show(t(locale, 'options.feedback.copyThis', { url: WEBSITE_URL }));
      }
    })();
  });
}

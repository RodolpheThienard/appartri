/**
 * App translations, every text (settings pages). The language is chosen by the user in the
 * settings page ("auto" follows the browser language). Content scripts use badge-i18n.ts instead.
 *
 * To add a language: create `src/locales/<code>.json` with every key of `en.json`,
 * then register it in `LOCALE_CODES` / `LANGUAGE_NAMES` (i18n-core.ts) and `LOCALES` below.
 */
import en from '@/locales/en.json';
import fr from '@/locales/fr.json';
import { fill, type Locale, type MessageKey, type Messages } from './i18n-core';

export * from './i18n-core';

// `satisfies` makes the build fail if a locale misses a key, or a language has no table.
export const LOCALES = { en, fr } satisfies Record<Locale, Messages>;

/** Translates `key`; `{name}` placeholders are replaced from `params`. */
export function t(locale: Locale, key: MessageKey, params: Record<string, string | number> = {}): string {
  return fill((LOCALES[locale] as Messages)[key] ?? en[key], params);
}

/**
 * Translates static markup:
 * - `data-i18n="key"` sets the text content,
 * - `data-i18n-aria-label="key"` sets the aria-label.
 */
export function translatePage(doc: Document, locale: Locale): void {
  doc.documentElement.lang = locale;
  doc.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    el.textContent = t(locale, el.dataset.i18n as MessageKey);
  });
  doc.querySelectorAll<HTMLElement>('[data-i18n-aria-label]').forEach((el) => {
    el.setAttribute('aria-label', t(locale, el.dataset.i18nAriaLabel as MessageKey));
  });
}

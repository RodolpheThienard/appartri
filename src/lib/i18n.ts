/**
 * App translations, every text (settings pages). The language is chosen by the user in the
 * settings page ("auto" follows the browser language). Content scripts use badge-i18n.ts instead
 * (badge texts only).
 *
 * To add a language: create `src/locales/<code>.json` with every key of `en.json`,
 * then register it in `LOCALE_CODES` / `LANGUAGE_NAMES` (i18n-core.ts) and `LOADERS` below.
 */
import { addBadgeMessages } from './badge-i18n';
import { fill, type Locale, type MessageKey, type Messages } from './i18n-core';

export * from './i18n-core';

/**
 * One file per language, loaded on demand: a page only loads the language it shows.
 * `satisfies` makes the build fail if a locale misses a key, or a language has no table.
 */
const LOADERS = {
  en: () => import('@/locales/en.json'),
  fr: () => import('@/locales/fr.json'),
} satisfies Record<Locale, () => Promise<{ default: Messages }>>;

const loaded: Partial<Record<Locale, Messages>> = {};

/** Loads a language's texts (once); call it before `t` or `translatePage` with that language. */
export async function loadLocale(locale: Locale): Promise<Locale> {
  if (!loaded[locale]) {
    loaded[locale] = (await LOADERS[locale]()).default;
    // The badges drawn on these pages (saved listings, shop popups) use the same table.
    addBadgeMessages(locale, loaded[locale]);
  }
  return locale;
}

/** Translates `key` (the language must be loaded: `loadLocale`); `{name}` placeholders are replaced from `params`. */
export function t(locale: Locale, key: MessageKey, params: Record<string, string | number> = {}): string {
  return fill(loaded[locale]?.[key] ?? key, params);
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

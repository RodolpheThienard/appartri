/**
 * App translations. The language is chosen by the user in the settings page
 * ("auto" follows the browser language).
 *
 * To add a language: create `src/locales/<code>.json` with every key of `en.json`,
 * then register it in `LOCALES` and `LANGUAGE_NAMES` below.
 */
import en from '@/locales/en.json';
import fr from '@/locales/fr.json';

export type MessageKey = keyof typeof en;
type Messages = Record<MessageKey, string>;

// `satisfies` makes the build fail if a locale misses a key.
export const LOCALES = { en, fr } satisfies Record<string, Messages>;

export type Locale = keyof typeof LOCALES;
export type LanguagePreference = 'auto' | Locale;

export const DEFAULT_LOCALE: Locale = 'en';

/** Each language is shown in its own language in the selector. */
export const LANGUAGE_NAMES: Record<Locale, string> = { en: 'English', fr: 'Français' };

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && Object.hasOwn(LOCALES, value);
}

export function isLanguagePreference(value: unknown): value is LanguagePreference {
  return value === 'auto' || isLocale(value);
}

/** Picks the locale to display, from the user preference then the browser languages (e.g. "fr-FR"). */
export function resolveLocale(preference: LanguagePreference, browserLanguages: readonly string[]): Locale {
  if (preference !== 'auto') return preference;
  for (const tag of browserLanguages) {
    const base = tag.toLowerCase().split(/[-_]/)[0];
    if (isLocale(base)) return base;
  }
  return DEFAULT_LOCALE;
}

/** Translates `key`; `{name}` placeholders are replaced from `params`. */
export function t(locale: Locale, key: MessageKey, params: Record<string, string | number> = {}): string {
  const template = (LOCALES[locale] as Messages)[key] ?? en[key];
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/** Formats a number for display in the given locale. */
export function formatNumber(locale: Locale, value: number, maximumFractionDigits = 1): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits }).format(value);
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

/** Parses a decimal typed by the user, accepting "0.8" and "0,8" whatever the language. */
export function parseDecimal(value: string): number | null {
  const normalized = value.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^-?\d*\.?\d+$|^-?\d+\.$/.test(normalized)) return null;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

/** Formats a decimal for an input field ("0,8" in French), without thousands separators. */
export function formatDecimal(locale: Locale, value: number): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 2, useGrouping: false }).format(value);
}

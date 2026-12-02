/**
 * Language helpers without any translation table: the language chosen, number formats, and
 * filling a message's `{name}` placeholders. Shared by the settings pages (full tables, i18n.ts)
 * and the content scripts (badge texts only, badge-i18n.ts), so the portals' pages never load the
 * settings pages' texts.
 */
import type en from '@/locales/en.json';

export type MessageKey = keyof typeof en;
export type Messages = Record<MessageKey, string>;

/** Languages shipped (one `src/locales/<code>.json` each). */
export const LOCALE_CODES = ['en', 'fr'] as const;
export type Locale = (typeof LOCALE_CODES)[number];
export type LanguagePreference = 'auto' | Locale;

export const DEFAULT_LOCALE: Locale = 'en';

/** Each language is shown in its own language in the selector. */
export const LANGUAGE_NAMES: Record<Locale, string> = { en: 'English', fr: 'Français' };

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALE_CODES as readonly string[]).includes(value);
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

/** A message with its `{name}` placeholders replaced from `params`. */
export function fill(template: string, params: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
}

/** Formats a number for display in the given locale. */
export function formatNumber(locale: Locale, value: number, maximumFractionDigits = 1): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits }).format(value);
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

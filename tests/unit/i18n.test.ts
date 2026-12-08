// @vitest-environment happy-dom
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '@/locales/en.json';
import fr from '@/locales/fr.json';
import {
  DEFAULT_LOCALE,
  LANGUAGE_NAMES,
  LOCALE_CODES,
  formatDecimal,
  loadLocale,
  parseDecimal,
  resolveLocale,
  t,
  translatePage,
} from '@/lib/i18n';

const LOCALES = { en, fr };

beforeAll(async () => {
  for (const code of LOCALE_CODES) await loadLocale(code);
});

// Paths (not URLs): the happy-dom environment replaces the global URL class.
const localesDir = resolve(import.meta.dirname, '../../src/locales');
const manifestLocalesDir = resolve(import.meta.dirname, '../../src/public/_locales');

describe('locale files', () => {
  const reference = Object.keys(LOCALES[DEFAULT_LOCALE]).sort();

  it.each(Object.keys(LOCALES))('%s has exactly the keys of en.json, all non-empty', (code) => {
    const messages = LOCALES[code as keyof typeof LOCALES] as Record<string, string>;
    expect(Object.keys(messages).sort()).toEqual(reference);
    for (const value of Object.values(messages)) expect(value.trim()).not.toBe('');
  });

  it('every JSON file in src/locales is registered, with a display name', () => {
    const files = readdirSync(localesDir).filter((f) => f.endsWith('.json')).map((f) => f.replace('.json', ''));
    expect(files.sort()).toEqual(Object.keys(LOCALES).sort());
    expect(Object.keys(LANGUAGE_NAMES).sort()).toEqual(Object.keys(LOCALES).sort());
    expect([...LOCALE_CODES].sort()).toEqual(Object.keys(LOCALES).sort());
  });

  it('every app language has a manifest translation (_locales)', () => {
    for (const code of Object.keys(LOCALES)) {
      const messages = JSON.parse(readFileSync(resolve(manifestLocalesDir, code, 'messages.json'), 'utf8'));
      expect(messages.extDescription.message).toBeTruthy();
    }
  });
});

describe('resolveLocale', () => {
  it('uses the explicit preference', () => {
    expect(resolveLocale('fr', ['en-US'])).toBe('fr');
    expect(resolveLocale('en', ['fr-FR'])).toBe('en');
  });

  it('follows the first supported browser language in "auto" mode', () => {
    expect(resolveLocale('auto', ['fr-FR', 'en'])).toBe('fr');
    expect(resolveLocale('auto', ['de-DE', 'fr_CA', 'en'])).toBe('fr');
    expect(resolveLocale('auto', ['en-GB'])).toBe('en');
  });

  it('falls back to English', () => {
    expect(resolveLocale('auto', ['de-DE', 'ja'])).toBe('en');
    expect(resolveLocale('auto', [])).toBe('en');
  });
});

describe('translatePage', () => {
  it('translates text, aria-label and the lang attribute', () => {
    document.body.innerHTML = `
      <p data-i18n="options.subtitle"></p>
      <main data-i18n-aria-label="options.mapLabel"></main>`;
    translatePage(document, 'fr');
    expect(document.documentElement.lang).toBe('fr');
    expect(document.querySelector('p')?.textContent).toBe(t('fr', 'options.subtitle'));
    expect(document.querySelector('main')?.getAttribute('aria-label')).toBe(t('fr', 'options.mapLabel'));
  });
});

describe('decimals typed by the user', () => {
  it('accepts a dot or a comma', () => {
    expect(parseDecimal('0.8')).toBe(0.8);
    expect(parseDecimal('0,8')).toBe(0.8);
    expect(parseDecimal(' 12 ')).toBe(12);
    expect(parseDecimal(',5')).toBe(0.5);
    expect(parseDecimal('3.')).toBe(3);
  });

  it('rejects anything else', () => {
    for (const bad of ['', 'abc', '1,2,3', '1.2.3', '1e3', '--1']) expect(parseDecimal(bad)).toBeNull();
  });

  it('formats in the interface language', () => {
    expect(formatDecimal('fr', 0.8)).toBe('0,8');
    expect(formatDecimal('en', 0.8)).toBe('0.8');
    expect(formatDecimal('fr', 1500)).toBe('1500');
  });
});

describe('loading on demand', () => {
  it('translates with the loaded table of each language', () => {
    expect(t('fr', 'options.subtitle')).toBe(fr['options.subtitle']);
    expect(t('en', 'options.subtitle')).toBe(en['options.subtitle']);
  });
});

describe('placeholders', () => {
  it('replaces named placeholders and keeps unknown ones', () => {
    expect(t('en', 'options.places.defaultName', { n: 2 })).toBe('Place 2');
    expect(t('en', 'badge.placeOk', { name: 'Work' })).toContain('{distance}');
  });
});

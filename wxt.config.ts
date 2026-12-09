import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig } from 'wxt';
// @ts-expect-error plain JavaScript build helper, no types
import { badgeMessages } from './scripts/lib/badge-messages.mjs';
// @ts-expect-error plain JavaScript build helper, no types
import { maplibreWorker } from './scripts/lib/maplibre-worker.mjs';

/**
 * Firefox add-on ID. Must never change: Firefox ties the installed add-on and its stored
 * settings to it (it keeps the project's former name, Apapartri). The E2E tests rely on it too.
 */
export const GECKO_ID = 'apapartri@rodolphethienard.github.io';

/** City data packs (website/data/v1), shipped only in test builds (src/lib/data-pack.ts). */
const DATA_DIR = join(import.meta.dirname, 'website/data/v1');
const BUNDLED_DATA = process.env.WXT_BUNDLED_DATA === '1';

export default defineConfig({
  srcDir: 'src',
  hooks: {
    'build:publicAssets': (_wxt, files) => {
      if (!BUNDLED_DATA) return;
      for (const entry of readdirSync(DATA_DIR, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile() || !/\.(json|png)$/.test(entry.name) || entry.name === 'manifest.json') continue;
        const absoluteSrc = join(entry.parentPath, entry.name);
        files.push({ absoluteSrc, relativeDest: join('data', relative(DATA_DIR, absoluteSrc)) });
      }
    },
  },
  publicDir: 'src/public',
  // MV3 everywhere (WXT builds Firefox as MV2 by default).
  manifestVersion: 3,
  // MapLibre weighs ~1 MB: fine for an extension, it is loaded locally (and after the settings
  // panel: options/map-app.ts).
  vite: () => ({
    // Badge texts only in the content scripts (src/lib/badge-i18n.ts).
    // MapLibre's worker without script loading (scripts/lib/maplibre-worker.mjs).
    plugins: [badgeMessages(import.meta.dirname), maplibreWorker()],
    // No modulepreload polyfill: every supported Firefox has modulepreload.
    build: { chunkSizeWarningLimit: 1500, modulePreload: { polyfill: false } },
    // Dev server: only scan our sources (not the portal pages saved under tests/fixtures).
    optimizeDeps: { entries: ['src/**/*.html'] },
  }),
  // `npm run dev`: reuse one Firefox profile between runs so your settings are kept, and keep
  // the extension's storage when the dev build is reloaded or removed.
  webExt: {
    firefoxProfile: '.dev-profile/firefox',
    keepProfileChanges: true,
    firefoxPref: { 'extensions.webextensions.keepStorageOnUninstall': true },
  },
  // Sources archive (for Mozilla review): WXT ignores .gitignore here, so exclude local-only
  // material explicitly: raw portal pages saved for tests, design references.
  zip: {
    excludeSources: ['tests/fixtures/*/raw/**', 'tests/GUI/**', 'smoke-output/**', 'store/amo/screenshots/**', 'design-idea/**', '.dev-profile/**', '.claude/**', 'CLAUDE.md', 'web-ext-artifacts/**'],
  },
  manifest: ({ browser }) => ({
    name: 'Appartri',
    // Store/add-ons manager description: follows the browser language (src/public/_locales).
    description: '__MSG_extDescription__',
    default_locale: 'en',
    // Same drawing as the website's (website/assets/icon.svg); Firefox scales SVG icons.
    icons: { 48: 'icon.svg', 96: 'icon.svg' },
    permissions: ['storage'],
    // Portals the content scripts read. Optional on Firefox MV3: the settings page asks for it.
    host_permissions: ['*://*.seloger.com/*', '*://*.leboncoin.fr/*', '*://*.bienici.com/*'],
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: GECKO_ID,
              // 140 = current ESR, first version supporting data_collection_permissions.
              strict_min_version: '140.0',
              // What leaves the browser, to public data services only (no Appartri server), as
              // listed on the website's privacy page: positions of listings and places
              // (locationInfo), text read from the listing pages (websiteContent: district, street
              // named in the description, surface, energy rating), and the text typed in the
              // address and stop searches (searchTerms). Needed by the features: required.
              data_collection_permissions: { required: ['locationInfo', 'websiteContent', 'searchTerms'] },
            },
            gecko_android: { strict_min_version: '142.0' },
          },
        }
      : {}),
  }),
});

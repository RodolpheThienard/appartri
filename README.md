# Apapartri

![version](https://img.shields.io/badge/version-0.2.0-blue)

Browser extension to find an apartment using criteria **that real-estate portals don't show**: noise, sunlight, real travel times, actual energy rating, nearby sale prices, schools, shops, neighborhood vibe…

## How it works

1. **Settings on a map**: you place your key locations (work, school…), draw the areas you care about and pick your criteria, either deal-breakers or weighted.
2. **Listing scores**: on SeLoger, Leboncoin, PAP, Bien'ici…, each listing gets a colored dot and a score out of 100.
   - 🟢 matches your expectations
   - 🟡 partial match, or uncertain data
   - 🔴 at least one deal-breaker not met
3. **Explainable breakdown** on hover: which criteria raise or lower the score.

Data comes mostly from public sources (BAN, ADEME, DVF, Géorisques, IGN, INSEE, OpenStreetMap…) and settings stay stored locally in the browser.

The app is in **English** by default; the language can be changed in the settings (**Automatic**, **English**, **Français**).

## Project status

🚧 **Skeleton** — the extension installs on Firefox and shows the settings map with a language selector; no listing is scored yet.

## Development

Requirements: Node.js 22+ (see [`.nvmrc`](.nvmrc), `nvm use`), Firefox 140+.

```bash
npm install
npm run dev          # starts Firefox with the extension, hot reload
```

| Command | Purpose |
|---|---|
| `npm run build` | Firefox build in `.output/firefox-mv3` |
| `npm run zip` | Installable archive `.output/apapartri-<version>-firefox.zip` |
| `npm run compile` | TypeScript check |
| `npm test` | Unit tests (Vitest) |
| `npm run lint:ext` | Mozilla linter `web-ext lint` (after `build`) |
| `npm run test:e2e` | E2E tests in headless Firefox (`HEADLESS=0` to watch the browser, `FIREFOX_BIN=…` to pick the binary) |

Manual install in Firefox: `about:debugging#/runtime/this-firefox` → "Load Temporary Add-on…" → pick `.output/firefox-mv3/manifest.json`.

Layout:

```
src/entrypoints/      background + settings page (options/)
src/lib/              business logic (profile, storage, i18n, map style)
src/locales/          app translations, one JSON file per language
src/public/_locales/  extension description per language (manifest)
tests/unit/           Vitest tests
tests/e2e/            Selenium tests per browser
```

| Document | Content |
|---|---|
| [PLAN.md](PLAN.md) | Product vision, extension architecture, data sources, phases |
| [FEATURE.md](FEATURE.md) | Feature list with status (`todo`, `doing`, `done`, `to update`) |
| [CHANGELOG.md](CHANGELOG.md) | Version history |

## Translations

All UI text lives in `src/locales/<code>.json` (English is the reference: `en.json`). In HTML, use `data-i18n="key"` (text) or `data-i18n-aria-label="key"`; in code, `t(locale, 'key')` from `src/lib/i18n.ts`.

To add a language:
1. Copy `src/locales/en.json` to `src/locales/<code>.json` and translate every value.
2. Register it in `LOCALES` and `LANGUAGE_NAMES` in `src/lib/i18n.ts`.
3. Add `src/public/_locales/<code>/messages.json` (extension description).

The build fails if a language misses a key, and unit tests check every file.

## Versioning

The project follows [SemVer](https://semver.org/) (`MAJOR.MINOR.PATCH`). Current version: **0.2.0** ([`VERSION`](VERSION) file).

To release a version:
1. Update `VERSION` **and** `version` in `package.json` (`manifest.json` is generated from it; a unit test checks they match)
2. Move the `[Unreleased]` entries of the [CHANGELOG](CHANGELOG.md) under the new version
3. Commit, then tag: `git tag vX.Y.Z && git push --tags`

While the project is at `0.x`, the API and the settings format may change without notice.

## Stack

- WebExtensions Manifest V3 extension, cross-browser build with WXT
  - **Firefox**: from the MVP
  - **Chrome** / Chromium: V2
  - **Safari**: V2, if possible (requires macOS + Xcode)
- Automated tests on every supported browser: Vitest (unit), Selenium/geckodriver (Firefox), Playwright (Chrome), safaridriver (Safari), in GitHub Actions CI
- Map: MapLibre GL + IGN "Plan" base map (Géoplateforme, no key)
- Data: French open data APIs, OpenStreetMap

## License

To be defined.

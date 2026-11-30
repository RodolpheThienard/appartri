# Changelog

All notable changes to this project are documented here.

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versioning follows [SemVer](https://semver.org/).

## [Unreleased]

## [0.2.0] - 2026-11-30

English-first app with a user-selectable language; CI fully green.

### Added
- Translation system: one JSON file per language in `src/locales/`, English and French (I18N-02)
- Language selector in the settings page (Automatic / English / Français), saved in the profile and applied live (I18N-03)
- Localized extension description through `_locales` (I18N-04)
- Unit tests for translations (key parity, language resolution) and E2E test for switching language

### Changed
- English is now the default language of the app, code, docs and tests (I18N-01)
- Profile writes are serialized so concurrent updates cannot overwrite each other
- E2E tests load the archive matching the current version

### Fixed
- CI Firefox E2E tests: the runners have no GPU, so the map (WebGL2) never rendered. Tests now run under Xvfb with Mesa software OpenGL; the map error message is reported when it fails
- CI: the Firefox zip is uploaded as a build artifact (hidden `.output/` directory was skipped)

## [0.1.0] - 2026-11-30

First working skeleton of the Firefox extension.

### Added
- WXT extension skeleton in Manifest V3, Firefox build (CORE-01, CORE-04)
- Full-screen settings page with a MapLibre map on the IGN "Plan" base map, view remembered (MAP-01)
- Local profile storage with data validation (CORE-02, enrichment cache to come)
- Settings page opened automatically on install
- Vitest unit tests: profile, storage, `VERSION` / `package.json` / CHANGELOG consistency (CORE-08, to be extended with scoring and parsing)
- Firefox E2E tests with Selenium/geckodriver, on Firefox ESR and latest stable (CORE-10)
- GitHub Actions CI: typecheck, unit tests, build, `web-ext lint`, Firefox E2E (CORE-13)

## [0.0.2] - 2026-11-30

Final design state before the extension skeleton.

### Changed
- Target browsers: Firefox in the MVP; Chrome and Safari (if possible) in V2; cross-browser build with WXT
- Automated testing strategy (unit + E2E) for every browser, in CI

## [0.0.1] - 2026-11-30

### Added
- Product plan for the browser extension (`PLAN.md`)
- Feature tracking with statuses (`FEATURE.md`), including neighborhood vibe, activities, shops by category (supermarkets, markets) and schools by level
- `README.md`, `VERSION` file and this changelog

[Unreleased]: https://github.com/RodolpheThienard/apapartri/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/RodolpheThienard/apapartri/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/RodolpheThienard/apapartri/compare/v0.0.2...v0.1.0
[0.0.2]: https://github.com/RodolpheThienard/apapartri/compare/v0.0.1...v0.0.2
[0.0.1]: https://github.com/RodolpheThienard/apapartri/releases/tag/v0.0.1

# Appartri

![version](https://img.shields.io/badge/version-1.6.0-blue)

Browser extension to find an apartment using criteria **that real-estate portals don't show**: noise, sunlight, real travel times, actual energy rating, nearby sale prices, schools, shops, neighborhood vibe…

## How it works

1. **Settings on a map**: you add your key locations (work, school…) by address or on the map, with a max distance or a max walking, cycling, driving or public transport time (the reachable area is drawn on the map; public transport: Île-de-France, estimated from the rail network with no account needed, or exact with an optional free PRIM API key), set areas as a radius around an address or a metro / bus / tram stop, draw them, or take the area where all your places are within their time, and pick your criteria on the listing itself (budget, price per m², surface, rooms, energy class) or around it (a grocery store of a given size and price range, or bakeries, butchers, greengrocers, cheese shops, fishmongers, delicatessens, markets, or parks, pharmacies, doctors, sports facilities, swimming pools, cinemas, libraries, theatres, within N minutes on foot, Île-de-France; road, rail and air noise, Île-de-France), either deal-breakers or weighted. On a listing page, the badge also gives the price per m² against flats sold nearby for a listing for sale (DVF), with an address the energy ratings recorded in the building and the yearly energy bill they estimate (ADEME), and, when turned on in the advanced settings, the risks known at the address (Géorisques); a listing that hides its address is placed at the building of its energy rating when only one matches, or at the street or station its text names.
2. **Listing scores**: on SeLoger, Leboncoin and Bien'ici (more portals later), each listing gets a colored dot and a score out of 100.
   - 🟢 matches your expectations
   - 🟡 partial match, or uncertain data
   - 🔴 at least one deal-breaker not met
3. **Explainable breakdown** on hover: which criteria raise or lower the score.
4. **Shops around**: on a badge, **Shops around** opens the map on the listing with the grocery stores within walking distance, by price range and size, and the food shops by kind (Île-de-France).
5. **Place it yourself**: when a portal hides the address and you know where the flat is, **Place on map** on its badge, then click on the map: that position is used from then on. Or just **Save** it from its badge. The **saved listings** page (link in the “Saved listings” section) shows every listing you placed, with its link, a name and an address you can change (the address moves it), and its score out of 100 with every detail: time to your places, areas, criteria, shops and market around…
6. **Advanced settings** (top bar of the settings): how much each importance level weighs and how the 100 points are shared, which lines the badges show, the neighborhood vibe scale and the density levels, with a **Reset to defaults** button.
7. **Feedback**: in the settings, **Suggest a feature**, **Report a bug** (on [appartri.unimplemented.fr](https://appartri.unimplemented.fr/), with your version and browser filled in) or **Share Appartri**. The version is shown in the top bar.

Data comes mostly from public sources (BAN, ADEME, DVF, Géorisques, IGN, INSEE, OpenStreetMap…) and settings stay stored locally in the browser.

The app is in **English** by default; the language can be changed in the settings (**Automatic**, **English**, **Français**).

## Project status

🚧 **SeLoger, Leboncoin and Bien'ici scored** — on Firefox, set your places and areas on the map; search results and listing pages on these portals then show red / yellow / green badges with a score. Listings without coordinates (SeLoger results until opened, all of Leboncoin and Bien'ici) are placed at their district, or where you placed them yourself. Places can use walking, driving or public transport times. Every criterion works in Paris and Île-de-France; version 1.0 “Paris update” is out and in review on addons.mozilla.org, then V2 brings the big French cities and V3 all of France.

## Roadmap

```mermaid
flowchart LR
  done["Done<br/>v0.1 – 0.31"] --> v1["<b>V1</b> · Paris and Île-de-France<br/>1.0 “Paris update” on AMO, then 1.x"] --> v2["<b>V2</b> · Big cities<br/>Lyon, Marseille, Toulouse…"] --> v3["<b>V3</b> · All of France"] --> later["Later<br/>Chrome, Safari, Europe"]
  classDef done fill:#43d17a,stroke:#141414,stroke-width:2px,color:#141414
  classDef next fill:#ffd84d,stroke:#141414,stroke-width:3px,color:#141414
  classDef later fill:#fbf3e9,stroke:#141414,stroke-width:2px,color:#141414
  class done done
  class v1 next
  class v2,v3,later later
```

Details, version by version, in [ROADMAP.md](ROADMAP.md); how each feature will be built in [FEATURE.md](FEATURE.md).

## Development

Requirements: Node.js 22+ (see [`.nvmrc`](.nvmrc), `nvm use`), Firefox 140+.

```bash
npm install
npm run dev          # starts Firefox with the extension, hot reload
```

| Command | Purpose |
|---|---|
| `npm run build` | Firefox build in `.output/firefox-mv3` |
| `npm run zip` | Installable archive `.output/appartri-<version>-firefox.zip` |
| `npm run compile` | TypeScript check |
| `npm test` | Unit tests (Vitest) |
| `npm run lint:ext` | Mozilla linter `web-ext lint` (after `build`) |
| `npm run test:e2e` | E2E tests in headless Firefox (`HEADLESS=0` to watch the browser, `FIREFOX_BIN=…` to pick the binary) |
| `npm run smoke` | Smoke test on the **real** portals (after `npm run build`): one search page and one listing each, badges expected; a portal showing its anti-bot page is skipped, never worked around (`SMOKE_PORTALS=leboncoin,bienici`, `HEADLESS=0`). Runs weekly in CI; summary and failure screenshots in `smoke-output/` |
| `npm run release` | Version, tag and push (see [Versioning](#versioning)) |

## Testing the extension in Firefox

Firefox only installs extensions signed by Mozilla **permanently**; unsigned builds (ours, for now) can be loaded **temporarily** on any Firefox, or permanently on Firefox ESR / Developer Edition / Nightly.

### Temporary (any Firefox, removed when Firefox closes)

1. **Development mode** — `npm run dev`. Opens a separate Firefox profile with the extension and reloads it on every code change. Your usual Firefox profile (sign-ins, saved pages) is not used.
2. **In your own Firefox** — build with `npm run build`, then:
   1. open `about:debugging#/runtime/this-firefox`;
   2. click **Load Temporary Add-on…** and pick `.output/firefox-mv3/manifest.json` (or the `.zip`);
   3. after a new build, click **Reload** on the add-on card.

   The add-on is removed when Firefox closes; load it again next time.

### Permanent

**Option A — unsigned build on Firefox ESR, Developer Edition or Nightly** (not on regular Firefox / Beta):
1. Build the archive: `npm run zip` → `.output/appartri-<version>-firefox.zip`, or download it from a CI run: `gh run download <run-id> -n appartri-firefox`.
2. In `about:config`, set `xpinstall.signatures.required` to `false`. ⚠️ This disables the signature check for **all** add-ons in that Firefox.
3. In `about:addons`, click the ⚙️ gear → **Install Add-on From File…** → pick the `.zip`.
4. To update, install the new `.zip` the same way: same add-on ID, so your settings (places, areas…) are kept. Uninstalling the add-on deletes them.

**Option B — signed by Mozilla, works on every Firefox** (not automated yet):
1. Create an account on [addons.mozilla.org](https://addons.mozilla.org) and generate API keys ("Manage API Keys" in the developer hub).
2. Sign the build as **unlisted** (not published on the store, file for your own use):
   ```bash
   npm run build
   npx web-ext sign --channel=unlisted --source-dir .output/firefox-mv3 --api-key="$WEB_EXT_API_KEY" --api-secret="$WEB_EXT_API_SECRET"
   ```
   The signed `.xpi` lands in `web-ext-artifacts/`. Each signing needs a new version number, which the release flow guarantees.
3. Open the `.xpi` in Firefox (or `about:addons` → ⚙️ → **Install Add-on From File…**). No `about:config` change needed.

Layout:

```
src/entrypoints/      background + settings page (options/)
src/lib/              business logic (profile, storage, scoring, geo, i18n, badge)
src/lib/sites/        one adapter per portal (seloger.ts, leboncoin.ts, bienici.ts) for the shared engine (content-runner.ts)
src/locales/          app translations, one JSON file per language
src/public/_locales/  extension description per language (manifest)
tests/unit/           Vitest tests
tests/e2e/            Selenium tests per browser
tests/fixtures/       anonymized portal pages (raw/ saved pages stay local, git-ignored)
```

Portal fixtures: save real pages from your browser (Ctrl+S, "Web Page, complete") into `tests/fixtures/<site>/raw/` (never committed); unit tests check the adapters against them when present. The committed fixtures are generated by `python3 tests/fixtures/make-<site>-fixtures.py`.

Adding a portal: write `src/lib/sites/<site>.ts` exporting a `SiteAdapter` (`parseDetail`, `parseSearch`, `affectsListings`), an entrypoint `src/entrypoints/<site>.content.ts` calling `runContentScript(adapter)`, add its host to `host_permissions` (wxt.config.ts) and `SITE_ORIGINS` (src/lib/sites/index.ts), then fixtures and tests.

| Document | Content |
|---|---|
| [PLAN.md](PLAN.md) | Product vision, extension architecture, data sources, phases |
| [website/](website/) | Project website [appartri.unimplemented.fr](https://appartri.unimplemented.fr/) (home, feedback, privacy), served from the `gh-pages` branch: `npm run site:publish` after changing it |
| [ROADMAP.md](ROADMAP.md) | What comes next, in order: milestones with a chart |
| [FEATURE.md](FEATURE.md) | Feature list with status, and how each open item will be done |
| [CHANGELOG.md](CHANGELOG.md) | Version history |

## Your settings

Places (and their travel times), areas, listing criteria, badge thresholds, advanced settings, language, map position and which settings sections are open are saved in the extension's local storage (`browser.storage.local`, key `profile`, see [src/lib/storage.ts](src/lib/storage.ts)) on every change; listings you placed by hand are under `listingPlacements`. What the map shows is under `showStores`, `showMarkets`, `showAmenities`, `showNoise`, `showVibe` and `showDensity`, closed sections under `ui`, whether the getting-started guide was closed under `guideHidden`. Your PRIM API key (public transport times) is under `primApiKey`: it stays on this device and is not included in backups. The reachable areas of your places (`isochrones`) and the caches (listing positions, districts, answers of online sources under `apiCache`) are rebuilt when needed; **Clear cache** in the Backup section of the advanced settings page empties the caches without touching your settings.

- **Updating**: install the new `.zip` **over** the installed extension (`about:addons` → ⚙️ → **Install Add-on From File…**, or **Reload** in `about:debugging`): same add-on ID, your settings are kept (covered by an E2E test). The ID, `apapartri@rodolphethienard.github.io`, keeps the project's former name on purpose: changing it would make Firefox treat the extension as a new add-on, without your settings. Older settings formats are converted automatically.
- **Uninstalling the extension deletes them** (export them first, see Backup below).
- **Temporary install** (`about:debugging`): Firefox removes the add-on and its storage when it closes, unless `extensions.webextensions.keepStorageOnUninstall` is `true` in `about:config`.
- **`npm run dev`**: uses a persistent Firefox profile in `.dev-profile/` (git-ignored) with that preference set, so settings survive between dev sessions.
- **Backup**: on the **Advanced settings** page, **Export settings** writes `appartri-settings-<date>.json` with all your settings (profile, placed listings, what the map shows, closed sections; not the caches, never the PRIM API key); **Import settings** restores it (after confirmation). Use it before reinstalling or to move to another computer. Imported files are validated: invalid entries are dropped, older formats are converted.

## Privacy

No account, no tracking, no Appartri server: settings stay in the browser, and only public data services are asked (IGN, ADEME, Etalab DVF, Géorisques, Île-de-France Mobilités), each with what its answer needs. The manifest declares it to Firefox (`data_collection_permissions`: location, website content, search terms). Details: [appartri.unimplemented.fr/privacy](https://appartri.unimplemented.fr/privacy/), source [website/privacy/index.html](website/privacy/index.html); update both when adding an online source.

## Performance

The extension aims to stay invisible on CPU and memory: the settings page (with the map) only runs when open; on SeLoger, the content script parses the page's embedded data once, ignores page changes that do not touch result cards (carousels, ads), works when the browser is idle, and keeps its caches bounded (1,000 listing positions, 2,000 districts, 500 placed listings). With listing criteria only (no place, no area), nothing is geocoded at all. Set `debug: true` in the extension storage to expose an update counter (`data-appartri-updates` on `<html>`), used by the performance test.

## Design

Neo-brutalist style: cream background, thick ink borders, hard offset shadows, flat vibrant colors, [Space Grotesk](https://fonts.google.com/specimen/Space+Grotesk) (OFL, bundled via `@fontsource-variable/space-grotesk`). All colors are CSS tokens at the top of [src/entrypoints/options/style.css](src/entrypoints/options/style.css) (light and dark); the badge injected on portals ([src/lib/badge.ts](src/lib/badge.ts)) uses the same palette and always stays light. Local design references can go in `design-idea/` (git-ignored).

## Translations

Settings sections: each `<section class="panel <name>" data-section="<name>" data-title-key="<i18n key>">` in [index.html](src/entrypoints/options/index.html), with a `.section-toggle` header and a `.section-body`, is collapsible and gets its entry in the section menu automatically ([sections.ts](src/entrypoints/options/sections.ts)); give it a `--section-color` in the stylesheet.

All UI text lives in `src/locales/<code>.json` (English is the reference: `en.json`). In HTML, use `data-i18n="key"` (text) or `data-i18n-aria-label="key"`; in code, `t(locale, 'key')` from `src/lib/i18n.ts`.

To add a language:
1. Copy `src/locales/en.json` to `src/locales/<code>.json` and translate every value.
2. Register it in `LOCALES` and `LANGUAGE_NAMES` in `src/lib/i18n.ts`.
3. Add `src/public/_locales/<code>/messages.json` (extension description).

The build fails if a language misses a key, and unit tests check every file.

## Versioning

The project follows [SemVer](https://semver.org/) (`MAJOR.MINOR.PATCH`). Current version: **1.6.0** ([`VERSION`](VERSION) file).

**Every push to `main` is a release.** Commit your work with a line under `## [Unreleased]` in the [CHANGELOG](CHANGELOG.md), then:

```bash
npm run release              # patch: 0.3.0 → 0.3.1 (fixes, docs, small changes)
npm run release -- minor     # 0.3.0 → 0.4.0 (new features)
npm run release -- major     # breaking changes (after 1.0)
```

The script ([scripts/release.mjs](scripts/release.mjs)) checks that the tree is clean, you are on `main` and `[Unreleased]` is not empty; bumps `VERSION`, `package.json` (from which `manifest.json` is generated) and this README; moves `[Unreleased]` under the new version; runs the typecheck and unit tests; commits `Release vX.Y.Z`, tags `vX.Y.Z` and pushes both. `--no-push` stops before pushing.

A `pre-push` hook ([.githooks/pre-push](.githooks/pre-push), enabled by `npm install`) refuses to push a `main` commit that does not carry its `v<VERSION>` tag. Bypass only if you really need to: `git push --no-verify`.

While the project is at `0.x`, the API and the settings format may change without notice.

## Stack

- WebExtensions Manifest V3 extension, cross-browser build with WXT
  - **Firefox**: from the MVP
  - **Chrome** / Chromium: V2
  - **Safari**: V2, if possible (requires macOS + Xcode)
- Automated tests on every supported browser: Vitest (unit), Selenium/geckodriver (Firefox), Playwright (Chrome), safaridriver (Safari), in GitHub Actions CI
- Map: MapLibre GL + IGN "Plan" base map (Géoplateforme, no key)
- Data: French open data APIs, OpenStreetMap
- City data packs (COVER-04): the data below is not shipped with the extension; it is downloaded from the website (`website/data/v1/<pack>/`, GitHub Pages) when a city is picked, checked against `website/data/v1/manifest.json` (SHA-256) and kept in the browser ([src/lib/data-pack.ts](src/lib/data-pack.ts)). The build scripts write the pack named by `PACK` (`idf` by default, `bordeaux`; regions in [scripts/lib/regions.mjs](scripts/lib/regions.mjs)); after rebuilding one, run `npm run data:manifest` and publish the website (`npm run site:publish`) **before** releasing an extension that needs it. Test builds (`WXT_BUNDLED_DATA=1`, used by `npm run test:e2e`) ship the packs instead
- Monthly refresh: `scripts/refresh-packs.sh` downloads the GTFS feeds and the Geofabrik OpenStreetMap extracts (~1.1 GB) and rebuilds the rail networks, stations, stop search, shops and vibe of every pack, then the manifest; OSM extracts are read by [scripts/osm-extract.py](scripts/osm-extract.py) (pyosmium), no Overpass server needed. The workflow [data-packs.yml](.github/workflows/data-packs.yml) runs it on the 1st of each month and opens a pull request when the data changed (tests passed); noise and density (yearly sources) are rebuilt by hand
- Bordeaux pack: `PACK=bordeaux npm run transit:network -- <TBM GTFS dir>,<SNCF GTFS dir>` and `PACK=bordeaux node scripts/build-stations-gtfs.mjs <TBM GTFS dir>` (trams A–F, TER, river shuttles; GTFS from transport.data.gouv.fr), `PACK=bordeaux npm run noise:map -- --gpkg BORDEAUX_METROPOLE_DONNEES_DU_BRUIT_2024.gpkg --coverage <communes.geojson> --indicator lden|ln --out noise-lden|noise-ln --source "Cartes de bruit stratégiques 2024, Bordeaux Métropole"` ([Bordeaux Métropole open data](https://opendata.bordeaux-metropole.fr/explore/dataset/met_cartes_bruit/), 150 MB; communes: `https://geo.api.gouv.fr/epcis/243300316/communes?format=geojson&geometry=contour`), `PACK=bordeaux npm run density:map -- carreaux_200m_met.csv`, `PACK=bordeaux npm run shops:data` and `PACK=bordeaux npm run vibe:map` (`OVERPASS_URL=…` for another Overpass instance)
- Public transport: Île-de-France rail network in [website/data/v1/idf/transit.json](website/data/v1/idf/transit.json), built from the [IDFM GTFS](https://transport.data.gouv.fr/datasets/reseau-urbain-et-interurbain-dile-de-france-mobilites) (© Île-de-France Mobilités, Licence Mobilités). To refresh it, download and unzip `IDFM-gtfs.zip` (~150 MB), then run `npm run transit:network -- <unzipped dir>` (about 20 s)
- Metro, RER and tram stations with their lines in [website/data/v1/idf/stations.json](website/data/v1/idf/stations.json) (~30 KB), built from the IDFM open dataset [arrêts et lignes associées](https://data.iledefrance-mobilites.fr/explore/dataset/arrets-lignes/) (Licence Mobilités): export it as JSON filtered on the Metro, RapidTransit and Tramway modes (~0.4 MB, see the header of [scripts/build-stations.mjs](scripts/build-stations.mjs)), then `npm run stations:data -- <file>`
- Noise: road, rail and air noise of Île-de-France in [website/data/v1/idf/](website/data/v1/idf/) (`noise-*`), day (Lden) and night (Ln): 25 m maps for the Grand Paris, 50 m for the rest of the region, built by `npm run noise:map -- --input <unzipped maps dir> --coverage <communes.geojson> --indicator lden|ln --out <name> [--cell 50] [--peb <PEB dir>] [--under <finer map>]` (the Île-de-France maps `--out noise-outer-lden` with `--under noise-lden`, and `noise-ln`: the Grand Paris pixels are left to the finer maps) (see the header of [scripts/build-noise.mjs](scripts/build-noise.mjs) for the sources: DRIEAT, Cerema, DDT 77 / 95 strategic noise maps 2022 and DGAC PEB, Licence Ouverte 2.0; communes: `https://geo.api.gouv.fr/epcis/200054781/communes?format=geojson&geometry=contour` for the Grand Paris, `https://geo.api.gouv.fr/departements/<code>/communes?format=geojson&geometry=contour` for the region)
- Gradient maps (noise, vibe, density) can be re-encoded losslessly without their sources: `node scripts/repack-png.mjs [--under <finer.png>] <map.png>…`
- Population density: inhabitants per km² within 300 m, on a ~200 m gradient map of Île-de-France in [website/data/v1/idf/density.png](website/data/v1/idf/density.png), from the [INSEE Filosofi 2021 200 m grid](https://www.insee.fr/fr/statistiques/8735162) (Licence Ouverte). To refresh it, download `Filosofi2021_carreaux_200m_csv.zip` (~90 MB), unzip it and run `npm run density:map -- carreaux_200m_met.csv` (about 15 s)
- Neighborhood vibe: bars and places to eat within 200 m, and those open after midnight (OSM opening hours), on ~100 m gradient maps of Île-de-France in [website/data/v1/idf/](website/data/v1/idf/) (`vibe*`), from [OpenStreetMap](https://www.openstreetmap.org/copyright) (© OpenStreetMap contributors, ODbL). To refresh it, run `npm run vibe:map` (one Overpass API query; or pass a saved CSV response)
- Shops: Île-de-France supermarkets, chain convenience stores, food shops (bakeries, greengrocers, butchers, cheese shops, fishmongers, delicatessens) markets with their days, parks, pharmacies, doctors, sports facilities, public swimming pools, cinemas, libraries and theatres (Paris market days from the city's [Marchés découverts](https://opendata.paris.fr/explore/dataset/marches-decouverts/) open data, ODbL) in [website/data/v1/idf/shops.json](website/data/v1/idf/shops.json), from [OpenStreetMap](https://www.openstreetmap.org/copyright) (© OpenStreetMap contributors, ODbL). Size and price range by brand are in [src/lib/supermarkets.ts](src/lib/supermarkets.ts). To refresh the list, run `npm run shops:data` (one Overpass API query; or pass a saved Overpass JSON response)

## License

[PolyForm Noncommercial 1.0.0](LICENSE.md) — source-available, not "open source" in the OSI sense:

- ✅ use, study, change and share Appartri for any **noncommercial** purpose (personal use, research, teaching, nonprofits, public bodies);
- ✅ reuse its code in your own noncommercial project, **crediting it**: keep the line `Required Notice: Copyright 2026 Rodolphe Thienard (https://github.com/RodolpheThienard/appartri)` and the license (or its URL) with every copy;
- ❌ no commercial use or resale. For a commercial license, [open an issue](https://github.com/RodolpheThienard/appartri/issues).

Third-party data shipped with the extension (OpenStreetMap, IDFM, DRIEAT) and the website fonts keep their own licenses: see [NOTICE.md](NOTICE.md).

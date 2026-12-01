# Features

Feature tracking for the extension. See [PLAN.md](PLAN.md) for context.

**Statuses**: `todo` · `doing` · `done` · `to update`

| Status | Meaning |
|---|---|
| `todo` | Not started |
| `doing` | In progress |
| `done` | Finished |
| `to update` | Done but needs rework (bug, changed requirement, site changed…) |

Phases: **MVP**, **V1**, **V2**.

---

## 0. Extension foundation

| ID | Feature | Phase | Status |
|---|---|---|---|
| CORE-01 | Cross-browser Manifest V3 extension skeleton with WXT (background, content scripts, options page) | MVP | done |
| CORE-02 | Local storage (`browser.storage.local`): profile, listings placed by hand, isochrones; bounded caches (listing positions, districts) with their size and a "Clear cache" button in the settings | MVP | done |
| CORE-03 | API access layer with caching and quota handling | MVP | todo |
| CORE-04 | **Firefox** build and support | MVP | done |
| CORE-05 | Shared cache backend / heavy computations | V2 | todo |
| CORE-06 | **Chrome** / Chromium build and support (Edge, Brave…) | V2 | todo |
| CORE-07 | **Safari** build and support (macOS / iOS, Xcode container app) — if possible | V2 | todo |
| CORE-08 | Unit tests (Vitest): scoring, parsing, geocoding, translations | MVP | doing |
| CORE-09 | Site access: banner + button in the settings when SeLoger access is not granted | MVP | done |
| CORE-10 | **Firefox** E2E tests (`web-ext lint` + Selenium/geckodriver, ESR and latest) | MVP | done |
| CORE-11 | **Chrome** E2E tests (Playwright + Chromium) | V2 | todo |
| CORE-12 | **Safari** E2E tests (`safaridriver` on a macOS runner) — if possible | V2 | todo |
| CORE-13 | GitHub Actions CI: unit + E2E on every supported browser on each push (Firefox in the MVP, Chrome/Safari added in V2) | MVP | done |
| CORE-18 | Generic content-script engine + one small adapter per portal (`SiteAdapter`) | MVP | done |
| CORE-16 | Lightweight content scripts: embedded data parsed once, filtered DOM observer, idle scheduling, bounded caches (perf E2E test) | MVP | done |
| CORE-17 | Settings kept across versions: in-place updates keep storage (E2E test), format migrations, persistent dev profile | MVP | done |
| CORE-15 | Review the `data_collection_permissions` declaration before publishing on addons.mozilla.org (searches send the typed text to IGN / IDFM) | MVP | todo |
| CORE-14 | Portal HTML fixtures (SeLoger, Leboncoin and Bien'ici listing and search pages done) + periodic smoke test on the real sites | MVP | doing |

## 0b. Design

| ID | Feature | Phase | Status |
|---|---|---|---|
| UI-01 | Neo-brutalist visual design (settings page, badge, map), light and dark | MVP | done |
| UI-02 | Badge on result lists in the same style (with SCORE-02) | MVP | done |
| UI-03 | Settings sidebar: section menu + collapsible sections (open / closed state remembered); new sections join the menu automatically | MVP | done |

## 1. Languages (i18n)

| ID | Feature | Phase | Status |
|---|---|---|---|
| I18N-01 | English as the default language (UI, code, docs) | MVP | done |
| I18N-02 | One translation file per language (`src/locales/<code>.json`) + key-parity tests | MVP | done |
| I18N-03 | Language selector in the settings (Automatic / English / Français), saved and applied live | MVP | done |
| I18N-04 | Localized extension description (`_locales`, follows the browser language) | MVP | done |
| I18N-05 | Translate MapLibre map controls (zoom button tooltips…) | V1 | todo |
| I18N-06 | Locale-aware number, distance and price formatting | V1 | todo |
| I18N-07 | Additional languages | V2 | todo |

## 2. Map-based settings

| ID | Feature | Phase | Status |
|---|---|---|---|
| MAP-01 | Full-screen options page with a map (MapLibre + IGN tiles) | MVP | done |
| MAP-02 | "My places" (work, daycare…) from an address search or dropped on the map, with a max distance (straight line for now; transport mode and travel time come with DATA-01) | MVP | done |
| MAP-03 | Isochrones around my places: max walking, driving or public transport time per place (IGN Géoplateforme BD TOPO road network; public transport: DATA-01), drawn on the map and used for the score | MVP | done |
| MAP-04 | Draw "I want" / "I don't want" areas on the map | MVP | done |
| MAP-10 | Wanted / avoided area as a radius around an address or a transit stop (metro, bus, tram, RER/train) | MVP | done |
| MAP-11 | Transit stop search outside Île-de-France (bus stops of other networks, e.g. via the national GTFS data) | V1 | todo |
| MAP-05 | Select neighborhoods / towns / districts | V1 | todo |
| MAP-06 | "My criteria": max price, max price per m², min surface, min rooms, worst energy class; each optional, weighted, possibly a deal-breaker | MVP | done |
| MAP-07 | Toggleable data layers (noise, risks, DVF prices, air, fiber, schools, green spaces) | V1 | todo |
| MAP-08 | Compatibility heatmap (theoretical score per area) | V1 | todo |
| MAP-09 | Multiple search profiles (e.g. rental alone / purchase as a couple) | V1 | todo |
| MAP-12 | Settings backup: export to / import from a JSON file (places, areas, thresholds, language) | MVP | done |
| MAP-13 | Sync settings across devices (Firefox account, `storage.sync`) | V2 | todo |

## 3. Scoring on the portals

| ID | Feature | Phase | Status |
|---|---|---|---|
| SCORE-01 | Scoring engine (deal-breaker + weighted criteria, score /100) | MVP | done |
| SCORE-02 | Red / yellow / green badge + score on each listing: listing pages (floating) and search result cards | MVP | done |
| SCORE-03 | Explainable score breakdown on hover | MVP | done |
| SCORE-04 | Adjustable red/yellow/green thresholds | MVP | done |
| SCORE-05 | Full side panel on the listing page (mini-map, data, points to check) | V1 | todo |
| SCORE-06 | Option to hide / grey out red listings | V1 | todo |
| SCORE-07 | "Uncertain" yellow when data is missing or the address is approximate | MVP | done |

## 4. Portal adapters

| ID | Feature | Phase | Status |
|---|---|---|---|
| SITE-01 | SeLoger: listing pages and search results (embedded JSON, card markup for results loaded later) | MVP | done |
| SITE-02 | Leboncoin: search results and listing pages (markup `data-qa-id`; no coordinates on the site: district estimation), real-estate ads only | MVP | done |
| SITE-03 | PAP | V1 | todo |
| SITE-04 | Bien'ici: search results and listing pages (markup; no coordinates in the page: district estimation) | V1 | done |
| SITE-05 | Logic-Immo, Jinka, others | V2 | todo |
| SITE-06 | LLM extraction from listing text (floor, orientation, elevator, balcony…) | V1 | todo |
| SITE-07 | Cross-portal duplicate detection | V2 | todo |
| SITE-08 | Listing price history | V2 | todo |

## 5. Listing geolocation

| ID | Feature | Phase | Status |
|---|---|---|---|
| GEO-01 | Read the coordinates present in the portal's page | MVP | done |
| GEO-02 | Geocode the text with BAN | MVP | todo |
| GEO-03 | Cross-match ADEME energy ratings (surface + label + town) to refine the address | V1 | todo |
| GEO-04 | Manual placement of a listing: "Place on map" on any badge, then a click on the settings map; beats every other position; listed (and movable) in the settings, kept in backups | MVP | done |
| GEO-05 | Search results (no coordinates on the portal): exact position remembered from listing pages already opened, otherwise the district center (IGN geocoding: district + postcode, district + town, town, postcode; cached 90 days, paced, retried on errors), shown as approximate | MVP | done |

## 6. Criteria / enrichment

| ID | Feature | Source | Phase | Status |
|---|---|---|---|---|
| DATA-01 | Travel time to my places by public transport: Île-de-France done (estimate from the rail network shipped with the extension, no key; exact IDFM calculator on PRIM with an optional free API key); buses without a key and other regions todo | Navitia / OTP / Valhalla | MVP | doing |
| DATA-02 | Actual energy rating (DPE / GES) and building history | ADEME | MVP | todo |
| DATA-03 | Price per m² vs actual sales in the area | DVF | MVP | todo |
| DATA-04 | Risks (flooding, clay, radon, polluted soils) | Géorisques | MVP | todo |
| DATA-05 | Noise (roads, rail, air traffic) | Noise maps, Bruitparif | MVP | todo |
| DATA-06 | Actual sunlight (floor, orientation, shadows) | SunCalc + BD TOPO | V1 | todo |
| DATA-07 | Estimated overlooking | BD TOPO | V1 | todo |
| DATA-08 | Construction year, building height | BDNB | V1 | todo |
| DATA-09 | Condominium (units, proceedings, works) | RNIC | V1 | todo |
| DATA-10 | Fiber / bandwidth | ARCEP | V1 | todo |
| DATA-11 | Schools by level (nursery, primary, middle, high school): distance, catchment, IPS / results, public/private | data.education.gouv.fr, school catchment maps | V1 | todo |
| DATA-12 | Air quality | Atmo / Airparif | V1 | todo |
| DATA-13 | Healthcare (doctors, pharmacies) and green spaces nearby | OSM, healthcare directory | V1 | todo |
| DATA-14 | Upcoming construction sites and building permits | Sitadel, PLU | V2 | todo |
| DATA-15 | Rent caps | City open data | V1 | todo |
| DATA-16 | Town-level crime, neighborhood profile | SSMSI, INSEE | V2 | todo |
| DATA-17 | Cell towers | ANFR | V2 | todo |
| DATA-18 | Neighborhood vibe, quiet / lively (noise + density of bars, restaurants, nightlife) | Noise maps, OSM | V1 | todo |
| DATA-19 | Activities nearby (sport, culture, leisure, parks) | OSM, data.gouv (sports facilities) | V1 | todo |
| DATA-20 | Shops nearby, by category (groceries, bakery, restaurants, services…) | OSM | V1 | todo |
| DATA-21 | Supermarkets: size (hypermarket / supermarket / convenience) and price range (hard-discount → premium, by brand), as a "store within N min on foot" criterion, stores on the settings map and a "Shops around" view of a listing: Île-de-France done (store list shipped with the extension); other regions todo | OSM (`shop=supermarket`, `brand`) | V1 | doing |
| DATA-22 | Markets: distance, days and hours | OSM (`amenity=marketplace`), city open data | V1 | todo |

## 7. Later

| ID | Feature | Phase | Status |
|---|---|---|---|
| LATER-01 | Suspicious listing detection (outlier price, reused photos) | V2 | todo |
| LATER-02 | Shared search (couple / flatmates) | V2 | todo |
| LATER-03 | Listing tracking (to see → visit → application) and visit checklist | V2 | todo |

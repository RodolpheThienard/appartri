# Appartri — Product plan

> Goal: find an apartment by filtering on criteria that are **invisible or unavailable** on real-estate portals (SeLoger, Leboncoin, PAP, Bien'ici…), by enriching each listing with public data.

**Product form: a browser extension.**
1. The user sets their criteria **on a map** (key locations, areas, data layers).
2. On listing sites, the extension colors each listing **red / yellow / green** and shows a match **score**.

Starting assumptions (to validate): **French** market, rental **and** purchase.

**Coverage**: Île-de-France first (richest open data), then all of France (V1), Europe (V2) and the rest of the world (V3). See §6 and the *Geographic coverage* section of [FEATURE.md](FEATURE.md).

**Browsers**: **Firefox** from the MVP; **Chrome** then **Safari** (if possible) in V2. Every supported browser is covered by automated tests. See §1b.

**Languages**: the app is in English by default, and the user can pick another language in the settings (French available). See §1c.

Detailed feature tracking lives in [FEATURE.md](FEATURE.md).

---

## 1. How the extension works

```
┌──────────────────────────┐        ┌──────────────────────────┐
│  Options page (map)      │        │  Listing site (SeLoger…) │
│  - places, areas, weights│        │  content script:         │
│  - data layers           │        │  - reads the listings    │
└────────────┬─────────────┘        │  - color badge + score   │
             │ criteria profile     └────────────┬─────────────┘
             ▼                                   │ extracted listing
     browser.storage ◄───────── background ◄─────┘
                                 │  - geolocates the listing
                                 │  - queries public APIs
                                 │  - computes the score
                                 │  - caches results
                                 ▼
                     Open data APIs (BAN, ADEME, DVF, Géorisques…)
                     + optional light backend (cache, heavy computations)
```

- **Settings page (map)**: the extension's full-screen options page. MapLibre map on the IGN "Plan" base map.
- **Content scripts** per portal: one adapter per site. Prefer the data the portal embeds in the page (e.g. SeLoger's JSON state with coordinates) over DOM selectors, which change often.
- **Background script** (event page on Firefox, service worker on Chrome/Safari): enrichment, scoring, cache. Data stays local (`browser.storage` / IndexedDB) — no user account needed at first.
- **Optional backend** (later): shared enrichment cache, heavy computations (sunlight, isochrones), proxy for APIs that need a key.

Why an extension: it only reads the page the user is viewing, with no server-side scraping. It is the legally safest approach regarding the portals' terms of service (still to be validated by a lawyer).

## 1b. Browser compatibility

| Browser | Phase | Automated tests | Distribution |
|---|---|---|---|
| **Firefox** | MVP (the project owner's everyday browser) | `web-ext lint` + Selenium/geckodriver E2E (extension loaded temporarily), on ESR and latest | addons.mozilla.org (free, Mozilla review) |
| **Chrome** (and Chromium: Edge, Brave…) | V2 (required) | Playwright E2E (Chromium with the extension loaded) | Chrome Web Store ($5 one-time) |
| **Safari** (macOS, iOS) | V2 (if possible) | `safaridriver` E2E on a macOS runner (GitHub Actions) — automatic extension loading to investigate | App Store, through an Xcode container app (Apple Developer account $99/year, Mac required) |

Even though only Firefox ships in the MVP, the code is portable from day one, so adding Chrome and Safari in V2 is mostly a matter of builds and tests:
- A **single WebExtensions codebase** in Manifest V3, `browser.*` API (promises); no direct `chrome.*` calls.
- Cross-browser build framework: **WXT** — generates one manifest per target (Firefox: `background.scripts` + `browser_specific_settings.gecko.id`; Chrome: `background.service_worker`) and prepares the Safari project.
- The background script must be **stateless** (no long-lived globals) so it runs both as an event page and as a service worker.
- Host permissions requested explicitly (on Firefox MV3 the user must grant them) → onboarding screen that guides the user.
- Avoid non-portable APIs (`chrome.offscreen`, advanced `declarativeNetRequest`, `sidePanel`…); for the listing panel, inject into the page rather than using `sidePanel` / `sidebar_action`.
- **Automated tests for every browser**, run in CI (GitHub Actions) on every push:
  - Unit tests (Vitest): scoring, listing parsing, geocoding, translations — browser-independent.
  - Per-browser E2E tests: load the extension, open **saved listing pages** (HTML fixtures of the portals, so tests don't depend on the live sites), check the red/yellow/green badges and the score, open the settings page with the map.
  - Periodic smoke test on the real portals to detect when a site changes its markup (→ adapter `to update`).

## 1c. Languages (i18n)

- **English is the default language** of the app and of the codebase (code, comments, docs).
- The user picks the language in the settings page: **Automatic** (follows the browser language, falls back to English), **English** or **Français**. The choice is stored in the local profile and applied immediately.
- Translations live in one JSON file per language: `src/locales/<code>.json`. Adding a language = add the file + register it in `src/lib/i18n.ts`. Unit tests check that every language has exactly the same keys as `en.json`.
- The extension name/description shown by the browser (add-ons manager, store) uses the standard `_locales/` mechanism and follows the browser language, not the in-app choice (WebExtensions limitation).

Hard part: **geolocating the listing** (portals blur the address). Options: coordinates present in the page (the portal's own map), geocoding the text (BAN), cross-matching ADEME energy ratings (surface + label + town), and as a last resort manual placement by the user on the map.

---

## 2. Map-based settings

- **My places**: type an address or drop points (work, daycare, family…) with a max travel time and a mode (public transport, bike, car, walking) → **isochrones** shown.
- **Areas**: a radius around an address or a metro / bus / tram stop, "I want" / "I don't want" polygons drawn on the map, or (later) neighborhoods / towns / districts.
- **Data layers** to visualize before searching: noise, risks, DVF price per m², air quality, fiber, schools, green spaces.
- **Criteria**: each one is either a **deal-breaker** (e.g. "no ground floor", "< 35 min from the office") or **weighted** (importance slider).
- **Compatibility map**: heatmap of the theoretical score per area, to know where to search.
- Several search **profiles** (e.g. rental alone / purchase as a couple), JSON import/export.

---

## 3. Scoring listings on the portals

- Badge on each listing in the **result lists**: colored dot + score `/100`.
  - 🟢 **Green**: score ≥ high threshold, no deal-breaker violated
  - 🟡 **Yellow**: intermediate score, or missing / uncertain data (e.g. approximate address)
  - 🔴 **Red**: at least one deal-breaker violated, or score < low threshold
- Thresholds adjustable by the user.
- On hover / click: **explainable breakdown** ("+15 sunlight, −10 noise, commute to office 28 min ✔").
- On the **listing page**: full side panel with a mini-map, all the data and the points to check during the visit.
- Option: hide or grey out red listings.
- Target portals first: SeLoger, Leboncoin, PAP, Bien'ici (then Logic-Immo, Jinka…).

---

## 4. "Hidden" criteria

**Home & building**
- Actual energy rating (DPE / GES) and the building's rating history (ADEME), consistency with the listing
- Construction year, building height (BDNB, BD TOPO)
- **Actual sunlight** given the floor, orientation and shadows of neighboring buildings
- Estimated overlooking (vis-à-vis)
- Condominium: number of units, legal proceedings, works plan (RNIC)
- Price per m² vs actual sales in the area (DVF), rent cap where applicable

**Environment**
- Noise (roads, rail, air traffic), air quality
- Risks: flooding, clay soils, radon, polluted sites (Géorisques)
- Upcoming construction sites and building permits (Sitadel, PLU)
- Green spaces, urban heat islands, cell towers (ANFR)

**Daily life**
- Actual travel times to the user's places
- Neighborhood vibe: quiet or lively (noise + density of bars / nightlife)
- Schools by level (nursery, primary, middle, high school): distance, catchment area, social index (IPS)
- Shops by category, including supermarkets (size, price range by brand) and markets (days, hours)
- Activities nearby: sport, culture, leisure
- Fiber (ARCEP), healthcare (OSM)
- Crime at town level (SSMSI), neighborhood profile (INSEE IRIS)

---

## 5. Integrations

### Public data
| Need | Source | Access |
|---|---|---|
| Address geocoding | BAN — Base Adresse Nationale | Open API |
| Land registry, buildings | IGN (Géoplateforme, BD TOPO) | Open API |
| Consolidated building data | BDNB (CSTB) | API / open data |
| Energy ratings with address | ADEME (DPE observatory) | Open data API |
| Actual sales | DVF (Etalab, Cerema) | Files + API |
| Condominiums | RNIC | Open data |
| Risks | Géorisques | Open API |
| Urban planning / permits | Géoportail de l'urbanisme, Sitadel | API / open data |
| Noise | Strategic noise maps, Bruitparif (Paris region) | Open data / WMS |
| Air | Fédération Atmo, Airparif | API |
| Public transport | transport.data.gouv.fr (GTFS), IDFM PRIM | Open data / API |
| Transit stop search (areas around a stop) | IDFM open data `arrets` (Île-de-France), Géoplateforme POI (stations elsewhere) | Open API, used |
| Address search (places, areas) | Géoplateforme geocoding (IGN / BAN) | Open API, used |
| Routing / isochrones | Navitia, OpenTripPlanner, Valhalla (self-hosted) | API / self-host |
| Points of interest | OpenStreetMap (Overpass) | Open |
| Fiber | ARCEP | Open data |
| Schools | data.education.gouv.fr | API |
| Crime, demographics | SSMSI, INSEE | Open data |
| Rent caps | Open data of the cities concerned | Open data |
| Sunlight | SunCalc + BD TOPO heights | Library |

### Third-party services
- **Map**: MapLibre GL + IGN tiles (free, no key); Mapbox / OSM as options
- **Real-time routing**: Google Routes API, TravelTime (isochrones) if self-hosting is not enough
- **LLM**: structured extraction from listing text (floor, orientation, elevator, balcony…)

---

## 6. Phases

The ordered roadmap (milestones and chart) is in [ROADMAP.md](ROADMAP.md); how each open feature will be built is in [FEATURE.md](FEATURE.md).

**MVP** — ends with version 1.0 “Paris update”
- MV3 Firefox extension (WXT build), options page with a map: places + max travel time, drawn areas
- English UI with a language selector (French available)
- SeLoger + Leboncoin adapters (lists + listing pages)
- Enrichment: geocoding, energy rating, DVF, Géorisques, noise, travel times
- Red/yellow/green badge + score + breakdown on hover

**V1**
- PAP, Bien'ici; data layers on the map; compatibility heatmap
- Sunlight, condominium, fiber, schools by level
- Neighborhood vibe, shops by category (supermarkets, markets), activities
- LLM extraction from listing text, multiple profiles
- **All of France** (mainland and overseas): public transport, shops and every criterion beyond Île-de-France; data split into regional packs downloaded on demand

**V2**
- Chrome / Chromium, then Safari (if possible), with their E2E tests
- Shared cache backend
- Cross-portal duplicates, price history, scam detection
- Shared search (couple / flatmates), visit tracking
- **Europe**: portals per country, OSM base map, European GTFS feeds, national open data where available, currencies and address formats

**V3**
- **World**: country-agnostic criteria (OSM shops and activities, travel times) everywhere, then local data sources and portals by demand

---

## 7. Open questions
1. Rental, purchase, or both?
2. Starting area: Paris region first (richest data), then France, Europe, world (decided, see §6)
3. Business model: free, freemium, subscription during the search?
4. Legal validation of the extension reading the portals' pages
5. All local, or a backend from the MVP (API keys, quotas, heavy computations)?
6. Which languages beyond English and French?

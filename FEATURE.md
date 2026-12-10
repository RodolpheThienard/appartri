# Features

Feature tracking for the extension. See [PLAN.md](PLAN.md) for context.

**Statuses**: `todo` · `doing` · `done` · `to update`

| Status | Meaning |
|---|---|
| `todo` | Not started |
| `doing` | In progress |
| `done` | Finished |
| `to update` | Done but needs rework (bug, changed requirement, site changed…) |

Phases, by where the extension works (see [ROADMAP.md](ROADMAP.md)):

| Phase | Versions | Coverage |
|---|---|---|
| **V1** | 1.0 “Paris update”, then 1.x | Paris and Île-de-France: every criterion, published on addons.mozilla.org, then enriched there |
| **V2** | 2.x | The big French cities (Lyon, Marseille, Toulouse, Nice, Nantes, Montpellier, Strasbourg, Bordeaux, Lille, Rennes) |
| **V3** | 3.x | All of France, mainland and overseas |
| **Later** | | Other browsers, settings sync, Europe, the world, other portals |

A feature tagged V1 that uses local data (noise, transport, shops…) works in Île-de-France; it reaches the cities with V2 (COVER-09) and the rest of France with V3 (COVER-02).

Each section ends with **How**: for every open item, the approach, the data, what it depends on, its size and when it is done. Sizes: **S** about a day, **M** a few days, **L** a week or more.

The ordered plan of what comes next is in [ROADMAP.md](ROADMAP.md).

---

## 0. Extension foundation

| ID | Feature | Phase | Status |
|---|---|---|---|
| CORE-01 | Cross-browser Manifest V3 extension skeleton with WXT (background, content scripts, options page) | V1 | done |
| CORE-02 | Local storage (`browser.storage.local`): profile, listings placed by hand, isochrones; bounded caches (listing positions, districts) with their size and a "Clear cache" button in the settings | V1 | done |
| CORE-03 | API access layer with caching and quota handling | V1 | done |
| CORE-04 | **Firefox** build and support | V1 | done |
| CORE-05 | Shared cache backend / heavy computations | Later | todo |
| CORE-06 | **Chrome** / Chromium build and support (Edge, Brave…) | Later | todo |
| CORE-07 | **Safari** build and support (macOS / iOS, Xcode container app) — if possible | Later | todo |
| CORE-08 | Unit tests (Vitest): scoring, parsing, geocoding, translations | V1 | doing |
| CORE-09 | Site access: banner + button in the settings when SeLoger access is not granted | V1 | done |
| CORE-10 | **Firefox** E2E tests (`web-ext lint` + Selenium/geckodriver, ESR and latest) | V1 | done |
| CORE-11 | **Chrome** E2E tests (Playwright + Chromium) | Later | todo |
| CORE-12 | **Safari** E2E tests (`safaridriver` on a macOS runner) — if possible | Later | todo |
| CORE-13 | GitHub Actions CI: unit + E2E on every supported browser on each push (Firefox for V1–V3, Chrome/Safari added later) | V1 | done |
| CORE-18 | Generic content-script engine + one small adapter per portal (`SiteAdapter`) | V1 | done |
| CORE-16 | Lightweight content scripts: embedded data parsed once, filtered DOM observer, idle scheduling, bounded caches (perf E2E test) | V1 | done |
| CORE-17 | Settings kept across versions: in-place updates keep storage (E2E test), format migrations, persistent dev profile | V1 | done |
| CORE-15 | `data_collection_permissions` declared in the manifest (`locationInfo`, `websiteContent`, `searchTerms`, required) and privacy notice on the website listing every service and what it receives | V1 | done |
| CORE-19 | Extension version in the settings; Feedback section (suggest a feature, report a bug, share) linking to the project website | V1 | done |
| CORE-20 | Project website **appartri.unimplemented.fr** (source `website/`, served from the `gh-pages` branch, `npm run site:publish`): presentation, install, feedback page opening a prefilled issue on this repo (`/feedback/?type=idea\|bug&version=…&browser=…`), privacy notice (CORE-15) | V1 | done |
| CORE-14 | Portal HTML fixtures (SeLoger, Leboncoin and Bien'ici listing and search pages done) + periodic smoke test on the real sites (weekly, `tests/smoke/`, `.github/workflows/smoke.yml`) | V1 | done |

**How**
- **CORE-03 API layer** (M, done: `src/lib/api.ts`). One `fetchCached(source, key, url)` helper in the background: cache in `storage.local` (or IndexedDB once it grows) with a per-source lifetime (DVF: 30 days, Géorisques: 90, DPE: 30), a per-source request pace (like the district geocoder), retries with backoff, and "unavailable" kept apart from "no data". Content scripts ask the background by message, as for districts and stores. Done when: two badges at the same position make one request; tests cover cache hits, expiry and errors.
- **CORE-08 unit tests** (S, ongoing). Add a test with each new module; target the adapters (all fixtures), scoring and every data parser.
- **CORE-14 portal smoke test** (M, done). A scheduled GitHub Action (Mondays) opens one public search page per portal in Firefox with the built extension, checks the result badges, then opens one listing and checks its badge; it fails with screenshots when a portal gets no badge. No login, no load: two pages per portal per week, no retry. A portal answering with its anti-bot page (DataDome on SeLoger and Leboncoin, which spot a browser driven by WebDriver) is reported as blocked and skipped, never worked around: in practice only Bien'ici is checked automatically; SeLoger and Leboncoin rest on the fixtures and on everyday use (`npm run smoke` from a home connection, `HEADLESS=0` to watch).
- **CORE-20 website** (done). Left: GitHub releases with the `.zip` attached, so the site's download button gets a file (today the tags carry no asset).
- **CORE-15 data collection** (done). The manifest declares `locationInfo`, `websiteContent` and `searchTerms` as required; the website's privacy page lists each service (IGN Géoplateforme and API Carto, ADEME, Etalab DVF, Géorisques, IDFM, PRIM) and what it receives. Keep both in step when a new online source is added.
- **CORE-05, CORE-06/07, CORE-11/12** (V2): see roadmap step 6. WXT already builds Chrome; the work is the E2E harness (Playwright) and the store listings.

## 0b. Design

| ID | Feature | Phase | Status |
|---|---|---|---|
| UI-01 | Neo-brutalist visual design (settings page, badge, map), light and dark | V1 | done |
| UI-02 | Badge on result lists in the same style (with SCORE-02) | V1 | done |
| UI-03 | Settings sidebar: section menu + collapsible sections (open / closed state remembered); new sections join the menu automatically | V1 | done |

## 1. Languages (i18n)

| ID | Feature | Phase | Status |
|---|---|---|---|
| I18N-01 | English as the default language (UI, code, docs) | V1 | done |
| I18N-02 | One translation file per language (`src/locales/<code>.json`) + key-parity tests | V1 | done |
| I18N-03 | Language selector in the settings (Automatic / English / Français), saved and applied live | V1 | done |
| I18N-04 | Localized extension description (`_locales`, follows the browser language) | V1 | done |
| I18N-05 | Translate MapLibre map controls (zoom button tooltips…) | V1 | todo |
| I18N-06 | Locale-aware number, distance and price formatting | V1 | todo |
| I18N-07 | Additional languages | Later | todo |

**How**
- **I18N-05 map controls** (S). MapLibre takes a `locale` option with its UI strings: pass ours from `src/locales`.
- **I18N-06 formatting** (S). Already partly done (`formatNumber`, `formatDecimal`); go through badge and settings texts for distances, prices and durations.
- **I18N-07 more languages** (S each): copy `en.json`, translate, register; tests catch missing keys.

## 2. Map-based settings

| ID | Feature | Phase | Status |
|---|---|---|---|
| MAP-01 | Full-screen options page with a map (MapLibre + IGN tiles) | V1 | done |
| MAP-02 | "My places" (work, daycare…) from an address search or dropped on the map, with a max distance (straight line for now; transport mode and travel time come with DATA-01) | V1 | done |
| MAP-03 | Isochrones around my places: max walking, cycling, driving or public transport time per place (IGN Géoplateforme BD TOPO road network; cycling: distance at the advanced settings' speed on the pedestrian network; public transport: DATA-01), drawn on the map and used for the score | V1 | done |
| MAP-04 | Draw "I want" / "I don't want" areas on the map | V1 | done |
| MAP-10 | Wanted / avoided area as a radius around an address or a transit stop (metro, bus, tram, RER/train) | V1 | done |
| MAP-11 | Transit stop search outside Île-de-France: the stops of the city's data pack (stops.json from its GTFS: tram, bus, train, river shuttle), searched in the extension (nothing sent) | V2 | done (Bordeaux) |
| MAP-05 | Select neighborhoods / towns / districts | V1 | todo |
| MAP-06 | "My criteria": max price, max price per m², min surface, min rooms, worst energy class; each optional, weighted, possibly a deal-breaker | V1 | done |
| MAP-07 | Toggleable data layers (noise, risks, DVF prices, air, fiber, schools, green spaces): stores, noise, vibe, population density and metro / RER / tram lines done | V1 | doing |
| MAP-15 | Advanced settings page: points of each importance level and how the 100 points are shared, badge lines shown on the portals, vibe scale, density levels; warning and reset to defaults. New tunable values go there | V1 | done |
| MAP-14 | "Show only this on the map": a checkbox per section (places, areas, shops, neighborhood, placed listings) hides what the others draw while it is edited | V1 | done |
| MAP-08 | Compatibility heatmap (theoretical score per area) | V2 | todo |
| MAP-09 | Multiple search profiles (e.g. rental alone / purchase as a couple) | V1 | todo |
| MAP-12 | Settings backup on the advanced settings page: export to / import from a JSON file with every user setting (profile, placed listings, map display choices, closed sections; not computed data or caches, never the PRIM API key) | V1 | done |
| MAP-13 | Sync settings across devices (Firefox account, `storage.sync`) | Later | todo |

**How**
- **MAP-11 stop search outside Île-de-France** (M, done for Bordeaux). Each pack with `stopSearch` (scripts/lib/regions.mjs) gets `stops.json` from its GTFS (name, position, modes; stops of the same name within 400 m merged), searched in the extension (accents and case ignored) before the IGN stations; nothing is sent to IDFM outside Île-de-France. Next: the other cities' packs.
- **MAP-05 towns / districts as areas** (M). Town outlines from the Géoplateforme (admin boundaries, WFS) or `geo.api.gouv.fr` (`/communes?nom=…&format=geojson&geometry=contour`); district outlines (Paris arrondissements, IRIS) from IGN. Stored as polygon areas, so scoring does not change.
- **MAP-07 data layers** (M each). One toggle per layer, using the same source as the matching criterion: stores (done), POIs, DVF price per m² (hexagon grid), noise (WMS raster), risks. Raster WMS layers are the cheapest.
- **MAP-08 compatibility heatmap** (L). Score a grid of points (e.g. 250 m in the visible area) with the listing-independent criteria (places, areas, POIs) in a worker; draw as a heatmap layer. Needs the POI pack and isochrones.
- **MAP-09 profiles** (M). `profiles: Profile[]` + active profile id in storage; migration in `sanitizeProfile` wraps the current one; selector in the top bar; backups export all.
- **MAP-13 sync** (V2, M). `storage.sync` has small quotas (~100 KB): sync the profile only, not caches or placements.

## 3. Scoring on the portals

| ID | Feature | Phase | Status |
|---|---|---|---|
| SCORE-01 | Scoring engine (deal-breaker + weighted criteria, score /100) | V1 | done |
| SCORE-02 | Red / yellow / green badge + score on each listing: listing pages (floating) and search result cards | V1 | done |
| SCORE-03 | Explainable score breakdown on hover | V1 | done |
| SCORE-04 | Adjustable red/yellow/green thresholds | V1 | done |
| SCORE-05 | Full side panel on the listing page (mini-map, data, points to check) | V2 | todo |
| SCORE-06 | Option to hide / grey out red listings | V1 | todo |
| SCORE-07 | "Uncertain" yellow when data is missing or the address is approximate | V1 | done |
| SCORE-08 | Criteria on the information lines: price per m² at most X % above flats sold nearby, no flood or other high risk, yearly energy bill under a limit | V1 | done |

**How**
- **SCORE-08 criteria on the information lines** (M). The lines exist (DATA-02, DATA-03, DATA-04); each becomes a criterion like the others (weight, deal-breaker), with its line moving from "information" to "criterion" when chosen. Needs the lookups on result cards too, within the API layer's pacing (or only on listing pages, the card showing "open the listing to check"). Done when: a listing more than X % above the nearby sales turns red as a deal-breaker. Done (v1.6, `onlineResults` in `src/lib/scoring.ts`): three criteria in "My criteria" (`marketGap` max % above the median, `risks` refusing high or medium-and-high levels, `energyBill` max € a year: the flat's own DPE bill, else the building's median per m² times the surface; exact positions only). Checked on the listing page only (no extra requests on result pages): a card says "open the listing to check" and does not hold green; on the listing page an unknown deal-breaker keeps it yellow. The market and risks lines become criterion lines when the criterion is set; the sources are asked whatever the badge lines shown. Rentals skip the price criterion.
- **SCORE-05 side panel on the listing page** (L). An expanded floating badge (same shadow root): mini-map (static MapLibre with the listing, stores and places), every criterion with its data and source, "to check during the visit" list from failed / unknown criteria.
- **SCORE-06 hide or grey out red listings** (S). A setting; card badges set a class on the card (`opacity: .35` or `display: none`), reversible live.

## 4. Portal adapters

| ID | Feature | Phase | Status |
|---|---|---|---|
| SITE-01 | SeLoger: listing pages and search results (embedded JSON, card markup for results loaded later) | V1 | done |
| SITE-02 | Leboncoin: search results and listing pages (markup `data-qa-id`; no coordinates on the site: district estimation), real-estate ads only | V1 | done |
| SITE-03 | PAP | V1 | todo |
| SITE-04 | Bien'ici: search results and listing pages (markup; no coordinates in the page: district estimation) | V1 | done |
| SITE-05 | Logic-Immo, Jinka, others | Later | todo |
| SITE-06 | LLM extraction from listing text (floor, orientation, elevator, balcony…) | V2 | todo |
| SITE-07 | Cross-portal duplicate detection | Later | todo |
| SITE-08 | Listing price history | Later | todo |

**How**
- **SITE-03 PAP** (M). Same recipe as Bien'ici: save pages to `tests/fixtures/pap/raw/`, write `src/lib/sites/pap.ts` (`parseDetail`, `parseSearch`, `affectsListings`), entrypoint, host permission, anonymized fixtures, tests. Check first whether the page embeds JSON with coordinates.
- **SITE-06 text extraction** (L). Start without an LLM: regular expressions for floor ("3e étage", "RDC"), elevator, balcony / terrace, orientation, cellar, parking, on the description text the adapters already read. An optional LLM (user's own key) only if the rules miss too much. Each extracted field can become a criterion (e.g. "not ground floor").
- **SITE-05, SITE-07, SITE-08** (V2): more portals; duplicates by (surface, rooms, price ± 5 %, position); price history needs the listing seen twice, kept in a bounded local cache.

## 5. Listing geolocation

| ID | Feature | Phase | Status |
|---|---|---|---|
| GEO-01 | Read the coordinates present in the portal's page | V1 | done |
| GEO-02 | Geocode the text with BAN | V1 | done |
| GEO-03 | Cross-match ADEME energy ratings (surface + label + town) to refine the address | V1 | done |
| GEO-04 | Manual placement of a listing: "Place on map" on any badge, then a click on the settings map; beats every other position; movable on the settings map, kept in backups; **Save** button on the badges (saved as is, position still from the portal); **saved listings page** (two columns): link to the listing, a name and an address of one's own (the address moves it), price / surface / rooms saved when placed, score out of 100 with every badge line (times to places, areas, criteria, shops…) | V1 | done |
| GEO-05 | Search results (no coordinates on the portal): exact position remembered from listing pages already opened, otherwise the district center (IGN geocoding: district + postcode, district + town, town, postcode; cached 90 days, paced, retried on errors), shown as approximate | V1 | done |

**How**
- **GEO-02 geocode the listing text** (M, done: `src/lib/street.ts`; adapters read the description on listing pages). Many listings name a street in the title or description ("rue Monge", "proche métro Censier"). Extract street / station names, geocode them with the Géoplateforme restricted to the listing's postcode, keep it only if it falls in the listing's district. Position source `street`, still approximate. Needs SITE-06's text reading.
- **GEO-03 match energy ratings** (M, done: `src/lib/energy.ts`, listing pages; matched on surface + consumption figure (kWh/m²/year, SeLoger and Bien'ici) or class, in the listing's postcode, within 1 km of the district / area estimate or 400 m of a street; kept only when one address matches; exact on the figure, approximate on the class). With DATA-02: DPE records carry an address and a surface; a DPE near the district with the same surface (± 1 m²) and the same energy class as the listing gives its exact address. Position source `dpe`.

## 6. Criteria / enrichment

| ID | Feature | Source | Phase | Status |
|---|---|---|---|---|
| DATA-01 | Travel time to my places by public transport: Île-de-France done (estimate from the rail network shipped with the extension, no key; exact IDFM calculator on PRIM with an optional free API key); buses without a key and other regions todo | Navitia / OTP / Valhalla | V1 | done |
| DATA-02 | Actual energy rating (DPE / GES) and building history | ADEME | V1 | done |
| DATA-03 | Price per m² vs actual sales in the area | DVF | V1 | done |
| DATA-04 | Risks (flooding, clay, radon, polluted soils) | Géorisques | V1 | done |
| DATA-05 | Noise (roads, rail, air traffic) in Île-de-France, day (Lden) and night (Ln): noise criterion, gradient map on the settings map | Strategic noise maps (DRIEAT, Cerema, DDT), DGAC PEB | V1 | done |
| DATA-06 | Actual sunlight (floor, orientation, shadows) | SunCalc + BD TOPO | V2 | todo |
| DATA-07 | Estimated overlooking | BD TOPO | V2 | todo |
| DATA-08 | Construction year, building height | BDNB | V1 | todo |
| DATA-09 | Condominium (units, proceedings, works) | RNIC | V2 | todo |
| DATA-10 | Fiber / bandwidth | ARCEP | V1 | todo |
| DATA-11 | Schools by level (nursery, primary, middle, high school): distance, catchment, IPS / results, public/private | data.education.gouv.fr, school catchment maps | V1 | todo |
| DATA-12 | Air quality | Atmo / Airparif | V1 | todo |
| DATA-13 | Healthcare (doctors, pharmacies) and green spaces nearby: Île-de-France done (criterion, badge lines, information line, map, "Shops around"; parks measured to their edge) | OSM, healthcare directory | V1 | done |
| DATA-14 | Upcoming construction sites and building permits | Sitadel, PLU | Later | todo |
| DATA-15 | Rent caps | City open data | V1 | todo |
| DATA-16 | Town-level crime, neighborhood profile | SSMSI, INSEE | Later | todo |
| DATA-17 | Cell towers | ANFR | Later | todo |
| DATA-23 | Population density, as information in the badge and a map layer (not a criterion: noise and vibe say more about daily life): Île-de-France done (gradient map shipped with the extension) | INSEE Filosofi 200 m grid | V1 | done |
| DATA-24 | Metro, RER or tram station of the lines picked (checkboxes per line) within N min on foot, as a criterion; the badge names the station and its lines: Île-de-France done (stations file shipped with the extension) | IDFM open data (arrêts et lignes associées) | V1 | done |
| DATA-18 | Neighborhood vibe, calm / balanced / lively (density of bars, restaurants, nightlife): Île-de-France done (gradient map shipped with the extension); other regions todo | OSM | V1 | done |
| DATA-19 | Activities nearby (sport, culture, leisure, parks): Île-de-France done (sports facilities, public pools, cinemas, libraries, theatres, same criterion as DATA-13) | OSM, data.gouv (sports facilities) | V1 | done |
| DATA-20 | Shops nearby, by category: food shops (bakery, greengrocer, butcher, cheese shop, fishmonger, delicatessen) as a criterion, on the map and in "Shops around": Île-de-France done (one shop file with the grocery stores); activities, healthcare: DATA-19, DATA-13 | OSM | V1 | done |
| DATA-21 | Supermarkets: size (hypermarket / supermarket / convenience) and price range (hard-discount → premium, by brand), as a "store within N min on foot" criterion, stores on the settings map and a "Shops around" view of a listing: Île-de-France done (store list shipped with the extension); other regions todo | OSM (`shop=supermarket`, `brand`) | V1 | done |
| DATA-22 | Markets: distance, days and hours: Île-de-France done (a kind of the food shop criterion, days in the badge, on the map and in "Shops around") | OSM (`amenity=marketplace`), Ville de Paris open data | V1 | done |

**How** — shared principle: data that fits in a file is shipped or downloaded as a pack (private, fast, no quota); data that is too large or changes often is queried through the API layer (CORE-03), always by position, never by listing ID.

*Everyday life (OSM, roadmap step 1)*
- **DATA-20 POI pack** (M, food shops done in Île-de-France). Done: `scripts/build-shops.mjs` builds one shop file (v2: `categories[]`, `names[]`, `origin`, `pois: [x, y, name, category, …]` in 1e-5° from the origin; 12,500 shops, 352 KB); grocery stores keep their criterion and classification, food shops get a "each kind within N min" criterion (`criteria.shops`, one badge line per kind, average sub-score), a map layer and a row in "Shops around"; lookups well under 1 ms. Kept apart rather than migrating the `supermarket` criterion into a list: no settings migration needed. Left: the other categories below, each in the same file. Original plan: rename `scripts/build-supermarkets.mjs` into a POI builder: one Overpass query (or a Geofabrik extract for bigger regions) for `shop=supermarket|convenience|greengrocer|bakery|butcher|cheese|deli|seafood|organic`, `amenity=marketplace|pharmacy|doctors`, `leisure=park|sports_centre|fitness_centre|swimming_pool`, `amenity=cinema|library|theatre`. Format: `categories[]`, `names[]`, `pois: [lng, lat, name, category, extra…]`; supermarkets keep their size / price classification. Criterion `nearby: [{ category, minutes, … }]` with a migration of the current `supermarket` criterion. "Shops around" gets one chip row per category. Done when: the file stays under ~400 KB for Île-de-France and the lookup stays under 1 ms.
- **DATA-22 markets** (S, Île-de-France done: 510 markets, days known for 300 — `marketDays` in `scripts/lib/hours.mjs` reads simple `opening_hours` forms; the 72 Paris food markets of the city's open data win over OSM, 4 added; `markets: [[poi, days, hours]]` in the shop file. Left: other cities' open data, a "market on Saturday" filter).  Original plan: `amenity=marketplace` with `opening_hours`: parse the days (simple `Mo,We,Sa 07:00-13:30` forms; show the raw text otherwise); city open data (Paris "marchés découverts") to fill gaps. Badge: "Market Monge, Wed, Fri, Sun: 6 min".
- **DATA-13 / DATA-19 done in Île-de-France**: one "places" criterion (`criteria.amenities`, kinds park, pharmacy, doctor, sport, pool, cinema, library, theatre), in the shop file (27,000 entries, 652 KB, positions delta-encoded); parks stored with the radius of a circle of their bounding-box size (two-thirds of it) and measured to that edge; no names for pharmacies, doctors, sports facilities. Left: other regions; healthcare directory (doctors by specialty), park polygons for a better edge distance. Original plans: **DATA-19 activities** (S). Categories above; one criterion per category the user picks (e.g. "swimming pool within 15 min").
- **DATA-13 healthcare and green spaces** (S). Pharmacies and doctors from OSM first; parks as polygons → distance to the nearest edge (store the polygon centroid and area, or a few points per park).
- **DATA-23 population density** (S, Île-de-France done). INSEE Filosofi 2021 population on a 200 m grid (cells named by their ETRS89-LAEA corner, `scripts/lib/laea.mjs`) → `scripts/build-density.mjs`: inhabitants per km² within 300 m of every ~200 m pixel, ÷ 400 in a grayscale PNG (71 KB). Levels: sparse < 500, residential < 8,000, urban < 15,000, dense < 30,000, very dense. Information line at the end of the badge, whenever the listing position is known. Left: other regions (the national file has every region).
- **DATA-18 vibe** (M, Île-de-France done). One Overpass query (CSV) → `scripts/build-vibe.mjs` counts bars (bar, pub, nightclub, biergarten) and places to eat (restaurant, fast food, café, food court) within 200 m of every ~100 m pixel; PNG value = bars × 16 + places to eat, each stored as a step (exact up to 6, then at least 8 … 50). A second map counts places open after midnight (OSM `opening_hours` closing after 00:00 at least one day, 24/7, evening open end; nightclubs always; `scripts/lib/hours.mjs`). Scale: 2 × bars + places to eat + 2 × open late, calm ≤ 10, lively ≥ 50 (calibrated on known streets); the user picks the vibe wanted, the neighboring one gets half the points. Left: other regions with the data packs (COVER-04); opening hours are tagged on ~40 % of places.

*Data the portals hide (V1, all through CORE-03)*
- **DATA-03 DVF price per m²** (M, done: `src/lib/market.ts`). Source picked: the Etalab DVF application API (`app.dvf.etalab.gouv.fr/api/mutations3/<commune>/<section>`, CORS open, data up to the last half-year) per cadastral section, the section coming from IGN API Carto (parcels around the position); the Cerema DVF+ API is pre-production only, the geo-DVF files have no CORS. Plain sales of exactly one flat, last 3 years, plausible €/m²; similar sizes (± 40 %) when ≥ 10. Badge: median, middle half, the listing's gap (listings for sale only: price ≥ 20,000 €). Information only; a criterion (“at most X % above”) can follow.
- **DATA-02 actual energy rating** (M, done for exact positions: information line, `src/lib/energy.ts`). ADEME open data "DPE logements existants" (API on data.ademe.fr, Etalab licence): DPEs around the position with the listing's surface; show when the listing's class differs from recorded DPEs, and the building's ratings. Feeds GEO-03. The line explains the usual class, gives the yearly bill the records estimate (`cout_total_5_usages`: € per m², and for the listing's surface) and the rental ban of the flat's class (G 2025, F 2028, E 2034).
- **DATA-04 risks** (M, done: `src/lib/risks.ts`). Géorisques `resultats_rapport_risque?latlon=` (CORS open): natural and technological risks with their status at the address; kept when known there, with the level Géorisques gives. Information only, listing pages, never shown by default (advanced settings; not asked then); criteria (“no flood zone”…) can follow.
- **DATA-05 noise** (M, done). Built by `scripts/build-noise.mjs` from the strategic noise maps 2022 (type A zones, Lden and Ln): DRIEAT archives for the Grand Paris (roads, SNCF, RATP), Cerema per département for 77 / 78 / 91 (roads and SNCF lines not under concession), DDT 95 (with A1 / A16) and DDT 77 (toll motorways); and the DGAC noise exposure plans (PEB zones A–C, Lden) for the airports. Web Mercator grayscale PNGs (value = band lower bound, band + 1 = air traffic, 1 = quiet, 0 = not mapped), zones scanned at 5 m and max-pooled into the output grid (zones exclude buildings): 25 m for the Grand Paris (a listing reads the loudest pixel within ~25 m, its façades), 50 m for the rest of Île-de-France. Gaps: toll motorways of 78 and 91 (A13, A10 / A11, A6 under concession: no vector data published), RER branches outside the Grand Paris, airport night levels (PEB are Lden only). Left: floor / courtyard side from the listing text (SITE-06).

*Richer V1 (roadmap step 5)*
- **DATA-01 buses without a key** (L). Île-de-France buses are tens of thousands of stops: add only frequent lines (e.g. ≥ 6 departures an hour in the morning) to the rail network, measure the size; otherwise buses stay with the PRIM key. Other regions: roadmap step 4.
- **DATA-11 schools** (M). Annuaire de l'éducation (data.education.gouv.fr API) for schools by level, public / private, position; IPS (social position index) datasets by school; Paris catchment maps (carte scolaire) where published. Criterion "a primary school within N min", info line "assigned middle school" where catchments exist.
- **DATA-10 fiber** (S). ARCEP "Ma connexion internet" open data per building / address: fiber available or not at the position.
- **DATA-08 building year and height, DATA-09 condominium** (M). BDNB (CSTB) API by building at the position: construction year, height, number of dwellings; RNIC (registry of condominiums) for units, management, proceedings. Info lines rather than criteria at first.
- **DATA-12 air quality** (S). Annual mean NO₂ / PM2.5 maps (Airparif in Île-de-France, Atmo elsewhere): raster or grid value at the position.
- **DATA-15 rent caps** (M). Paris, Lille, Lyon, Montpellier, Bordeaux… publish reference rents per zone and dwelling type: compare the listing's rent per m² with the capped rent (rentals only).
- **DATA-06 sunlight, DATA-07 overlooking** (L). BD TOPO building footprints and heights around the position + SunCalc; needs the floor and orientation (SITE-06). Hours of direct sun on 21 December / 21 June; distance to the facing building. Heavy: in a worker, on demand from the side panel (SCORE-05).

*V2 data*
- **DATA-14 permits and works** (M): Sitadel building permits around the position. **DATA-16 crime and profile** (S): SSMSI town statistics, INSEE IRIS indicators, as info lines. **DATA-17 cell towers** (S): ANFR antenna open data, distance to the nearest.

## 6b. Geographic coverage

Today the richest data is in Île-de-France. Coverage grows by stages: Île-de-France (V1) → the big cities (V2) → all of France (V3) → Europe and the world (later).

| ID | Feature | Phase | Status |
|---|---|---|---|
| COVER-01 | **Île-de-France**: public transport estimate (rail network) and exact times (PRIM), grocery stores (shipped OSM list) | V1 | done |
| COVER-02 | **Mainland France**: public transport in every region (regional GTFS from transport.data.gouv.fr, buses included where light enough), grocery stores, markets and shops everywhere; every criterion works outside Paris | V3 | todo |
| COVER-10 | **City choice**: a welcome screen asks the city on first run, a selector in the top bar switches; each city keeps its own places, areas, criteria and map position (`src/lib/cities.ts`, `switchCity`). Paris / Île-de-France available, the ten V2 cities listed as coming soon | V1 | done |
| COVER-09 | **Big cities**: Lyon, Marseille, Toulouse, Nice, Nantes, Montpellier, Strasbourg, Bordeaux, Lille, Rennes: public transport (each city's GTFS), shops and activities (OSM), noise (agglomeration noise maps), vibe and density maps, transit stop search | V2 | doing (Bordeaux) |
| COVER-03 | **Overseas France** (Guadeloupe, Martinique, Guyane, Réunion, Mayotte): same criteria where the data exists | V3 | todo |
| COVER-04 | **City data packs**: each city's data (shops, stations, rail network, noise, vibe, density) downloaded from the website when the city is picked instead of shipped in the extension, checked (SHA-256) and kept offline; build scripts per region (`PACK=…`) | V2 | done (Île-de-France, Bordeaux) |
| COVER-05 | **Coverage notice**: the badge says when a criterion has no data where the listing is (grocery stores, public transport, stations of my lines, shops and activities nearby, density) | V2 | done |
| COVER-06 | **Europe**: portals per country (e.g. Immoweb, Idealista, ImmoScout24, Rightmove), OSM base map outside France, public transport from European GTFS feeds, national open data for energy ratings, sale prices and risks where it exists; address search beyond the French BAN | Later | todo |
| COVER-07 | Country settings: currency (€, £, CHF…), units, address formats, price per m² references per country | Later | todo |
| COVER-08 | **World**: country-agnostic criteria first (OSM shops, activities, travel times), then local data sources and portals by demand | Later | todo |

**How**
- **COVER-09 big cities** (L). The V2 milestone. For each city, the same builders as Île-de-France on its own sources: urban GTFS (transport.data.gouv.fr) for the transit estimate, OSM extract of the metropolitan area for shops, markets and activities, the agglomeration's strategic noise map (Cerema / the city, Licence Ouverte), INSEE Filosofi grid for density, OSM for vibe. Shipped as one pack per city (COVER-04), downloaded only when a place, an area or a listing is there. The online sources (DVF, ADEME, Géorisques, IGN) already cover all of France. Done when: a listing in each of the ten cities gets the same badge lines as a Paris one, and the extension package does not grow.
- **COVER-04 data packs** (L, done). One pack per city (`website/data/v1/<pack>/`: idf, bordeaux), served by the website (GitHub Pages: CORS open, no host permission), listed with size and SHA-256 in `manifest.json` (`npm run data:manifest`). The extension (`src/lib/data-pack.ts`) downloads the active city's pack when it is picked (progress above the settings) and after updates, checks each file, keeps it with the Cache API (works offline afterwards, older versions dropped), checks the manifest at most monthly; the background loads the active city's files only. Test builds (`WXT_BUNDLED_DATA=1`) ship the packs. A weekly smoke test checks the website serves every file intact. Extension package: 1.94 MB → ~0.7 MB. Monthly refresh in CI (`.github/workflows/data-packs.yml`, `scripts/refresh-packs.sh`): GTFS feeds and Geofabrik OSM extracts (read with `scripts/osm-extract.py`, no Overpass server) rebuild the rail network, stations, stop search, shops and vibe, the unit tests run on them and a pull request is opened; noise and density (yearly sources) stay manual. Left: V3 regions.
- **COVER-02 mainland France** (L). Run the transit builder on each regional GTFS from transport.data.gouv.fr (rail + tram + metro; buses where the pack stays small), and the POI builder per region (Geofabrik regional extracts instead of Overpass). Then MAP-11, DATA-21 everywhere.
- **COVER-03 overseas** (M). Same pipeline; check which GTFS exist; IGN base map already covers them.
- **COVER-05 coverage notice** (S, done). Every pack-based reason has a "no data here" form (`around-unknown`, `density-unknown`, stations, transport, grocery stores) shown when the listing is outside the active city's pack. Left: list the covered regions in the settings (with V3 regions).
- **COVER-06/07 Europe, COVER-08 world**: OSM base map tiles (a free provider that allows extensions, or self-hosted PMTiles), Photon / Nominatim for address search (respecting their usage policies), Transitous / national GTFS for transit, portal adapters per country, currency and number formats per country.

## 7. Later

| ID | Feature | Phase | Status |
|---|---|---|---|
| LATER-01 | Suspicious listing detection (outlier price, reused photos) | Later | todo |
| LATER-02 | Shared search (couple / flatmates) | Later | todo |
| LATER-03 | Listing tracking (to see → visit → application) and visit checklist | Later | todo |

**How**
- **LATER-01 suspicious listings** (M). Price per m² far below DVF (with DATA-03), same photos on several listings (perceptual hash of the first photo, local only).
- **LATER-02 shared search** (L). Export / import of a profile already works; real sharing needs sync (MAP-13) or a backend (CORE-05).
- **LATER-03 listing tracking** (M). A status per listing ID (to see, visited, applied) stored like placements, set from the badge, listed in the settings; visit checklist generated from the failed / unknown criteria.

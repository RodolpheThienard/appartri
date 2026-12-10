# Changelog

All notable changes to this project are documented here.

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versioning follows [SemVer](https://semver.org/).

## [Unreleased]

## [1.6.0] - 2026-12-10

### Added
- **Three new criteria** (SCORE-08), in “My criteria”, each with its importance and deal-breaker box:
  - price per m² at most X % above the flats sold nearby (DVF; listings for sale);
  - no serious risk at the address (Géorisques): refuse high risks, or medium and high ones;
  - yearly energy bill under a limit (ADEME energy ratings of the building; the flat's own when one has the listing's surface).

  They are checked on the listing page, where these sources are already asked: a result card says “open the listing to check”. The sales and risks lines become criterion lines when the criterion is on.

## [1.5.0] - 2026-12-09

### Added
- **Stop search in Bordeaux** (MAP-11): the area search finds Bordeaux's tram, bus, TER and river shuttle stops (1,641 stops, from TBM and SNCF data), looked up in the extension itself (accents and case ignored): nothing typed is sent anywhere. New “River shuttle” kind.
- **Main bus lines on the map** in Bordeaux: the Lianes (12 lines) in blue under the trams, with a second box shown under “Show the metro, train and tram lines”, off by default, kept in the settings file.
- **“No data here” in the badge** (COVER-05): for a listing outside the chosen city's data, the shops and activities nearby and the density lines say there is no data there, like the grocery stores, stations and public transport already did.

### Changed
- **Paris shops and vibe** refreshed with the OpenStreetMap data of 7 December (27,066 shops and activities).
- City data packs are now rebuilt every month from their sources (GTFS feeds, OpenStreetMap extracts) by the project's CI.

### Fixed
- The add-on validator's two “Unsafe call to import” warnings: the map library's script loading, never used by Appartri, is left out of the extension. The station name on the transit map is no longer a map popup (one more validator warning gone).

## [1.4.1] - 2026-12-09

### Changed
- **Faster public transport areas**: the estimate is about 6 times quicker (about 15 ms instead of 100 ms for a 45-minute area in Paris or Bordeaux, same result), and a listing is checked against such an area about twice as fast.

## [1.4.0] - 2026-12-09

### Added
- **Cycling time** for places (“Cycling time” in “Measured in”): the area reachable by bike is drawn on the map and scores the listings like the other travel times (“under 20 min by bike”). IGN's service has no bicycle profile, so the area is the distance ridden in that time on its pedestrian network (streets, paths, cycle tracks; no motorways), at **15 km/h** on average by default, a speed you can change on the advanced settings page (new “Cycling” section). Privacy notice updated.

## [1.3.1] - 2026-12-09

### Fixed
- **Public transport time in Bordeaux**: a place more than 20 minutes' walk from a tram stop or station (e.g. Saint-Médard-en-Jalles, Martignas) had no area on the map and fell back to a straight line; the **TBM buses** are now in Bordeaux's network (about 160 lines and 1,900 stops, school and on-demand buses left out), and a place far from any stop still gets the area reachable on foot. The estimate's note no longer mentions the RER and the PRIM key outside Paris. Bordeaux's network file grows from 16 to 141 KB; the transit map still draws the trams only.

## [1.3.0] - 2026-12-09

### Added
- **Bordeaux** in the city choice (COVER-09): tram A to F, TER and river shuttles for public transport times and the transit map, tram stations for the station criterion (lines in their TBM colors), Bordeaux Métropole's 2024 noise maps (roads, railways, Mérignac airport; day and night), population density, shops, markets and activities (OpenStreetMap: 2,869 places) and the vibe map. Stop search does not send the typed text to Île-de-France Mobilités outside Paris, and the PRIM key applies to Paris · Île-de-France only.
- **City data packs** (COVER-04): each city's data (shops, stations, rail network, noise, vibe and density maps) is downloaded from the Appartri website when the city is picked, with its progress above the settings, instead of being shipped in the extension; files are checked (SHA-256) and kept in the browser, so it works offline afterwards. Newer data is looked for after an update and at most once a month. The extension package goes from 1.9 MB to about 0.7 MB. Privacy notice updated: the website only receives the name of the city whose data is downloaded.

### Changed
- Texts that said "Île-de-France only" now say "outside the chosen city".

## [1.2.1] - 2026-12-08

### Changed
- Roadmap (ROADMAP.md and the website): 1.1 and 1.2 shown as released (transport lines, lighter settings page, city choice, start over); next is 1.3+, a richer Paris.

## [1.2.0] - 2026-12-08

### Added
- **City choice** (COVER-10): on first run, a welcome screen asks where you are looking; a **City** selector in the top bar of the settings switches later. Each city keeps its own places, areas, criteria and map position, and gets them back when you return to it (badge thresholds, language and advanced settings are shared). Paris / Île-de-France is available; Lyon, Marseille, Toulouse, Nice, Nantes, Montpellier, Strasbourg, Bordeaux, Lille and Rennes are listed as coming soon (V2). Existing settings become Paris' settings, unchanged, and settings backups carry every city.
- **Start over** (advanced settings, at the bottom): **Erase everything and start over** deletes everything Appartri keeps in the browser (every city's settings, placed listings, map layers, PRIM key, saved answers), after a confirmation, and opens the settings as on the first run. **Reset to defaults** moved to the same section.

### Changed
- **Shops, markets and activities are no longer shown on the settings map by default**: the thousands of points slowed the map down, and their file is now loaded only once one of them is checked (in “Shops nearby”). A choice you made is kept; “Shops around” from a badge still shows them.

### Fixed
- **“Restore defaults” could do nothing** (advanced settings): its confirmation was a browser dialog, which Firefox silently answers “no” once the user has blocked the page's dialogs. The question is now asked in the page, with Confirm and Cancel; same for importing a settings file and switching city.

## [1.1.4] - 2026-12-08

### Changed
- The saved listings and settings pages no longer ship the badge texts of every language a second time: they use the language table they already load (19 KB less; the saved listings page loads 89 KB before showing). The portals' pages keep their own badge texts.

## [1.1.3] - 2026-12-08

### Changed
- Tests: the public transport end-to-end test waits longer on slow machines and, if it times out, names the step and what it saw last (it failed now and then on Firefox ESR in CI).

## [1.1.2] - 2026-12-08

### Changed
- The settings, advanced settings and saved listings pages load only the texts of the language they show (about 28 KB less each): the settings page loads 79 KB before showing its panel.

## [1.1.1] - 2026-12-08

### Changed
- **Settings page opens faster**: the side panel (language, criteria, sections) is ready and translated in ~170 ms instead of ~700 ms. The map library (MapLibre, ~1 MB) now loads separately, read by the browser in the background while the panel is set up; the map shows up a little sooner too. The page loads 135 KB before showing the panel, against 1.3 MB before.
- Smaller extension: the font ships only its Latin subset (French and English), 26 KB less; no more module preload polyfill.

## [1.1.0] - 2026-12-08

### Added
- **Metro, RER or tram of my lines** (DATA-24): a new criterion in “Neighborhood”: check the lines you want (metro 1 to 14, 3bis, 7bis, RER A to E, trams T1 to T14) and a walking time; a listing gets the nearest station of one of them, named in the badge with its lines (“Metro 7, 14 (Pyramides): 4 min on foot”). Weighted or deal-breaker like the other criteria. Each line is shown with its logo in its official color (metro circle, RER square, tram pill), in the settings and in the badge. Île-de-France; the stations ship with the extension (IDFM open data), nothing is sent.
- **Metro, RER and tram lines on the map**: in “Neighborhood”, **Show metro, RER and tram lines on the map** draws every line in its colors from station to station (a schematic map) with the stations; a click on a station gives its name and lines. The lines picked in the station criterion stand out. Remembered, and kept in settings backups.

## [1.0.0] - 2026-12-08

### Added
- **Version 1.0 “Paris update”**: every criterion works in Paris and Île-de-France (places with walking, driving and public transport times, areas, listing criteria, shops, markets, activities, noise, vibe, density, sales nearby, energy ratings, risks), on SeLoger, Leboncoin and Bien'ici. First version submitted to addons.mozilla.org. Next: richer Paris (1.x), then the big French cities (V2).

## [0.31.4] - 2026-12-08

### Added
- Screenshots for the addons.mozilla.org listing (`store/amo/screenshots/`), with their captions.

## [0.31.3] - 2026-12-08

### Changed
- **Roadmap by coverage**: V1 is Paris and Île-de-France (1.0 “Paris update” on addons.mozilla.org, then 1.x), V2 the ten biggest French cities, V3 all of France; other browsers and countries come later. ROADMAP.md, FEATURE.md (every feature tagged V1, V2, V3 or Later) and the website's roadmap follow it.

## [0.31.2] - 2026-12-08

### Fixed
- **No more freeze with the “all my places reachable” area**: drawing it on the settings map took seconds with public transport places (every map cell was tested against every reachable disc); each place now paints only the cells it covers (~40 ms for two places).

## [0.31.1] - 2026-12-03

### Changed
- The “all my places reachable” area is now a box under “My places” (it was a button in “My areas”).

## [0.31.0] - 2026-12-03

### Added
- **Wanted area from my places**: in “My areas”, **Wanted area: all my places reachable** adds the area where every one of your places is within its travel time or distance (the most restrictive of them), drawn on the map and following your places. A listing in it is no longer “outside all your wanted areas” for lack of a drawn area.

### Changed
- **Shorter result cards**: on a search page, a badge's details show only its 3 most important lines (areas missed, deal-breakers and criteria not met first); the others are behind “Show all”, and the listing page still shows everything. The number is on the advanced settings page. The details no longer run off the bottom of the card (they scroll), and the badge text no longer falls back to an odd font on some Linux systems.

## [0.30.1] - 2026-12-03

### Added
- **Weekly check on the real portals** (CORE-14): every Monday the CI opens a search page and a listing on each portal with the extension and fails, with screenshots, when the badges stop appearing (a portal changed its pages). A portal that shows its anti-bot page to the CI is reported as blocked and skipped: today SeLoger and Leboncoin do, so only Bien'ici is checked automatically.

## [0.30.0] - 2026-12-03

### Added
- **Getting-started guide**: on install, the settings page opens on a short guide: let Appartri read the listing sites, add a place or an area, pick criteria, open a portal. Each step ticks itself when done; “Hide” closes it for good, and **Show the getting-started guide** (Feedback section) brings it back. Users who already set Appartri up do not see it.

## [0.29.1] - 2026-12-03

### Changed
- **Lighter background**: the gradient maps decode several times faster (Île-de-France noise map: ~250 → ~60 ms), and the Île-de-France noise maps (~16 MB once decoded) are loaded only for a listing outside the Grand Paris ones. Each time Firefox wakes the extension up after a pause, scoring a Paris page takes a fraction of the time and memory it did.

## [0.29.0] - 2026-12-02

### Changed
- **Energy ratings say what they mean**: the building's line now explains the usual class (“mostly E, inefficient”), gives the yearly energy bill these DPEs estimate (€ per m², and for the listing's surface), the bill of the flat's own record, and when its class can no longer be let (G since 2025, F from 2028, E from 2034). Bills are ADEME's conventional estimates (standard use, prices when the DPE was made).
- **Risks (Géorisques) hidden by default**: the line can be turned back on in the advanced settings (“Badge lines”); Géorisques is then asked only when it is shown. Settings that kept the former default are switched to the new one.

## [0.28.0] - 2026-12-02

### Changed
- **Data collection declared** (CORE-15): the extension now tells Firefox what leaves the browser, shown when installing: positions of listings and places, details read from the listing pages, and the text typed in the address and stop searches, sent only to the public data services that answer them. The website's privacy page lists each service (IGN, ADEME, DVF, Géorisques, Île-de-France Mobilités) and what it receives.

## [0.27.0] - 2026-12-02

### Added
- **Price per m² against flats sold nearby** (DATA-03): on a listing for sale, a line gives the flats sold in its cadastral section since three years ago (DVF, the official sales records), their median price per m² and the middle half, and how far the listing is from it (“12% above”). Flats of a similar size are counted when there are enough of them. Information only, in “Show all” by default.
- **Natural and technological risks** (DATA-04): on a listing page, a line gives the risks Géorisques knows at the address (flooding, rising groundwater, clay shrink-swell, radon, polluted soil, hazardous pipelines…) with their level. Information only, in “Show all” by default.
- **Address from the listing's energy rating** (GEO-03): when a portal hides the address but shows the DPE, the ADEME record with the same surface and consumption figure (or class) in the listing's postcode, near the portal's estimate, gives its building, if only one matches. Matched on the consumption figure (SeLoger, Bien'ici), the address counts as exact; on the class only, as likely. The badge says where the address comes from.

### Changed
- Online lookups (street, energy rating, sales, risks) no longer hold the badge: it shows at once with the portal's position, then moves or completes itself when the answers come.

## [0.26.0] - 2026-12-02

### Added
- **Position from the listing text** (GEO-02): when a portal gives only the district or an area, a street or a station named in the title or description (“rue Monge”, “métro Censier-Daubenton”) places the listing there, if it lies near the portal's estimate. Still approximate; the badge says which street. Remembered for the listing's result cards.
- **Energy ratings recorded in the building** (DATA-02): on a listing page with its address (or placed by hand), a line gives the DPE records of the building from the ADEME open data: how many, the usual class and the range, the construction period, and the record of a flat with the listing's surface, with a warning when it differs from the class the listing gives. Information only, in “Show all” by default, with its own choice on the advanced settings page.
- **Noise in all of Île-de-France, airports and night level** (DATA-05): the noise criterion and map now cover the whole region (main roads and railways outside the Grand Paris, at 50 m), the airports (noise exposure plans of Roissy, Orly, Le Bourget and the smaller airfields), and the badge gives the night level (Ln) next to the day one. A line says when the loudest source is air traffic.

### Changed
- **Lighter and faster**: the portals' pages load only the badge texts (content scripts about a third smaller: 103 → 70 KB); the gradient maps are stored with a better lossless encoding, and the Île-de-France noise maps no longer repeat the Grand Paris (maps 1.33 → 0.99 MB in all); the settings map colors its layers without blocking the page.
- The settings map could stay without its stores and shops when a listing's surroundings opened while the map was still busy loading.
- **Online data layer** (CORE-03): every online source (energy ratings, street geocoding) is asked by the background script through one layer: answers cached per source (30 to 90 days), one request per position even with many badges, requests spaced, retried with backoff (10 s timeout), and an older answer kept for when the service cannot be reached. “Clear cache” empties it too.

## [0.25.0] - 2026-12-02

### Added
- **Parks, health and activities** (Île-de-France): a criterion “each of these within N minutes on foot” in the Neighborhood section, for parks, pharmacies, doctors, sports facilities, public swimming pools, cinemas, libraries and theatres, with one badge line per kind. Parks are measured to their edge, not their center.
- “Around on foot” information line in every badge (nearest park, pharmacy, doctor… of each kind within 20 minutes), in “Show all” by default, with its own choice on the advanced settings page.
- These places on the settings map (small dots, a color per kind) and in **Shops around** (how many within the walking time, the nearest of each kind).
- Three checkboxes under the settings map: **Shops**, **Markets**, **Parks, health and activities**, each shown or hidden on its own (all on by default, remembered, kept in backups). The legend fades what is hidden.

### Changed
- The shop file holds 27,000 places (652 KB; positions stored as differences, so it grew less). Pharmacies, doctors and sports facilities are kept without names.

## [0.24.0] - 2026-12-01

### Added
- **Save** button on every badge (SeLoger, Leboncoin, Bien’ici): saves the listing as it is, with its price, surface and rooms, to the saved listings page, without placing it on the map; its position keeps coming from the portal (or its estimate) until you give its address or move it. Once saved, the button says “Saved ✓” and opens the page.
- **Saved listings page** (link in the “Saved listings” section of the settings, formerly “Placed listings”): every listing you saved or placed on the map, in two columns, with its link to the portal, a **name** and an **address** you can change (pick a search result: the listing moves there), the price, surface and rooms it had when placed, and its **score out of 100** with every line of the badge (time to work and your other places, areas, criteria, shops and market around, density), computed with your current settings. Listings placed before this version have no price / surface saved: place them again from their badge to add them.

### Changed
- Version 1.0 is named **“Paris update”** (README, roadmap, website).
- The “Placed listings” section of the settings is now “Saved listings” and only names the listings; the rest is on the new page.

### Fixed
- Settings map: opening a listing’s surroundings could leave the shops hidden when the shops were turned off (two refreshes finishing in the wrong order).

## [0.23.0] - 2026-12-01

### Added
- **Markets with their days** (Île-de-France): markets are a kind of the food shop criterion ("a market within N minutes"), and the badge, the map (pink dots, the popup gives days and hours) and **Shops around** show the days they are held ("Marché Monge (market, Wed, Fri, Sun): 6 min on foot"). Markets also have an information line of their own in every badge ("Nearest market: Marché Monge (Wed, Fri, Sun), 6 min on foot"), apart from the "Shops on foot" line: in "Show all" by default, with its own choice on the advanced settings page. 510 markets from OpenStreetMap, days known for 300 of them; in Paris, days and hours come from the city's "Marchés découverts" open data (ODbL).

## [0.22.1] - 2026-12-01

### Performance
- Moving the settings map no longer re-scores every badge on open portal tabs (its position is saved in the profile on each move, which changes no score).
- The settings map sends its 12,500 shops to the map once; following the criteria only changes a paint expression (before: rebuilt and sent again on every profile change, each map move included).
- Nearest shop lookups (food shop criterion, "Shops on foot" line) scan the shops once for every kind instead of once per kind: about 6 times faster per listing.

## [0.22.0] - 2026-12-01

### Changed
- **Backup** moved to the advanced settings page, and the file now holds **every user setting**: the profile (places, areas, criteria, thresholds, advanced settings, language, map position), listings placed by hand, and now also what the map shows (stores, noise, vibe, density) and the closed sections. What the extension computes (reachable areas, caches) is not exported, and the PRIM API key never is. Older backup files still import (what they do not hold is kept). **Clear cache** moved with it.

## [0.21.0] - 2026-12-01

### Added
- **Food shops nearby** (Île-de-France): a criterion "each of these within N minutes on foot" for bakeries, greengrocers, butchers, cheese shops, fishmongers and delicatessens, with one badge line per kind (nearest shop, its name and walking time). The score averages the kinds; as a deal-breaker, every kind must be within the time.
- **Shops on foot** line in every badge (information, no effect on the score): walking time to the nearest grocery store and food shop of each kind within 20 minutes, nearest first; kinds already checked by a criterion are left out. In "Show all" by default; its own choice on the advanced settings page (always / in "Show all" / never; never also skips the lookup).
- Food shops on the settings map (small dots colored by kind, from a closer zoom; faded when not checked in the criterion), and in **Shops around**: how many of each kind are within the walking time and the nearest one of each kind.

### Changed
- The shipped shop file now holds grocery stores and food shops (about 12,500 shops from OpenStreetMap, 350 KB, positions stored relative to a corner); `npm run shops:data` runs `scripts/build-shops.mjs`.

## [0.20.0] - 2026-12-01

### Added
- **Advanced settings page** ("Advanced settings" in the top bar of the settings), with a warning and a "Reset to defaults" button that keeps places, areas and criteria:
  - points of each importance level (low / medium / high, 1 / 2 / 3 by default) and how the 100 points of the score are currently shared between your places and criteria;
  - the lines of the badges on the portals, each kind on its own (position, areas, places, listing criteria, grocery store, noise, vibe, density): **always shown**, **in "Show all"** (a link in the badge unfolds them) or **never shown**. The score and color do not change. By default: how the position was found, the noise and the vibe in "Show all", the density never shown;
  - the neighborhood vibe scale (points per bar, per place to eat, per place open late; where calm ends and lively starts), also used to color the map;
  - the population density levels.
  Saved in the profile (backups included, with a format version so defaults can change later); older profiles get the former fixed values.

## [0.19.0] - 2026-12-01

### Added
- **Population density** (DATA-23), Île-de-France: shown as information at the end of the badge, e.g. "Population density 24,300 inhab./km² (dense)", whenever the listing's position is known; no effect on the score. From the INSEE Filosofi 2021 200 m grid, on a ~200 m gradient map shipped with the extension (71 KB, `npm run density:map`).
- Settings map: "Show population density on the map", from residential to very dense, with its legend.
- **"Show only this on the map"**: a checkbox at the top of each section that draws on the map (places, areas, shops, neighborhood, placed listings) hides everything the other sections draw while it is checked; one at a time.

### Fixed
- Settings map: a gradient layer (noise, vibe) turned on while another map image was still loading could never appear.

## [0.18.0] - 2026-12-01

### Added
- **Neighborhood vibe** (DATA-18), Île-de-France: a new criterion in the "Neighborhood" section, "calm", "balanced" or "lively", weighted or a deal-breaker (the neighboring vibe gets half the points). It counts bars (counted twice) and places to eat within 200 m of the listing, plus 2 points for each one open after midnight (from their OpenStreetMap opening hours; nightclubs always), from two ~100 m gradient maps built from OpenStreetMap and shipped with the extension (83 KB, `npm run vibe:map`). Badge: "Lively neighborhood: 10+ bars, 30+ places to eat within 200 m, 8+ open after midnight (you want calm)".
- Settings map: "Show the neighborhood vibe on the map", colored from balanced to very lively, with its legend.

### Changed
- The noise and vibe maps share one gradient-map reader (`src/lib/raster.ts`) and one map layer (`gradient-layers.ts`); the build scripts share one PNG writer.

## [0.17.3] - 2026-12-01

### Added
- License: [PolyForm Noncommercial 1.0.0](LICENSE.md). Free to use, change and share for noncommercial purposes, crediting the project (required notice); no commercial use. Third-party data and fonts keep their own licenses ([NOTICE.md](NOTICE.md)). Linked from the README and the website footer.

## [0.17.2] - 2026-12-01

### Changed
- Lighter on portal pages: drawing the badges no longer triggers another full pass over the results, DOM changes are not inspected while an update is already on its way, the layout of new result cards is read once per pass instead of once per card, and a badge's style sheet is parsed once rather than on every update.

## [0.17.1] - 2026-12-01

### Added
- Website: a **Roadmap** page (milestones, what is done, in progress and next) with buttons to suggest a feature and see the ideas already proposed; linked from every page and from "Coming next".
- Website: the latest released version on the home and roadmap pages, refreshed from the repository's `VERSION` file; the release script also updates it in the pages and in ROADMAP.md.

### Changed
- ROADMAP.md: noise (Grand Paris) marked done, current version 0.17.0.

## [0.17.0] - 2026-12-01

### Added
- **Road and rail noise** (DATA-05, Grand Paris): a new **Neighborhood** section in the settings with a noise criterion ("loudest band accepted", 55–60 dB to ≥ 75 dB Lden) and a **noise gradient map** on the settings map, on demand. The badge gives the band at the listing's façades, e.g. "Traffic noise 65–70 dB (max 70 dB)". Data: strategic noise maps 2022 of roads, SNCF and RATP lines (DRIEAT Île-de-France, Licence Ouverte), turned into a 25 m grayscale image shipped with the extension (~240 KB, nothing sent anywhere). Outside the Métropole du Grand Paris the criterion is skipped
- `npm run noise:map -- <unzipped maps> <communes.geojson>` rebuilds the noise map

## [0.16.1] - 2026-12-01

### Fixed
- End-to-end test "places a listing by hand" was flaky: its click on the map could land on a place marker. It now waits for the map to stop moving and clicks off-center

### Changed
- The repository is public: the website is served from its `gh-pages` branch (`npm run site:publish`), and ideas / bug reports from the website open issues here for everyone

## [0.16.0] - 2026-12-01

### Added
- **Project website** (source in `website/`, for appartri.unimplemented.fr): home page, feedback page and privacy notice, in English and French. The feedback page opens a prefilled GitHub issue on this repository (idea or bug issue forms in `.github/ISSUE_TEMPLATE/`)
- The extension **version** is shown in the settings top bar
- **Feedback** section in the settings: **Suggest a feature** and **Report a bug** open the project website ([appartri.unimplemented.fr](https://appartri.unimplemented.fr/)) with the version and browser filled in (nothing else is sent); **Share Appartri** opens the system share sheet, or copies the link

## [0.15.1] - 2026-12-01

### Documentation
- **Roadmap**: new [ROADMAP.md](ROADMAP.md) with the ordered milestones (everyday life → MVP data → 1.0 on addons.mozilla.org → all of France → richer V1 → V2 Chrome, Safari, Europe → V3 world) and charts; a compact chart in the README
- **Geographic coverage** plan (Île-de-France → France → Europe → world) and a **How** note for every open feature in FEATURE.md: approach, data source, dependencies, size and when it is done

## [0.15.0] - 2026-12-01

### Added
- **Shops nearby** section in the settings (DATA-21): the grocery store criterion moved there (same settings, nothing to redo), and grocery stores are shown on the map (Île-de-France, from zoom 11): colored by price range, sized by store size, faded when they do not match the criterion; click one for its name. Can be turned off
- **Shops around** button on every located badge: opens the settings map on the listing with its walking circle, a summary of the stores within that time (by price range and size) and the nearest stores with their walking time

## [0.14.0] - 2026-12-01

### Added
- **Grocery store within walking distance** (DATA-21, Île-de-France): a new criterion in My criteria, "a store of at least this size (convenience store, supermarket, hypermarket), in these price ranges (hard-discount, low, average, high), within N minutes on foot". The badge names the nearest matching store and its walking time. Stores come from OpenStreetMap and ship with the extension (~100 KB, ~4,200 stores): no position is sent anywhere. Size and price range come from the brand (our reading of public price surveys, an indication only); outside Île-de-France the criterion is skipped
- `npm run shops:data` rebuilds the store list from OpenStreetMap (one Overpass query)

## [0.13.0] - 2026-12-01

### Added
- **Public transport times** (DATA-01, Île-de-France): a place can be measured by "Public transport time". **No account or key needed**: the reachable area is estimated in the extension from the Île-de-France rail network it ships (metro, RER, Transilien / TER, tram, cable car; ~65 KB, built from the Île-de-France Mobilités open timetables): walk to a station, average weekday-morning wait, ride, changes, walk at the end. Buses are not included
- Optional **PRIM API key** (free, from Île-de-France Mobilités) in the place's card for exact timetables, buses included (weekday 8:30 departure). The key stays on this device, is sent only to PRIM and is never put in backups; if PRIM refuses it or its quota is reached, the estimate is used
- `npm run transit:network -- <unzipped GTFS dir>` rebuilds the rail network from a newer IDFM GTFS

## [0.12.1] - 2026-12-01

### Fixed
- Firefox ESR end-to-end tests: settings fields are scrolled clear of the sticky section menu before being clicked

## [0.12.0] - 2026-12-01

### Added
- **My criteria** (MAP-06): max price (rent or purchase), max price per m², min surface, min rooms and worst energy class, each one optional, weighted and possibly a deal-breaker. A criterion the listing does not mention is skipped (a deal-breaker one keeps the badge from green). With criteria only, listings are scored without being located
- **Travel times** (MAP-03): each place can be measured by walking or driving time instead of a straight line; the reachable area (isochrone, IGN Géoplateforme) is drawn on the map and used in the score. Public transport is not offered by that service yet
- **Place a listing by hand** (GEO-04): "Place on map" on any badge opens the settings map; one click sets the listing's position, used from then on in every badge. Placed listings are listed in a new "Placed listings" section, can be moved (drag the marker) or deleted, and are saved in settings backups
- **Energy class** read on Leboncoin and Bien'ici listing pages (already read on SeLoger)
- **Cache size and "Clear cache"** in the Backup section (CORE-02): empties remembered listing positions and geocoded districts, keeps settings and placed listings

### Changed
- Profile format: `criteria` and per-place `travel` added; older profiles and backup files load unchanged

## [0.11.1] - 2026-12-01

### Changed
- **Renamed to Appartri** (was Apapartri), with the GitHub repository (`RodolpheThienard/appartri`): extension name, settings page, badges, archives (`appartri-<version>-firefox.zip`) and backup files (`appartri-settings-<date>.json`)
- The Firefox add-on ID is unchanged (`apapartri@rodolphethienard.github.io`), so installing the new version over the old one keeps your settings; backups exported under the old name still import

## [0.11.0] - 2026-12-01

### Added
- **Bien'ici support**: badges on search results and on listing pages (which open over the results). Bien'ici pages give no coordinates, so listings are placed at their district ("75016 Paris 16e (Chaillot)"), shown as approximate (SITE-04)
- Bien'ici anonymized fixtures (generator script), unit tests on the real saved pages, E2E tests on Bien'ici pages served as www.bienici.com

### Changed
- Price, rooms and surface text helpers shared by the portal adapters (`src/lib/sites/text.ts`)
- The site access banner now also covers Bien'ici: after updating, click "Allow access" in the settings if Bien'ici badges do not show

## [0.10.0] - 2026-11-30

### Added
- **Leboncoin support**: badges on search results (and "similar listings") and on listing pages, real-estate ads only (rentals, sales, flatshares). Leboncoin gives no coordinates, so listings are placed at their district ("Paris 75007 · Quartier Invalides"), shown as approximate (SITE-02)
- Leboncoin anonymized fixtures (generator script), unit tests on the real saved pages, E2E tests on Leboncoin pages served as www.leboncoin.fr

### Changed
- One content-script engine shared by every portal, with a small adapter per site (`src/lib/sites/`); listing pages without coordinates are now located from their district too
- The site access banner covers every supported portal (SeLoger, Leboncoin): after updating, click "Allow access" in the settings if Leboncoin badges do not show

## [0.9.0] - 2026-11-30

### Added
- **Section menu** at the top of the settings sidebar (stays visible while scrolling): one chip per section to open / close it; opening scrolls to the section (UI-03)
- **Collapsible sections**: click a section header (My places, My areas, Badge colors, Backup…) to open or close it; closed sections are remembered, also across versions
- Any future section declared with `data-section` gets its menu entry and open / close behavior automatically

## [0.8.0] - 2026-11-30

### Changed
- **Lighter content script** on SeLoger: embedded page data (up to hundreds of kB of JSON) is parsed once instead of on every page change; DOM changes are filtered (only result cards, embedded data, our badges or a new address matter, carousels / ads are ignored); work runs when the browser is idle; caches are bounded
- Settings kept in development too: `npm run dev` reuses a persistent Firefox profile (`.dev-profile/`, git-ignored) and keeps the extension storage on reloads

### Fixed
- Search results rendered without an address line (e.g. after navigating from the home page) are now located from the town in the card title or in the listing URL, with the Paris / Lyon / Marseille arrondissement turned into a postcode, instead of "Location unknown"
- The badge details of a search result now say what its position was estimated from (district, town, postcode), or that the card had no location data

### Added
- Tests: settings kept when a new version is installed over the old one, no work on unrelated page changes, results added by infinite scroll, card fallbacks

## [0.7.1] - 2026-11-30

### Fixed
- Search results stuck on "Location unknown": a failed geocoding request (network error, service busy) was treated as "district not found" for the whole page. Errors are now retried automatically (after 5 s, 20 s, 60 s); meanwhile the card shows a grey "Locating from the district…" badge, and a clear message if the service stays unreachable
- District estimation finds more districts: when nothing matches the listed postcode (SeLoger sometimes lists a wrong one), the district is searched within its town and département before falling back to the town, then to the postcode's town

### Changed
- District geocoding requests are paced (3 at a time) by the background script
- E2E tests no longer reach the geocoding service (it resolves locally), so they never depend on the network

## [0.7.0] - 2026-11-30

### Added
- **Badges on SeLoger search results**: every result card gets a compact red / yellow / green badge with its score, details on hover (SCORE-02, UI-02)
- Search results carry no coordinates: a result uses the exact position remembered from its listing page if you opened it, otherwise its district center (IGN geocoding in the background, cached 90 days), shown as approximate so never green (GEO-05)
- Results loaded later (scroll, pagination) are read from the card markup when they are not in the page's embedded data
- Listing data now includes district and energy class (DPE letter) for upcoming criteria
- Anonymized search results fixture, unit tests on district geocoding (real IGN responses) and search parsing, E2E tests on result badges

## [0.6.0] - 2026-11-30

### Added
- **Settings backup**: "Export settings" saves places, areas, thresholds and language to `apapartri-settings-<date>.json`; "Import settings" restores such a file after confirmation (invalid files are rejected, older formats repaired) (MAP-12)

## [0.5.0] - 2026-11-30

### Changed
- New **neo-brutalist** look for the settings page and the listing badge: cream background, thick ink borders, hard offset shadows, flat vibrant colors (red, violet, teal, yellow, orange), Space Grotesk font bundled in the extension (no external request), light and dark themes; map areas and markers in the same style

## [0.4.0] - 2026-11-30

### Added
- Places can be added by **typing an address** (French address search, Géoplateforme / IGN); the address is shown on the place card (MAP-02)
- Areas can be a **radius around an address or a transit stop** (Île-de-France metro, bus, tram, RER/train stops from IDFM open data, plus metro/train stations elsewhere in France), wanted or avoided, radius editable; drawing areas on the map still works (MAP-10)
- Unit tests on real API responses (tests/fixtures/api/) and E2E tests for both searches, with the APIs answered from those fixtures

### Fixed
- Distance and radius fields accept both "0.8" and "0,8": a number typed with a dot in the French UI was silently replaced by the default

## [0.3.2] - 2026-11-30

### Fixed
- The sources archive (`*-sources.zip`, for Mozilla review) no longer includes the raw portal pages saved in `tests/fixtures/*/raw/`

## [0.3.1] - 2026-11-30

### Added
- `npm run release` (patch / minor / major): bumps every version file, moves the changelog entries, runs the checks, commits, tags and pushes
- `pre-push` hook refusing to push a `main` commit without its version tag (every push is a release)
- README: how to test the extension in Firefox, temporarily (dev mode, `about:debugging`) and permanently (ESR / Developer Edition / Nightly unsigned, or Mozilla-signed)

## [0.3.0] - 2026-11-30

First scored listings: SeLoger listing pages get a red / yellow / green badge from the places and areas set on the map.

### Added
- First scored listings on **SeLoger**: a floating red / yellow / green badge with the score on listing pages, details on hover, updated live when the criteria change (SITE-01, SCORE-02, SCORE-03)
- SeLoger adapter reading the listing data embedded in the page: id, price, surface, rooms, town, coordinates; areas instead of an address are marked approximate (SITE-01, GEO-01)
- Scoring engine: places with a max distance, weight and deal-breaker flag; wanted / avoided areas; adjustable thresholds; approximate locations never show green (SCORE-01, SCORE-04, SCORE-07)
- Settings editor: add places by clicking the map (draggable markers), draw wanted / avoided areas, set badge thresholds (MAP-02, MAP-04, MAP-06)
- SeLoger site access banner in the settings when the permission is missing (CORE-09)
- Anonymized SeLoger fixtures (generator script), unit tests for scoring and parsing, E2E tests for the editor and the badge on fixture pages served as www.seloger.com

### Changed
- E2E tests install the unpacked build (Firefox cannot load content scripts from an .xpi installed through WebDriver)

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

[Unreleased]: https://github.com/RodolpheThienard/appartri/compare/v1.6.0...HEAD
[1.6.0]: https://github.com/RodolpheThienard/appartri/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/RodolpheThienard/appartri/compare/v1.4.1...v1.5.0
[1.4.1]: https://github.com/RodolpheThienard/appartri/compare/v1.4.0...v1.4.1
[1.4.0]: https://github.com/RodolpheThienard/appartri/compare/v1.3.1...v1.4.0
[1.3.1]: https://github.com/RodolpheThienard/appartri/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/RodolpheThienard/appartri/compare/v1.2.1...v1.3.0
[1.2.1]: https://github.com/RodolpheThienard/appartri/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/RodolpheThienard/appartri/compare/v1.1.4...v1.2.0
[1.1.4]: https://github.com/RodolpheThienard/appartri/compare/v1.1.3...v1.1.4
[1.1.3]: https://github.com/RodolpheThienard/appartri/compare/v1.1.2...v1.1.3
[1.1.2]: https://github.com/RodolpheThienard/appartri/compare/v1.1.1...v1.1.2
[1.1.1]: https://github.com/RodolpheThienard/appartri/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/RodolpheThienard/appartri/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/RodolpheThienard/appartri/compare/v0.31.4...v1.0.0
[0.31.4]: https://github.com/RodolpheThienard/appartri/compare/v0.31.3...v0.31.4
[0.31.3]: https://github.com/RodolpheThienard/appartri/compare/v0.31.2...v0.31.3
[0.31.2]: https://github.com/RodolpheThienard/appartri/compare/v0.31.1...v0.31.2
[0.31.1]: https://github.com/RodolpheThienard/appartri/compare/v0.31.0...v0.31.1
[0.31.0]: https://github.com/RodolpheThienard/appartri/compare/v0.30.1...v0.31.0
[0.30.1]: https://github.com/RodolpheThienard/appartri/compare/v0.30.0...v0.30.1
[0.30.0]: https://github.com/RodolpheThienard/appartri/compare/v0.29.1...v0.30.0
[0.29.1]: https://github.com/RodolpheThienard/appartri/compare/v0.29.0...v0.29.1
[0.29.0]: https://github.com/RodolpheThienard/appartri/compare/v0.28.0...v0.29.0
[0.28.0]: https://github.com/RodolpheThienard/appartri/compare/v0.27.0...v0.28.0
[0.27.0]: https://github.com/RodolpheThienard/appartri/compare/v0.26.0...v0.27.0
[0.26.0]: https://github.com/RodolpheThienard/appartri/compare/v0.25.0...v0.26.0
[0.25.0]: https://github.com/RodolpheThienard/appartri/compare/v0.24.0...v0.25.0
[0.24.0]: https://github.com/RodolpheThienard/appartri/compare/v0.23.0...v0.24.0
[0.23.0]: https://github.com/RodolpheThienard/appartri/compare/v0.22.1...v0.23.0
[0.22.1]: https://github.com/RodolpheThienard/appartri/compare/v0.22.0...v0.22.1
[0.22.0]: https://github.com/RodolpheThienard/appartri/compare/v0.21.0...v0.22.0
[0.21.0]: https://github.com/RodolpheThienard/appartri/compare/v0.20.0...v0.21.0
[0.20.0]: https://github.com/RodolpheThienard/appartri/compare/v0.19.0...v0.20.0
[0.19.0]: https://github.com/RodolpheThienard/appartri/compare/v0.18.0...v0.19.0
[0.18.0]: https://github.com/RodolpheThienard/appartri/compare/v0.17.3...v0.18.0
[0.17.3]: https://github.com/RodolpheThienard/appartri/compare/v0.17.2...v0.17.3
[0.17.2]: https://github.com/RodolpheThienard/appartri/compare/v0.17.1...v0.17.2
[0.17.1]: https://github.com/RodolpheThienard/appartri/compare/v0.17.0...v0.17.1
[0.17.0]: https://github.com/RodolpheThienard/appartri/compare/v0.16.1...v0.17.0
[0.16.1]: https://github.com/RodolpheThienard/appartri/compare/v0.16.0...v0.16.1
[0.16.0]: https://github.com/RodolpheThienard/appartri/compare/v0.15.1...v0.16.0
[0.15.1]: https://github.com/RodolpheThienard/appartri/compare/v0.15.0...v0.15.1
[0.15.0]: https://github.com/RodolpheThienard/appartri/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/RodolpheThienard/appartri/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/RodolpheThienard/appartri/compare/v0.12.1...v0.13.0
[0.12.1]: https://github.com/RodolpheThienard/appartri/compare/v0.12.0...v0.12.1
[0.12.0]: https://github.com/RodolpheThienard/appartri/compare/v0.11.1...v0.12.0
[0.11.1]: https://github.com/RodolpheThienard/appartri/compare/v0.11.0...v0.11.1
[0.11.0]: https://github.com/RodolpheThienard/appartri/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/RodolpheThienard/appartri/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/RodolpheThienard/appartri/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/RodolpheThienard/appartri/compare/v0.7.1...v0.8.0
[0.7.1]: https://github.com/RodolpheThienard/appartri/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/RodolpheThienard/appartri/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/RodolpheThienard/appartri/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/RodolpheThienard/appartri/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/RodolpheThienard/appartri/compare/v0.3.2...v0.4.0
[0.3.2]: https://github.com/RodolpheThienard/appartri/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/RodolpheThienard/appartri/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/RodolpheThienard/appartri/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/RodolpheThienard/appartri/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/RodolpheThienard/appartri/compare/v0.0.2...v0.1.0
[0.0.2]: https://github.com/RodolpheThienard/appartri/compare/v0.0.1...v0.0.2
[0.0.1]: https://github.com/RodolpheThienard/appartri/releases/tag/v0.0.1

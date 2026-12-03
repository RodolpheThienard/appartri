# Roadmap

What comes next for Appartri, in order. Each milestone builds on the previous one and ships as a few minor releases (every push is a release). Current version: **0.30.1**.

How each feature will be built (approach, data source, dependencies, size, done when) is in the **How** notes of [FEATURE.md](FEATURE.md); the product vision is in [PLAN.md](PLAN.md).

```mermaid
flowchart TB
  subgraph toV1["Towards 1.0"]
    direction LR
    done["<b>Done · v0.1 – 0.17</b><br/>Map settings<br/>SeLoger · Leboncoin · Bien'ici<br/>Badges and score<br/>Walk / car / transit times<br/>Supermarkets (Île-de-France)<br/>Noise (Grand Paris)"]
    m1["<b>1 · Everyday life</b><br/>v0.18 – 0.20<br/>Shops by category · Markets<br/>Activities · Parks · Vibe"]
    m2["<b>2 · MVP data</b><br/>v0.19 – 0.23<br/>API cache layer<br/>DVF prices · Energy rating<br/>Risks · Noise"]
    m3["<b>3 · Version 1.0 “Paris update”</b><br/>On addons.mozilla.org<br/>Privacy · Portal smoke test"]
    done --> m1 --> m2 --> m3
  end
  subgraph after["After 1.0"]
    direction LR
    m4["<b>4 · All of France</b> · V1<br/>Regional data packs<br/>Transit + shops everywhere"]
    m5["<b>5 · Richer V1</b><br/>Schools · Fiber · Building<br/>PAP · Side panel · Heatmap"]
    m6["<b>6 · V2</b><br/>Chrome · Safari<br/>Settings sync · Europe"]
    m7["<b>7 · V3</b><br/>World"]
    m4 --> m5 --> m6 --> m7
  end
  toV1 --> after
  classDef done fill:#43d17a,stroke:#141414,stroke-width:2px,color:#141414
  classDef next fill:#ffd84d,stroke:#141414,stroke-width:3px,color:#141414
  classDef later fill:#fbf3e9,stroke:#141414,stroke-width:2px,color:#141414
  classDef group fill:none,stroke:#999,stroke-dasharray:4 3
  class done done
  class m1 next
  class m2,m3,m4,m5,m6,m7 later
  class toV1,after group
```

🟩 done · 🟨 next · ⬜ later

## Coverage

The richest open data is in Île-de-France, so that is where every criterion works first. Coverage then grows region by region.

```mermaid
flowchart LR
  idf["<b>Île-de-France</b><br/>MVP · now<br/>Transit estimate + PRIM<br/>Supermarkets"]
  fr["<b>France</b><br/>V1<br/>Mainland + overseas<br/>Regional data packs"]
  eu["<b>Europe</b><br/>V2<br/>Portals per country<br/>OSM map · GTFS"]
  world["<b>World</b><br/>V3<br/>Country-agnostic criteria first"]
  idf --> fr --> eu --> world
  classDef now fill:#ffd84d,stroke:#141414,stroke-width:3px,color:#141414
  classDef later fill:#fbf3e9,stroke:#141414,stroke-width:2px,color:#141414
  class idf now
  class fr,eu,world later
```

## Milestones

### 1. Everyday life around the flat (v0.18 – v0.20)
Goal: from "a supermarket nearby" to "what daily life looks like here". Builds on the store list and the "Shops nearby" section shipped in 0.14–0.15.
1. **POI pack** (DATA-20): generalize `idf.json` (supermarkets) into one Île-de-France points-of-interest file with categories, and one criterion type "a <category> within N min on foot" — ✅ (v0.21).
2. **Greengrocers, bakeries, butchers, cheese shops** (DATA-20) — ✅ Île-de-France (v0.21) — and **markets with their days** (DATA-22) — ✅ Île-de-France (v0.23).
3. **Activities and green spaces** (DATA-19, DATA-13): parks, sport, culture; then healthcare — ✅ Île-de-France (v0.25).
4. **Neighborhood vibe** (DATA-18): bar / restaurant / nightlife density — ✅ Île-de-France (v0.18).
5. **Population density** (DATA-23): information and map layer — ✅ Île-de-France (v0.19).

Done when: the "Shops around" view shows every category, each can be a criterion, still Île-de-France only, the extension stays under ~1 MB of shipped data.

### 2. Finish the MVP data (v0.19 – v0.23)
Goal: the four MVP criteria the portals hide. All need the listing position, all are network calls → first a shared, cached API layer.
1. **API layer** (CORE-03): cache per (source, position), quotas, retries, offline-safe — ✅ (v0.26).
2. **Price per m² vs nearby sales** (DATA-03, DVF) — ✅ (v0.27).
3. **Actual energy rating** (DATA-02, ADEME DPE) — ✅ for listings with their address (v0.26); finding the address from it (GEO-03) ✅ (v0.27).
4. **Risks** (DATA-04, Géorisques) — ✅ (v0.27).
5. **Noise** (DATA-05) — ✅ road and rail noise in the Grand Paris (v0.17); all of Île-de-France, airports and night level (v0.26).
6. **Address geocoding from the listing text** (GEO-02) — ✅ streets and stations named in the listing (v0.26).

Done when: a listing badge explains price, energy, risks and noise with their sources, and nothing is fetched twice for the same position.

### 3. Version 1.0 “Paris update” on addons.mozilla.org
Goal: anyone can install it from the store.
1. ~~Data collection declaration and privacy notice (CORE-15)~~ (done), published on the project website appartri.unimplemented.fr (CORE-20), which also receives the feedback.
2. ~~Weekly smoke test on the real portals (CORE-14)~~ (done; portals showing an anti-bot page are skipped); unit test coverage of the adapters (CORE-08).
3. Listed, signed release on AMO (listing ready in `store/amo/`); ~~first-run onboarding (site access, first place)~~ (done).

Done when: 1.0 “Paris update” (every criterion working in Paris and Île-de-France) is installable from AMO and the CI warns when a portal changes its markup.

### 4. All of France (V1)
Goal: every criterion works outside Paris (COVER-02, COVER-03, DATA-01, DATA-21, MAP-11).
1. **Regional data packs** (COVER-04): POIs and rail networks per region, downloaded on demand from the project's GitHub releases, cached in IndexedDB.
2. Public transport estimate for every region (regional GTFS).
3. POIs for every region; transit stop search everywhere.

Done when: a Lyon or Bordeaux listing gets the same badge as a Paris one, and the extension itself does not grow.

### 5. Richer V1
Schools (DATA-11), fiber (DATA-10), building (DATA-08, DATA-09), air (DATA-12), rent caps (DATA-15), sunlight (DATA-06), PAP (SITE-03), listing side panel (SCORE-05), data layers and heatmap (MAP-07, MAP-08), profiles (MAP-09), towns / districts as areas (MAP-05), text extraction (SITE-06), hide red listings (SCORE-06), i18n (I18N-05, I18N-06).

### 6. V2 — more browsers, Europe
Chrome then Safari (CORE-06/07/11/12), settings sync (MAP-13), Europe (COVER-06, COVER-07), shared backend if needed (CORE-05), V2 data and listing features (DATA-14/16/17, SITE-05/07/08, LATER-*).

### 7. V3 — world (COVER-08)

---

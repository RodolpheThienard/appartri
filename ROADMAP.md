# Roadmap

What comes next for Appartri, in order. Current version: **1.2.0**.

The major versions follow where the extension works:

| Version | Coverage | Status |
|---|---|---|
| **V1** — 1.0 “Paris update”, then 1.x | Paris and Île-de-France | 1.0 released, in review on addons.mozilla.org |
| **V2** — 2.x | The ten biggest French cities after Paris | Later |
| **V3** — 3.x | All of France, mainland and overseas | Later |
| Later | Other browsers, Europe, the world | Ideas |

Within a version, every push is a minor or patch release (1.1, 1.2…). A feature built during V1 that needs local data (noise, transport, shops…) works in Île-de-France, then reaches the cities with V2 and the rest of France with V3; features based on national data (sales, energy ratings, risks) work everywhere from the start.

How each feature will be built (approach, data source, dependencies, size, done when) is in the **How** notes of [FEATURE.md](FEATURE.md), where every feature is tagged V1, V2, V3 or Later; the product vision is in [PLAN.md](PLAN.md).

```mermaid
flowchart TB
  subgraph v1["V1 · Paris and Île-de-France"]
    direction LR
    done["<b>Done · v0.1 – 0.31</b><br/>Map settings · 3 portals<br/>Badges and score<br/>Travel times · Shops · Activities<br/>Noise · Vibe · Density<br/>Sales · Energy · Risks<br/>Privacy · Smoke test · Guide"]
    v10["<b>1.0 “Paris update”</b><br/>On addons.mozilla.org"]
    v1x["<b>1.x · Richer Paris</b><br/>Criteria on the new data<br/>Schools · Rent caps · Fiber<br/>Building · Air · PAP"]
    done --> v10 --> v1x
  end
  subgraph v2["V2 · Big cities"]
    direction LR
    packs["<b>2.0</b><br/>City data packs<br/>Lyon · Marseille · Toulouse<br/>Nice · Nantes · Montpellier<br/>Strasbourg · Bordeaux · Lille · Rennes"]
    v2x["<b>2.x</b><br/>Sunlight · Side panel<br/>Heatmap"]
    packs --> v2x
  end
  subgraph v3["V3 · All of France"]
    direction LR
    fr["<b>3.0</b><br/>Regional packs<br/>Mainland · Overseas"]
  end
  later["<b>Later</b><br/>Chrome · Safari · Sync<br/>Europe · World"]
  v1 --> v2 --> v3 --> later
  classDef done fill:#43d17a,stroke:#141414,stroke-width:2px,color:#141414
  classDef next fill:#ffd84d,stroke:#141414,stroke-width:3px,color:#141414
  classDef later fill:#fbf3e9,stroke:#141414,stroke-width:2px,color:#141414
  classDef group fill:none,stroke:#999,stroke-dasharray:4 3
  class done done
  class v10 next
  class v1x,packs,v2x,fr,later later
  class v1,v2,v3 group
```

🟩 done · 🟨 next · ⬜ later

## Coverage

```mermaid
flowchart LR
  idf["<b>V1 · Île-de-France</b><br/>now<br/>Transit estimate + PRIM<br/>Shops · Noise · Vibe"]
  cities["<b>V2 · Big cities</b><br/>10 metropolitan areas<br/>City data packs"]
  fr["<b>V3 · France</b><br/>Mainland + overseas<br/>Regional data packs"]
  world["<b>Later</b><br/>Europe · World"]
  idf --> cities --> fr --> world
  classDef now fill:#ffd84d,stroke:#141414,stroke-width:3px,color:#141414
  classDef later fill:#fbf3e9,stroke:#141414,stroke-width:2px,color:#141414
  class idf now
  class cities,fr,world later
```

## Done (v0.1 – v0.31)

- **Foundations**: settings on a map (places, areas, criteria), badges and score on SeLoger, Leboncoin and Bien'ici, walking / driving / public transport times, the website.
- **Everyday life** (DATA-18 – DATA-23, DATA-13, DATA-19): supermarkets by size and price, food shops, markets and their days, parks, health, sport and culture, neighborhood vibe, population density.
- **What the listings don't say** (CORE-03, DATA-02 – DATA-05, GEO-02, GEO-03): one cached API layer; price per m² against nearby sales, energy ratings of the building with the yearly bill, risks, road / rail / air noise day and night, address from the listing text or its energy rating.
- **Ready for the store**: data collection declaration and privacy page (CORE-15), weekly smoke test on the real portals (CORE-14), getting-started guide, AMO listing texts (`store/amo/`), area where all places are reachable, shorter result cards.

## V1 — Paris and Île-de-France

### 1.0 “Paris update” (released)
Goal: anyone can install it from addons.mozilla.org.
1. ~~AMO listing: texts, screenshots~~ (done, `store/amo/`); submitted, waiting for Mozilla's review.
2. Adapter test coverage of every saved portal page (CORE-08).
3. A stable CI: the public transport E2E test sometimes times out on Firefox latest.

Done when: 1.0 is installable from AMO and the CI warns when a portal changes its pages.

### 1.x — Richer Paris
In order of value for a Paris search; the order follows feedback.
1. **Criteria on the new data** (SCORE-08): at most X % above the nearby sales, no high risk, energy bill under a limit.
2. **Schools** (DATA-11): nearest school by level, catchment where published (Paris).
3. **Rent caps** (DATA-15): the Paris (and Plaine Commune, Est Ensemble) reference rents against the listing's rent.
4. **Fiber** (DATA-10), **building** year and height (DATA-08), **air quality** (DATA-12, Airparif).
5. **PAP** portal (SITE-03).
6. Settings: towns / districts as areas (MAP-05), several search profiles (MAP-09), hide red listings (SCORE-06), more map layers (MAP-07), i18n of the map and numbers (I18N-05, I18N-06).

Done when: a Paris listing answers the questions people check by hand (price, school, rent cap, internet) without leaving the portal.

## V2 — Big cities

### 2.0 — Ten cities
Goal: a listing in Lyon, Marseille, Toulouse, Nice, Nantes, Montpellier, Strasbourg, Bordeaux, Lille or Rennes gets the same badge as a Paris one (COVER-09).
1. **Open the cities** in the city choice (COVER-10, done in 1.2): set them available in `src/lib/cities.ts` as their data arrives.
2. **City data packs** (COVER-04): built in CI from each city's open data, downloaded only for the cities of the user's places and areas, so the extension does not grow.
3. Per city: public transport estimate (urban GTFS), shops and activities (OSM), noise (agglomeration noise maps), vibe and density, transit stop search (MAP-11).
4. **Coverage notice** (COVER-05): the badge says when a criterion has no data where the listing is.

Done when: every V1 criterion works in the ten cities.

### 2.x
Sunlight and overlooking (DATA-06, DATA-07), condominium (DATA-09), listing side panel (SCORE-05), compatibility heatmap (MAP-08), details read from the listing text (SITE-06).

## V3 — All of France

### 3.0
Goal: every criterion everywhere in France (COVER-02, COVER-03).
1. Regional data packs (13 mainland regions, 5 overseas), replacing the city packs.
2. Public transport from each regional GTFS (TER, intercity and urban networks).
3. Shops, activities, noise, vibe and density everywhere; overseas where the data exists.

Done when: a listing anywhere in France gets a full badge, or says which data is missing there.

## Later

Chrome then Safari (CORE-06, CORE-07, CORE-11, CORE-12), settings sync (MAP-13), more portals (SITE-05), duplicates and price history (SITE-07, SITE-08), Europe (COVER-06, COVER-07), the world (COVER-08), shared backend if needed (CORE-05), other ideas (DATA-14, DATA-16, DATA-17, LATER-*).

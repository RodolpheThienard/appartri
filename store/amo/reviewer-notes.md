# Notes for Mozilla reviewers

Paste in “Notes to Reviewer” when uploading a version, together with the sources archive
(`.output/appartri-<version>-sources.zip`, from `npm run zip`).

```
Appartri scores apartment listings on seloger.com, leboncoin.fr and bienici.com. Source: https://github.com/RodolpheThienard/appartri (the sources archive attached is the same tree at this version's tag).

BUILD (the package is bundled and minified by Vite through WXT; nothing is obfuscated)
- Linux or macOS, Node.js 22 (22.12 or later), npm 10
- npm ci
- npm run build
- Output: .output/firefox-mv3/ — the same files as the uploaded package (checked with diff -r).
The maps and data in src/public/ (noise, density, neighborhood vibe, shops, rail network) are prebuilt from open data; the scripts that build them are in scripts/ with their sources listed in README.md and NOTICE.md. They are not rebuilt by npm run build.

TESTING
1. After install, the settings page asks for a city: pick "Paris · Île-de-France" (its data, ~1.8 MB, downloads from appartri.unimplemented.fr). Then it opens on a "Getting started" guide. Click "Allow access" in it (host permissions for the three sites, optional in MV3).
2. Add a place: type an address in Paris (e.g. "10 rue de Rivoli, Paris") in the address search of the map and add it to "My places", or use "Pick on the map"; keep the default maximum distance.
3. Open https://www.leboncoin.fr/recherche?category=9&locations=Paris (or seloger.com / bienici.com search results for Paris): every listing gets a colored dot and a score; hover it for the breakdown. Open a listing for the detail lines (risks, sales nearby, energy ratings).
No account or key is needed. The optional PRIM key (public transport times) is a free key from prim.iledefrance-mobilites.fr; without it, times are estimated offline.

DATA (declared in data_collection_permissions: locationInfo, websiteContent, searchTerms)
No Appartri server, no analytics. Requests go only to public data services: IGN Géoplateforme (data.geopf.fr: geocoding, isochrones, map tiles), IGN API Carto (apicarto.ign.fr: cadastre), ADEME (data.ademe.fr: energy ratings), Etalab DVF (app.dvf.etalab.gouv.fr: sales records), Géorisques (georisques.gouv.fr: risks), Île-de-France Mobilités (data.iledefrance-mobilites.fr, and prim.iledefrance-mobilites.fr only with a user key). City data packs (JSON and grayscale PNG maps, data only, no code: shops, stations, noise, density) are downloaded from the project's website, appartri.unimplemented.fr/data/v1/ (GitHub Pages, sources in website/data/ of the repository, built by scripts/build-*.mjs), checked against the SHA-256 of its manifest and kept with the Cache API. Details: https://appartri.unimplemented.fr/privacy/

KNOWN LINT WARNINGS
Two UNSAFE_VAR_ASSIGNMENT in the MapLibre GL worker (third-party library, maplibre-gl from npm, used by the settings map).
```

# Notices

Required Notice: Copyright 2026 Rodolphe Thienard (https://github.com/RodolpheThienard/appartri)

Appartri's own code, documentation and website are licensed under the
[PolyForm Noncommercial License 1.0.0](LICENSE.md): free to use, change and share for any
noncommercial purpose, as long as the notice above and the license (or its URL) come with every
copy. Commercial use needs a separate agreement with the author.

## Third-party data and assets

These files are not covered by that license; they keep their own terms, which apply to anyone who
reuses them:

| Files | Source | License |
| --- | --- | --- |
| `website/data/v1/*/shops.json`, `vibe*` | © OpenStreetMap contributors | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| `website/data/v1/idf/shops.json` (days and hours of Paris markets) | Ville de Paris, [Marchés découverts](https://opendata.paris.fr/explore/dataset/marches-decouverts/) | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| `website/data/v1/idf/transit.json`, `stations.json` | © Île-de-France Mobilités (IDFM GTFS; stations and their lines: “arrêts et lignes associées”) | [Licence Mobilités](https://transport.data.gouv.fr/datasets/reseau-urbain-et-interurbain-dile-de-france-mobilites) |
| `website/data/v1/bordeaux/transit.json`, `stations.json`, `stops.json` | TBM, Bordeaux Métropole ([GTFS “Réseau urbain et scolaire TBM”](https://transport.data.gouv.fr/datasets/offres-de-services-bus-tram-et-scolaire-au-format-gtfs-netex-gtfs-rt-siri-lite)); SNCF ([GTFS TER](https://transport.data.gouv.fr/datasets/horaires-sncf)) | TBM: [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/); SNCF: [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| `website/data/v1/*/density.*` | INSEE, Filosofi 2021, données carroyées 200 m | [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/) |
| `website/data/v1/idf/noise-*` | Strategic noise maps 2022: DRIEAT Île-de-France, Cerema, DDT de Seine-et-Marne and du Val-d'Oise; DGAC airport noise exposure plans (PEB); communes from geo.api.gouv.fr | [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/) |
| `website/data/v1/bordeaux/noise-*` | Bordeaux Métropole, [Cartes du bruit 2024](https://opendata.bordeaux-metropole.fr/explore/dataset/met_cartes_bruit/); communes from geo.api.gouv.fr | [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/) |
| `tests/fixtures/api/ademe-dpe-*.json` | ADEME, DPE Logements existants (depuis juillet 2021) | [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/) |
| `tests/fixtures/api/dvf-*.json`, `apicarto-*.json`, `georisques-*.json` | DGFiP DVF (via Etalab), IGN cadastre (API Carto), Géorisques | [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/) |
| `website/assets/fonts/` | Space Grotesk, © The Space Grotesk Project Authors | [SIL Open Font License 1.1](website/assets/fonts/OFL.txt) |

Map tiles and data fetched at run time (IGN Géoplateforme and API Carto, OpenStreetMap, ADEME energy ratings, DVF sales via Etalab, Géorisques, open data APIs) are
used under their providers' terms and are not part of this repository.

Software dependencies (`package.json`) keep their own licenses.

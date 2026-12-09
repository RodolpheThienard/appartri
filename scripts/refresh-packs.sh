#!/usr/bin/env bash
# Rebuilds the city data packs that change every month from their open sources, then the
# manifest: rail network and stations (GTFS), shops and vibe (OpenStreetMap extracts read with
# scripts/osm-extract.py, no Overpass server needed). Noise and density (yearly sources) are not
# rebuilt here. Run by .github/workflows/data-packs.yml on the 1st of each month; also by hand:
#
#   scripts/refresh-packs.sh [work dir]      # downloads ~1.1 GB, needs ~4 GB of disk
#
# Needs node (nvm use), python3 with pyosmium (pip install osmium; PYTHON=… to pick one), curl, unzip.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
WORK=${1:-$(mktemp -d)}
PYTHON=${PYTHON:-python3}
mkdir -p "$WORK"
cd "$ROOT"

fetch() { # url file: downloads once into the work dir
  [ -s "$WORK/$2" ] || curl -fsSL --retry 3 -A 'appartri-data-build' -o "$WORK/$2" "$1"
}
gtfs() { # url name: downloads and unzips a GTFS feed into its own dir
  fetch "$1" "$2.zip"
  rm -rf "${WORK:?}/$2" && mkdir -p "$WORK/$2" && unzip -q -o "$WORK/$2.zip" -d "$WORK/$2"
}
osm() { # pack geofabrik-region: shops and vibe of a pack from its OSM extract
  local pack=$1 region=$2 box
  fetch "https://download.geofabrik.de/europe/france/$region-latest.osm.pbf" "$region.osm.pbf"
  box=$(PACK=$pack node --input-type=module -e "import { REGION } from './scripts/lib/regions.mjs'; console.log(REGION.box.join(','))")
  "$PYTHON" -I scripts/osm-extract.py "$WORK/$region.osm.pbf" "$box" "$WORK/$pack-shops.json" "$WORK/$pack-vibe.csv"
  PACK=$pack node scripts/build-shops.mjs "$WORK/$pack-shops.json"
  PACK=$pack node scripts/build-vibe.mjs "$WORK/$pack-vibe.csv"
}

# Île-de-France: IDFM GTFS (Licence Mobilités) and stations dataset, OSM.
gtfs https://www.data.gouv.fr/api/1/datasets/r/413988ed-d340-467b-8be2-7b999fcd207a idfm
PACK=idf node scripts/build-transit-network.mjs "$WORK/idfm"
fetch 'https://data.iledefrance-mobilites.fr/api/explore/v2.1/catalog/datasets/arrets-lignes/exports/json?where=mode%20in%20(%22Metro%22%2C%22RapidTransit%22%2C%22Tramway%22)&select=shortname%2Cstop_name%2Cstop_lon%2Cstop_lat%2Cmode%2Cnom_commune' idf-stations.json
PACK=idf node scripts/build-stations.mjs "$WORK/idf-stations.json"
osm idf ile-de-france

# Bordeaux: TBM (Licence Ouverte) and SNCF TER (ODbL) GTFS, OSM.
gtfs https://www.data.gouv.fr/api/1/datasets/r/10b87ffe-e6bb-494d-93df-bb6019e223d9 tbm
gtfs https://www.data.gouv.fr/api/1/datasets/r/9ae758ec-cd7a-40cd-a890-bb3963224942 sncf
PACK=bordeaux node scripts/build-transit-network.mjs "$WORK/tbm,$WORK/sncf"
PACK=bordeaux node scripts/build-stations-gtfs.mjs "$WORK/tbm"
osm bordeaux aquitaine

node scripts/build-data-manifest.mjs
echo "Packs rebuilt (work files in $WORK)."

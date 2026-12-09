#!/usr/bin/env python3
"""
Reads an OpenStreetMap extract (.osm.pbf, e.g. Geofabrik's Île-de-France or Aquitaine) and writes
the inputs of the shops and vibe build scripts, in the shape the Overpass API gives them, so the
packs can be rebuilt without an Overpass server (in CI, every month):

  shops.json  what build-shops.mjs's query asks for: grocery stores, food shops, markets, parks,
              health, sport and culture places; nodes with lat/lon, ways and relations with
              their bounds (Overpass `out center bb`)
  vibe.csv    lat, lon, amenity, opening_hours of bars, cafés and restaurants (build-vibe.mjs)

Only places whose position (a way or relation: the middle of its bounds) is in the box are kept.

Usage (pyosmium 4, `pip install osmium`):
  python3 -I scripts/osm-extract.py <extract.osm.pbf> <south,west,north,east> <shops.json> <vibe.csv> [index]
  index: node location index (pyosmium), default flex_mem; for all of France on a 16 GB
  machine: sparse_file_array,/path/to/nodes.idx (a ~10 GB file).
Then: PACK=<pack> node scripts/build-shops.mjs shops.json and PACK=<pack> node scripts/build-vibe.mjs vibe.csv
"""
import json
import re
import sys

import osmium

SHOP_FOOD = re.compile(r'^(greengrocer|bakery|butcher|cheese|seafood|deli)$')
AMENITY_PLACES = re.compile(r'^(pharmacy|doctors|cinema|library|theatre)$')
SPORT = re.compile(r'^(sports_centre|fitness_centre)$')
PUBLIC = re.compile(r'^(yes|public)$')
VIBE = re.compile(r'^(bar|pub|nightclub|biergarten|restaurant|fast_food|cafe|food_court)$')


def is_shop_place(tags):
    """Same filters as the Overpass query of build-shops.mjs."""
    shop = tags.get('shop')
    amenity = tags.get('amenity')
    leisure = tags.get('leisure')
    return (
        shop == 'supermarket'
        or (shop == 'convenience' and 'brand' in tags)
        or (shop is not None and SHOP_FOOD.match(shop) is not None)
        or amenity == 'marketplace'
        or leisure == 'park'
        or (amenity is not None and AMENITY_PLACES.match(amenity) is not None)
        or (leisure is not None and SPORT.match(leisure) is not None)
        or (leisure == 'swimming_pool' and PUBLIC.match(tags.get('access', '')) is not None)
    )


def is_vibe_place(tags):
    amenity = tags.get('amenity')
    return amenity is not None and VIBE.match(amenity) is not None


def main():
    if len(sys.argv) < 5:
        sys.exit(__doc__)
    pbf, box, shops_out, vibe_out = sys.argv[1:5]
    index = sys.argv[5] if len(sys.argv) > 5 else 'flex_mem'
    south, west, north, east = (float(v) for v in box.split(','))
    inside = lambda lat, lon: south <= lat <= north and west <= lon <= east

    elements = []
    vibe = []

    def keep(kind, osm_id, tags, lat=None, lon=None, bounds=None):
        if bounds:
            lat = (bounds['minlat'] + bounds['maxlat']) / 2
            lon = (bounds['minlon'] + bounds['maxlon']) / 2
        if lat is None or not inside(lat, lon):
            return
        tag_dict = {t.k: t.v for t in tags}
        if is_shop_place(tag_dict):
            element = {'type': kind, 'id': osm_id, 'tags': tag_dict}
            if bounds:
                element['bounds'] = bounds
            else:
                element['lat'], element['lon'] = lat, lon
            elements.append(element)
        if is_vibe_place(tag_dict):
            hours = re.sub(r'[\t\r\n]+', ' ', tag_dict.get('opening_hours', ''))
            vibe.append(f"{lat:.7f}\t{lon:.7f}\t{tag_dict['amenity']}\t{hours}")

    def bounds_of(points):
        lats = [p[0] for p in points]
        lons = [p[1] for p in points]
        if not lats:
            return None
        return {'minlat': min(lats), 'minlon': min(lons), 'maxlat': max(lats), 'maxlon': max(lons)}

    wanted_keys = osmium.filter.KeyFilter('shop', 'amenity', 'leisure')
    processor = osmium.FileProcessor(pbf).with_locations(osmium.index.create_map(index)).with_areas().with_filter(wanted_keys)
    timestamp = osmium.io.Reader(pbf, osmium.osm.osm_entity_bits.NOTHING).header().get('osmosis_replication_timestamp') or ''
    for obj in processor:
        tags = obj.tags
        if not (is_shop_place(tags) or is_vibe_place(tags)):
            continue
        if obj.is_node():
            if obj.location.valid():
                keep('node', obj.id, tags, lat=obj.location.lat, lon=obj.location.lon)
        elif obj.is_way():
            points = [(n.lat, n.lon) for n in obj.nodes if n.location.valid()]
            b = bounds_of(points)
            if b:
                keep('way', obj.id, tags, bounds=b)
        elif obj.is_area() and not obj.from_way():
            # Multipolygon relations (large parks): bounds of their outer rings.
            points = [(n.lat, n.lon) for ring in obj.outer_rings() for n in ring if n.location.valid()]
            b = bounds_of(points)
            if b:
                keep('relation', obj.orig_id(), tags, bounds=b)

    with open(shops_out, 'w', encoding='utf-8') as f:
        json.dump({'version': 0.6, 'generator': 'appartri osm-extract.py', 'osm3s': {'timestamp_osm_base': timestamp}, 'elements': elements}, f, ensure_ascii=False)
    with open(vibe_out, 'w', encoding='utf-8') as f:
        f.write('\n'.join(vibe) + '\n')
    print(f'{pbf}: {len(elements)} shop places, {len(vibe)} vibe places (data of {timestamp or "unknown date"})', file=sys.stderr)


if __name__ == '__main__':
    main()

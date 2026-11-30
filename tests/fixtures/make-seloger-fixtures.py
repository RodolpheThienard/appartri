"""Generates small, anonymized SeLoger fixtures with the same structure as the real pages.

Real pages saved from the browser stay in tests/fixtures/seloger/raw/ (git-ignored).
Run: python3 tests/fixtures/make-seloger-fixtures.py
"""
import json
from pathlib import Path

OUT = Path(__file__).parent / "seloger"


def page(classified: dict, title: str) -> str:
    state = {"app_cldp": {"data": {"classified": classified, "error": None}}}
    literal = json.dumps(json.dumps(state, ensure_ascii=False), ensure_ascii=False)
    return f"""<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<title>{title}</title>
<link rel="canonical" href="https://www.seloger.com/annonce/location/ile-de-france/paris-75/paris-75000/{classified['id']}">
<script id="__UFRN_LIFECYCLE_SERVERREQUEST__">window["__UFRN_LIFECYCLE_SERVERREQUEST__"]=JSON.parse({literal});</script>
</head>
<body>
<main><h1>{title}</h1><p>Anonymized test fixture.</p></main>
</body>
</html>
"""


def classified(cid: str, *, published: bool, geometry: dict, city: str, zip_code: str, price: float, space: float, rooms: int) -> dict:
    return {
        "brand": "seloger",
        "id": cid,
        "sections": {
            "location": {
                "address": {"country": "FRA", "city": city, "zipCode": zip_code, "district": "Test"},
                "isAddressPublished": published,
                "geometry": geometry,
            }
        },
        "tracking": {"av_items": [{"id": cid, "price": price, "zip_code": zip_code}]},
        "legacyTracking": {"products": [{"price": price, "space": space, "nb_rooms": rooms,
                                         "product_geolocation": "localisation_street" if published else "localisation_city"}]},
    }


OUT.mkdir(exist_ok=True)
# Published address: a point near the Jardin des Plantes (Paris 5e).
(OUT / "detail-point.html").write_text(page(classified(
    "TESTPOINT0001", published=True,
    geometry={"type": "Point", "coordinates": [2.3514, 48.8402]},
    city="Paris 5ème arrondissement", zip_code="75005", price=1500, space=35, rooms=1,
), "Studio 35 m² Paris 5e"), encoding="utf-8")
# Hidden address: only an area around Dupleix (Paris 15e).
(OUT / "detail-area.html").write_text(page(classified(
    "TESTAREA0002", published=False,
    geometry={"type": "MultiPolygon", "coordinates": [[[[2.2934, 48.848], [2.2979, 48.8491], [2.2959, 48.847], [2.2934, 48.848]]]]},
    city="Paris 15ème arrondissement", zip_code="75015", price=3000, space=72.75, rooms=3,
), "T3 72 m² Paris 15e"), encoding="utf-8")
print("fixtures written to", OUT)

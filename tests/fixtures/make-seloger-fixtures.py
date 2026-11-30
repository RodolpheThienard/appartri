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


# ---- Search results page -------------------------------------------------------
# First results embedded in __UFRN_FETCHER__ (no coordinates, like the real site),
# plus one card that is only in the markup (as if loaded later by scrolling).
def serp_classified(cid, *, district, city, zip_code, price, surface, rooms, energy):
    return {
        "brand": "seloger", "id": cid, "status": "Published",
        "location": {"address": {"country": "France", "city": city, "zipCode": zip_code, "district": district},
                     "isAddressPublished": True},
        "tracking": {"id": cid, "price": price, "zip_code": zip_code, "energy_certificate": energy},
        "energyClass": energy,
        "url": f"https://www.seloger.com/annonce/location/ile-de-france/paris-75/paris-75000/{cid}",
        "rawData": {"distributionType": "RENT", "propertyType": "APARTMENT", "price": price,
                    "surface": {"main": surface, "plot": None}, "nbroom": rooms},
    }


def card(cid, *, district, city, zip_code, price, rooms):
    address = f"{district}, {city} ({zip_code})" if district else f"{city} ({zip_code})"
    return f"""<div data-testid="classified-card-mfe-{cid}" class="card">
  <a data-testid="card-mfe-covering-link-testid" href="https://www.seloger.com/annonce/location/ile-de-france/paris-75/paris-75000/{cid}?serp_view=list" title="Appartement à louer"></a>
  <div data-testid="cardmfe-container--test-id">
    <div data-testid="cardmfe-picture-box-test-id" class="picture"></div>
    <div data-testid="cardmfe-price-testid">{price} €</div>
    <div data-testid="cardmfe-keyfacts-testid">{rooms} pièces</div>
    <div data-testid="cardmfe-description-box-address">{address}</div>
  </div>
</div>"""


serp_listings = [
    # Same ID as detail-point.html: once that page is visited, its exact position is known.
    dict(cid="TESTPOINT0001", district="Jardin des Plantes", city="Paris 5ème arrondissement", zip_code="75005", price=1500, surface=35, rooms=1, energy="D"),
    dict(cid="TESTLIST0002", district="Gros Caillou", city="Paris 7ème arrondissement", zip_code="75007", price=2500, surface=43.1, rooms=2, energy="E"),
    dict(cid="TESTLIST0003", district="Belleville", city="Paris 20ème arrondissement", zip_code="75020", price=1200, surface=30, rooms=2, energy="F"),
]
markup_only = [
    dict(cid="TESTLIST0004", district="Mouton Duvernet", city="Paris 14ème arrondissement", zip_code="75014", price=1800, rooms=3),
    # District the E2E tests do not pre-locate: geocoding is unreachable there ("locating" badge).
    dict(cid="TESTLIST0005", district="Batignolles", city="Paris 17ème arrondissement", zip_code="75017", price=1400, rooms=2),
]

serp = {"data": {"classified-serp-data": {
    "classifieds": [l["cid"] for l in serp_listings],
    "classifiedsData": {l["cid"]: serp_classified(**l) for l in serp_listings},
}}, "errors": {}}
serp_literal = json.dumps(json.dumps(serp, ensure_ascii=False), ensure_ascii=False)
cards = "\n".join(card(**{k: v for k, v in l.items() if k in ("cid", "district", "city", "zip_code", "price", "rooms")})
                   for l in [*serp_listings, *markup_only])
(OUT / "list-search.html").write_text(f"""<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<title>Maisons et appartements à louer – Paris</title>
<style>.card {{ border: 1px solid #ccc; margin: 12px; padding: 12px; width: 420px; }} .picture {{ height: 120px; background: #eee; }}</style>
<script id="__UFRN_FETCHER__">window["__UFRN_FETCHER__"]=JSON.parse({serp_literal});</script>
</head>
<body>
<main>
<h1>Anonymized search results fixture</h1>
{cards}
</main>
</body>
</html>
""", encoding="utf-8")
print("fixtures written to", OUT)

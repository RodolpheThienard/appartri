"""Generates small, anonymized Leboncoin fixtures with the same markup as the real pages.

Real pages saved from the browser stay in tests/fixtures/leboncoin/raw/ (git-ignored).
Leboncoin pages carry no coordinates: town, postcode and district only.
Run: python3 tests/fixtures/make-leboncoin-fixtures.py
"""
from pathlib import Path

OUT = Path(__file__).parent / "leboncoin"


def card(ad_id, *, category, title, price, location):
    return f"""<article data-qa-id="aditem_container" class="card">
  <h3></h3>
  <a aria-label="Voir l’annonce" href="https://www.leboncoin.fr/ad/{category}/{ad_id}"><span aria-hidden="true" title="Voir l’annonce: {title}"></span></a>
  <div class="picture"></div>
  <div><div aria-hidden="true"><span>{price} €</span></div><p class="sr-only">Prix: {price} €.</p></div>
  <div><p aria-hidden="true">{location}</p><p class="sr-only">Située à {location}.</p></div>
</article>"""


CARDS = [
    # Districts the E2E tests pre-locate.
    dict(ad_id="1000000001", category="locations", title="Appartement · 2 pièces · 42m²", price="1 500", location="Paris 75005 Jardin des Plantes"),
    dict(ad_id="1000000002", category="locations", title="Appartement, 3 pièces, 87 mètres carrés.", price="1 250", location="Versailles 78000 Notre Dame"),
    dict(ad_id="1000000003", category="ventes_immobilieres", title="Maison · 5 pièces · 120m²", price="650 000", location="Vincennes 94300"),
    # Not real estate: no badge.
    dict(ad_id="1000000004", category="voitures", title="Voiture citadine", price="9 000", location="Paris 75011 Bastille"),
]

OUT.mkdir(exist_ok=True)
(OUT / "list-search.html").write_text(f"""<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<title>Locations Appartement – anonymized fixture</title>
<link rel="canonical" href="https://www.leboncoin.fr/c/locations/real_estate_type:2">
<style>.card {{ position: relative; display: block; border: 1px solid #ccc; margin: 12px; padding: 12px; width: 420px; }} .picture {{ height: 100px; background: #eee; }} .sr-only {{ position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }}</style>
</head>
<body>
<main>
<h1>Anonymized Leboncoin search results</h1>
{chr(10).join(card(**c) for c in CARDS)}
</main>
</body>
</html>
""", encoding="utf-8")

(OUT / "detail-district.html").write_text("""<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<title>Appartement 2 pièces 42 m² - Locations</title>
<link rel="canonical" href="https://www.leboncoin.fr/ad/locations/1000000001">
</head>
<body>
<main>
<div data-qa-id="adview_title"><h1>Appartement 2 pièces 42 m²</h1></div>
<div data-qa-id="adview_price"><p>1 500 €</p></div>
<section>
  <div><p>Paris 75005 · Quartier Jardin des Plantes · <a href="#map">Voir le plan</a></p></div>
</section>
<div data-qa-id="criteria_container">
  <div data-qa-id="criteria_item_square"><p>Surface habitable</p><p>42 m²</p></div>
  <div data-qa-id="criteria_item_rooms"><p>Nombre de pièces</p><p>2</p></div>
  <div data-qa-id="criteria_item_energy_rate"><div><p>Classe énergie</p></div><div title="Classe énergie"><div class="text-small flex">
    <div class="h-sz-16 px-sm">A</div><div class="h-sz-16 px-sm">B</div><div class="h-sz-16 px-sm h-sz-24 border-md">C</div><div class="h-sz-16 px-sm">D</div><div class="h-sz-16 px-sm">E</div><div class="h-sz-16 px-sm">F</div><div class="h-sz-16 px-sm">G</div>
  </div></div></div>
</div>
<div id="map"><div class="LazyLoad"></div></div>
<p>Anonymized test fixture.</p>
</main>
</body>
</html>
""", encoding="utf-8")
print("fixtures written to", OUT)

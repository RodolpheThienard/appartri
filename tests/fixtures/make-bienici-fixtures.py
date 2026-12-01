"""Generates small, anonymized Bien'ici fixtures with the same markup as the real pages.

Real pages saved from the browser stay in tests/fixtures/bienici/raw/ (git-ignored).
Bien'ici pages carry no coordinates: "Postcode Town (District)" only.
Run: python3 tests/fixtures/make-bienici-fixtures.py
"""
from pathlib import Path

OUT = Path(__file__).parent / "bienici"


def card(ad_id, *, title, address, price):
    return f"""<div data-realestateadid="{ad_id}" class="adOverview kimono-overlay-parent ad-overview-gallery__ad-overview">
  <a href="https://www.bienici.com/annonce/location/paris/appartement/{ad_id}?q=%2Frecherche%2Flocation%2Fparis-75000" class="detailedSheetLink">
    <div class="photo ad-overview-photo"></div>
    <div class="ad-overview-details ad-overview-details--small">
      <h3 class="old-design real-estate-main-info ad-overview-details__title"><span class="old-design real-estate-main-info__title">{title}</span> <span class="old-design real-estate-main-info__address">{address}</span></h3>
      <div class="ad-price"><div class="ad-price__price"><span class="ad-price__the-price">{price}&nbsp;€</span><span class="ad-price__per-month">par mois charges comprises</span></div></div>
    </div>
  </a>
</div>"""


CARDS = [
    # Districts the E2E tests pre-locate.
    dict(ad_id="test-agency-0001", title="Appartement 2&nbsp;pièces 38&nbsp;m²", address="75005&nbsp;Paris 5e (Jardin des Plantes)", price="1&nbsp;500"),
    dict(ad_id="test-agency-0002", title="Appartement meublé 3&nbsp;pièces 87&nbsp;m²", address="78000&nbsp;Versailles (Notre-Dame)", price="1&nbsp;250"),
    dict(ad_id="test-agency-0003", title="Maison 5&nbsp;pièces 120&nbsp;m²", address="94300&nbsp;Vincennes", price="2&nbsp;900"),
]

HEAD = """<meta charset="utf-8">
<style>.adOverview {{ position: relative; display: block; border: 1px solid #ccc; margin: 12px; padding: 12px; width: 420px; }} .photo {{ height: 100px; background: #eee; }}</style>"""

OUT.mkdir(exist_ok=True)
(OUT / "list-search.html").write_text(f"""<!DOCTYPE html>
<html lang="fr">
<head>
{HEAD.format()}
<title>Location immobilière Paris (75) – anonymized fixture</title>
<link rel="canonical" href="https://www.bienici.com/recherche/location/paris-75000">
</head>
<body>
<div id="app" data-v-app="">
<h1>Anonymized Bien'ici search results</h1>
<div class="resultsListContainer">
{chr(10).join(card(**c) for c in CARDS)}
</div>
</div>
</body>
</html>
""", encoding="utf-8")

# The listing page opens over the results, which stay in the page (single-page app).
(OUT / "detail-district.html").write_text(f"""<!DOCTYPE html>
<html lang="fr">
<head>
{HEAD.format()}
<title>Location appartement 2 pièces 38 m², Paris 5e - 1 500 €</title>
<link rel="canonical" href="https://www.bienici.com/annonce/location/paris-5e/appartement/2pieces/test-agency-0001">
</head>
<body>
<div id="app" data-v-app="">
<div class="resultsListContainer">
{card(**CARDS[0])}
</div>
<div tabindex="-1" class="detailedSheetContainer">
  <div class="slideshow"><div data-type="photos" data-realestateadid="test-agency-0001" class="slide"></div></div>
  <div class="detailedSheetOtherInfo"><div class="detailedSheetFirstBlock"><div class="titleInside">
    <h1>Location appartement 2&nbsp;pièces 38&nbsp;m²<span class="fullAddress">75005&nbsp;Paris 5e (Jardin des Plantes)</span></h1>
    <div class="titleInsideTable"><div class="detailedSheetPrice"><div class="vue-ad-price ad-price"><div class="ad-price__price ad-price__price--big"><span class="ad-price__the-price">1&nbsp;500&nbsp;€</span><span class="ad-price__per-month">par mois charges comprises</span></div></div></div></div>
  </div></div></div>
  <section class="detailsSection"><div class="allDetails">
    <div class="labelInfo"><span class="hugeText">Loyer : 1&nbsp;500&nbsp;€ par mois charges comprises</span></div>
    <div class="labelInfo"><span>37,60&nbsp;m²</span></div>
    <div class="labelInfo"><span>2&nbsp;pièces</span></div>
    <div class="labelInfo"><span>1&nbsp;chambre</span></div>
  </div></section>
  <section class="energySection"><div class="dpe"><p class="dpe__title">Performance énergétique</p><div class="dpe__container">
    <div class="dpe-line active"><div class="dpe-line__detail"><div class="dpe-data"><div class="value"><span>172</span></div></div></div><div class="dpe-line__classification"><span><div>D</div></span></div></div>
  </div></div></section>
  <p>Anonymized test fixture.</p>
</div>
</div>
</body>
</html>
""", encoding="utf-8")
print("fixtures written to", OUT)

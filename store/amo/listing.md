# addons.mozilla.org listing

What to paste in the developer hub (https://addons.mozilla.org/developers/) for Appartri. English is
the default locale; the French texts go in the listing's “fr” translation. Keep this file in step
with the extension (features, data services) when a release changes them.

## Basics

| Field | Value |
|---|---|
| Name | Appartri |
| Add-on URL | `appartri` (addons.mozilla.org/firefox/addon/appartri/) |
| Categories (Firefox) | Shopping; Other |
| Tags | real estate, apartment, housing, Paris, map, noise, commute |
| Homepage | https://appartri.unimplemented.fr/ |
| Support site | https://appartri.unimplemented.fr/feedback/ |
| Support email | (leave empty: feedback goes through the website and GitHub issues) |
| License | Custom license → paste [LICENSE.md](../../LICENSE.md) (PolyForm Noncommercial 1.0.0) |
| Privacy policy | Paste the text of [privacy.md](privacy.md) |
| Requires payment / non-free service | No (PRIM key is optional and free) |
| Experimental | No |
| Icon | Taken from the package (`icon.svg`); if asked, [icon-128.png](icon-128.png) |
| Screenshots | [screenshots/](screenshots/) (1280×800) |

## Summary (max 250 characters)

**en**
> Scores apartment listings on SeLoger, Leboncoin and Bien'ici against your own criteria: travel time to your places, noise, energy rating, shops, nearby sale prices, risks. Paris and Île-de-France. No account, settings stay in your browser.

**fr**
> Note les annonces de SeLoger, Leboncoin et Bien'ici selon vos critères : temps de trajet vers vos lieux, bruit, DPE, commerces, prix des ventes voisines, risques. Paris et Île-de-France. Sans compte, réglages gardés dans votre navigateur.

## Description

**en**

```
Looking for a flat in Paris or Île-de-France? Appartri adds a score to every listing on SeLoger, Leboncoin and Bien'ici, computed from what matters to you and what the portals do not show.

<b>Your criteria, on a map</b>
• Your places (work, school, family) with a maximum time on foot, by car or by public transport, drawn as reachable areas
• Areas you like: around an address or a metro stop, or drawn by hand
• The listing itself: budget, price per m², surface, rooms, energy class
• Around it: grocery stores by size and price range, bakeries, markets, parks, pharmacies, doctors, sports, cinemas, libraries…
• Road, rail and air noise, day and night
Each one a deal-breaker or weighted by importance.

<b>On every listing</b>
• A colored dot and a score out of 100: green matches, yellow partly or uncertain, red misses a deal-breaker
• Hover for the breakdown: what raises or lowers the score
• On the listing page: risks known at the address (Géorisques), price per m² against flats actually sold nearby (DVF), energy ratings recorded in the building (ADEME)
• When the portal hides the address: placed at the building of its energy rating, or at the street or station its text names, and you can place it yourself

<b>Private by design</b>
No account, no tracking, no Appartri server. Settings stay in your browser and can be exported to a file. Only public data services are asked (IGN, ADEME, DVF, Géorisques, Île-de-France Mobilités), each with what its answer needs: see the privacy policy.

English and French. Open source (noncommercial license): https://github.com/RodolpheThienard/appartri
```

**fr**

```
Vous cherchez un appartement à Paris ou en Île-de-France ? Appartri ajoute une note à chaque annonce de SeLoger, Leboncoin et Bien'ici, calculée selon ce qui compte pour vous et ce que les portails ne montrent pas.

<b>Vos critères, sur une carte</b>
• Vos lieux (travail, école, famille) avec un temps maximum à pied, à vélo, en voiture ou en transports, dessiné en zone accessible
• Les secteurs qui vous plaisent : autour d'une adresse ou d'une station, ou dessinés à la main
• L'annonce elle-même : budget, prix au m², surface, pièces, classe énergie
• Autour : supermarchés par taille et gamme de prix, boulangeries, marchés, parcs, pharmacies, médecins, sport, cinémas, bibliothèques…
• Bruit routier, ferroviaire et aérien, le jour et la nuit
Chacun éliminatoire ou pondéré selon son importance.

<b>Sur chaque annonce</b>
• Une pastille de couleur et une note sur 100 : vert correspond, jaune en partie ou incertain, rouge manque un critère éliminatoire
• Au survol, le détail : ce qui fait monter ou baisser la note
• Sur la page de l'annonce : risques connus à l'adresse (Géorisques), prix au m² face aux ventes réelles voisines (DVF), DPE enregistrés dans l'immeuble (ADEME)
• Quand le portail cache l'adresse : placée à l'immeuble de son DPE, ou à la rue ou la station citée dans son texte, et vous pouvez la placer vous-même

<b>Confidentiel par conception</b>
Sans compte, sans pistage, sans serveur Appartri. Les réglages restent dans votre navigateur et s'exportent dans un fichier. Seuls des services publics de données sont interrogés (IGN, ADEME, DVF, Géorisques, Île-de-France Mobilités), chacun avec ce dont sa réponse a besoin : voir la politique de confidentialité.

En anglais et en français. Code ouvert (licence non commerciale) : https://github.com/RodolpheThienard/appartri
```

## Screenshots (1280×800, in this order)

Taken with the built extension on portal pages saved for the tests (listing photos and agency logos blurred); a fictional profile (two places, criteria, the area where both are reachable).

| File | Caption (en) | Caption (fr) |
|---|---|---|
| `screenshots/1-settings-map.png` | Your places, their travel times and the area where all of them are reachable, on a map | Vos lieux, leurs temps de trajet et la zone où tous sont accessibles, sur une carte |
| `screenshots/2-seloger-results.png` | A score on every SeLoger result; hover for the most important lines | Une note sur chaque résultat SeLoger ; au survol, les lignes les plus importantes |
| `screenshots/3-bienici-results.png` | Same on Bien’ici (and Leboncoin): green, yellow or red at a glance | Pareil sur Bien’ici (et Leboncoin) : vert, jaune ou rouge d’un coup d’œil |
| `screenshots/4-listing-details.png` | On a listing: travel times, shops, noise, vibe, energy ratings and bill, sales nearby | Sur une annonce : trajets, commerces, bruit, ambiance, DPE et facture, ventes voisines |
| `screenshots/5-noise-map.png` | Road, rail and air noise of Île-de-France, day and night | Le bruit routier, ferroviaire et aérien en Île-de-France, de jour et de nuit |

## Release notes (this version)

Paste the version's section of [CHANGELOG.md](../../CHANGELOG.md), shortened.

## Submitting (first listed version)

1. On https://addons.mozilla.org/developers/ (signed in with the project's Mozilla account): accept the developer agreement if asked, then **Tools → Manage API Keys** and generate a key (JWT issuer) and a secret.
2. In a terminal at the repository root, with the current release built (`npm run release` builds `.output/`):

   ```bash
   read -rs WEB_EXT_API_KEY && read -rs WEB_EXT_API_SECRET && export WEB_EXT_API_KEY WEB_EXT_API_SECRET
   npx web-ext sign --channel=listed --source-dir .output/firefox-mv3 --amo-metadata store/amo/metadata.json --upload-source-code .output/appartri-$(node -p "require('./package.json').version")-sources.zip --approval-timeout 0
   ```

   [metadata.json](metadata.json) holds the slug, category, summary and description (en, fr), homepage, support page, license, notes to reviewers and release notes; rebuild it from this file and reviewer-notes.md when they change.
3. In the developer hub, on the new add-on: upload the screenshots with their captions (table above), paste the privacy policy ([privacy.md](privacy.md)), check the listing, and wait for the review.

The keys stay in that terminal: never in a file of the repository.


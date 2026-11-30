# Apapartri

![version](https://img.shields.io/badge/version-0.1.0-blue)

Extension navigateur pour trouver un appartement selon des critères **que les portails immobiliers n'affichent pas** : bruit, ensoleillement, vrais temps de trajet, DPE réel, prix des ventes voisines, écoles, commerces, ambiance du quartier…

## Principe

1. **Paramétrage sur une carte** : vous placez vos lieux importants (travail, école…), dessinez les zones qui vous intéressent et choisissez vos critères, éliminatoires ou pondérés.
2. **Notation des annonces** : sur SeLoger, Leboncoin, PAP, Bien'ici…, chaque annonce reçoit une pastille et un score sur 100.
   - 🟢 correspond à vos attentes
   - 🟡 correspond en partie, ou données incertaines
   - 🔴 au moins un critère éliminatoire non respecté
3. **Détail explicable** au survol : quels critères font monter ou baisser le score.

Les données viennent principalement de sources publiques (BAN, ADEME, DVF, Géorisques, IGN, INSEE, OpenStreetMap…) et les réglages restent stockés localement dans le navigateur.

## État du projet

🚧 **Squelette** — l'extension s'installe sur Firefox et affiche la carte de réglages ; aucune annonce n'est encore notée.

## Développement

Prérequis : Node.js 22+ (voir [`.nvmrc`](.nvmrc), `nvm use`), Firefox 140+.

```bash
npm install
npm run dev          # lance Firefox avec l'extension, rechargement à chaud
```

| Commande | Rôle |
|---|---|
| `npm run build` | Build Firefox dans `.output/firefox-mv3` |
| `npm run zip` | Archive installable `.output/apapartri-<version>-firefox.zip` |
| `npm run compile` | Vérification TypeScript |
| `npm test` | Tests unitaires (Vitest) |
| `npm run lint:ext` | Linter Mozilla `web-ext lint` (après `build`) |
| `npm run test:e2e` | Tests E2E dans Firefox headless (`HEADLESS=0` pour voir le navigateur, `FIREFOX_BIN=…` pour choisir le binaire) |

Installer à la main dans Firefox : `about:debugging#/runtime/this-firefox` → « Charger un module complémentaire temporaire » → choisir `.output/firefox-mv3/manifest.json`.

Arborescence :

```
src/entrypoints/   background + page de réglages (options/)
src/lib/           logique métier (profil, stockage, style de carte)
tests/unit/        tests Vitest
tests/e2e/         tests Selenium par navigateur
```

| Document | Contenu |
|---|---|
| [PLAN.md](PLAN.md) | Vision produit, architecture de l'extension, sources de données, phases |
| [FEATURE.md](FEATURE.md) | Liste des features avec leur état (`todo`, `doing`, `done`, `to update`) |
| [CHANGELOG.md](CHANGELOG.md) | Historique des versions |

## Versionnage

Le projet suit [SemVer](https://semver.org/lang/fr/) (`MAJEUR.MINEUR.CORRECTIF`). Version actuelle : **0.1.0** (fichier [`VERSION`](VERSION)).

Pour publier une version :
1. Mettre à jour `VERSION` **et** `version` dans `package.json` (le `manifest.json` en est généré ; un test unitaire vérifie l'alignement)
2. Déplacer les entrées `[Unreleased]` du [CHANGELOG](CHANGELOG.md) sous la nouvelle version
3. Commiter, puis créer le tag : `git tag vX.Y.Z && git push --tags`

Tant que le projet est en `0.x`, l'API et le format des réglages peuvent changer sans préavis.

## Stack envisagée

- Extension WebExtensions Manifest V3, build multi-navigateurs avec WXT
  - **Firefox** : dès le MVP
  - **Chrome** / Chromium : V2
  - **Safari** : V2, si possible (nécessite macOS + Xcode)
- Tests automatisés sur tous les navigateurs supportés : Vitest (unitaires), Selenium/geckodriver (Firefox), Playwright (Chrome), safaridriver (Safari), en CI GitHub Actions
- Carte : MapLibre GL + fond Plan IGN (Géoplateforme, sans clé)
- Données : API open data françaises, OpenStreetMap

## Licence

À définir.

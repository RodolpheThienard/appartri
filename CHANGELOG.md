# Changelog

Toutes les évolutions notables du projet sont consignées ici.

Format inspiré de [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/), versionnage [SemVer](https://semver.org/lang/fr/).

## [Unreleased]

## [0.1.0] - 2026-11-30

Premier squelette fonctionnel de l'extension Firefox.

### Ajouté
- Squelette de l'extension WXT en Manifest V3, build Firefox (CORE-01, CORE-04)
- Page de réglages plein écran avec carte MapLibre sur fond Plan IGN, vue mémorisée (MAP-01)
- Stockage local du profil avec validation des données (CORE-02, cache des enrichissements à venir)
- Ouverture automatique des réglages à l'installation
- Tests unitaires Vitest : profil, stockage, cohérence `VERSION` / `package.json` / CHANGELOG (CORE-08, à compléter avec scoring et parsing)
- Tests E2E Firefox avec Selenium/geckodriver, sur Firefox ESR et la dernière version stable (CORE-10)
- CI GitHub Actions : typecheck, tests unitaires, build, `web-ext lint`, E2E Firefox (CORE-13)

## [0.0.2] - 2026-11-30

État de conception final avant le squelette de l'extension.

### Modifié
- Cible navigateurs : Firefox au MVP ; Chrome et Safari (si possible) en V2 ; build multi-navigateurs avec WXT
- Stratégie de tests automatisés (unitaires + E2E) pour chaque navigateur, en CI

## [0.0.1] - 2026-11-30

### Ajouté
- Plan produit de l'extension navigateur (`PLAN.md`)
- Suivi des features avec états (`FEATURE.md`), dont ambiance du quartier, activités, commerces catégorisés (supermarchés, marchés) et écoles par niveau
- `README.md`, fichier `VERSION` et ce changelog

[Unreleased]: https://github.com/RodolpheThienard/apapartri/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/RodolpheThienard/apapartri/compare/v0.0.2...v0.1.0
[0.0.2]: https://github.com/RodolpheThienard/apapartri/compare/v0.0.1...v0.0.2
[0.0.1]: https://github.com/RodolpheThienard/apapartri/releases/tag/v0.0.1

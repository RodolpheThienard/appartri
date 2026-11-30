# Features

Suivi des features de l'extension. Voir [PLAN.md](PLAN.md) pour le contexte.

**États** : `todo` · `doing` · `done` · `to update`

| État | Signification |
|---|---|
| `todo` | Pas commencé |
| `doing` | En cours |
| `done` | Terminé |
| `to update` | Fait mais à revoir (bug, changement de besoin, site qui a changé…) |

Phase : **MVP**, **V1**, **V2**.

---

## 0. Socle de l'extension

| ID | Feature | Phase | État |
|---|---|---|---|
| CORE-01 | Squelette extension Manifest V3 multi-navigateurs avec WXT (arrière-plan, content scripts, page d'options) | MVP | done |
| CORE-02 | Stockage local du profil et du cache (`browser.storage` / IndexedDB) | MVP | doing |
| CORE-03 | Couche d'accès aux API avec cache et gestion des quotas | MVP | todo |
| CORE-04 | Build et support **Firefox** | MVP | done |
| CORE-05 | Backend de cache partagé / calculs lourds | V2 | todo |
| CORE-06 | Build et support **Chrome** / Chromium (Edge, Brave…) | V2 | todo |
| CORE-07 | Build et support **Safari** (macOS / iOS, app conteneur Xcode) — si possible | V2 | todo |
| CORE-08 | Tests unitaires (Vitest) : scoring, parsing, géocodage | MVP | doing |
| CORE-10 | Tests E2E **Firefox** (`web-ext lint` + Selenium/geckodriver) | MVP | done |
| CORE-11 | Tests E2E **Chrome** (Playwright + Chromium) | V2 | todo |
| CORE-12 | Tests E2E **Safari** (`safaridriver` sur runner macOS) — si possible | V2 | todo |
| CORE-13 | CI GitHub Actions : unitaires + E2E sur tous les navigateurs supportés à chaque push (Firefox au MVP, Chrome/Safari ajoutés en V2) | MVP | done |
| CORE-14 | Fixtures HTML des portails + test de fumée périodique sur les vrais sites | MVP | todo |
| CORE-09 | Écran d'accueil : demande des permissions d'hôte (obligatoire sur Firefox MV3) | MVP | todo |

## 1. Paramétrage par la carte

| ID | Feature | Phase | État |
|---|---|---|---|
| MAP-01 | Page d'options plein écran avec carte (MapLibre + tuiles OSM/IGN) | MVP | done |
| MAP-02 | Placer « mes lieux » (travail, crèche…) avec mode de transport et temps max | MVP | todo |
| MAP-03 | Affichage des isochrones autour de mes lieux | MVP | todo |
| MAP-04 | Dessiner des zones « je veux » / « je ne veux pas » | MVP | todo |
| MAP-05 | Sélection de quartiers / communes / arrondissements | V1 | todo |
| MAP-06 | Liste des critères : éliminatoire ou pondéré (curseur d'importance) | MVP | todo |
| MAP-07 | Couches de données activables (bruit, risques, prix DVF, air, fibre, écoles, espaces verts) | V1 | todo |
| MAP-08 | Heatmap de compatibilité (score théorique par zone) | V1 | todo |
| MAP-09 | Profils de recherche multiples + import/export JSON | V1 | todo |

## 2. Notation sur les portails

| ID | Feature | Phase | État |
|---|---|---|---|
| SCORE-01 | Moteur de scoring (critères éliminatoires + pondérés, score /100) | MVP | todo |
| SCORE-02 | Badge rouge / jaune / vert + score sur chaque annonce des listes | MVP | todo |
| SCORE-03 | Détail explicable du score au survol | MVP | todo |
| SCORE-04 | Seuils rouge/jaune/vert réglables | MVP | todo |
| SCORE-05 | Panneau latéral complet sur la fiche annonce (mini-carte, données, points à vérifier) | V1 | todo |
| SCORE-06 | Option masquer / griser les annonces rouges | V1 | todo |
| SCORE-07 | Jaune « incertain » quand la donnée manque ou l'adresse est approximative | MVP | todo |

## 3. Adaptateurs portails

| ID | Feature | Phase | État |
|---|---|---|---|
| SITE-01 | SeLoger (liste + fiche) | MVP | todo |
| SITE-02 | Leboncoin (liste + fiche) | MVP | todo |
| SITE-03 | PAP | V1 | todo |
| SITE-04 | Bien'ici | V1 | todo |
| SITE-05 | Logic-Immo, Jinka, autres | V2 | todo |
| SITE-06 | Extraction LLM du texte de l'annonce (étage, orientation, ascenseur, balcon…) | V1 | todo |
| SITE-07 | Détection des doublons multi-portails | V2 | todo |
| SITE-08 | Historique de prix d'une annonce | V2 | todo |

## 4. Géolocalisation des annonces

| ID | Feature | Phase | État |
|---|---|---|---|
| GEO-01 | Récupérer les coordonnées présentes dans la page du portail | MVP | todo |
| GEO-02 | Géocodage du texte via BAN | MVP | todo |
| GEO-03 | Recoupement DPE ADEME (surface + étiquette + commune) pour préciser l'adresse | V1 | todo |
| GEO-04 | Placement manuel de l'annonce sur la carte par l'utilisateur | MVP | todo |

## 5. Critères / enrichissement

| ID | Feature | Source | Phase | État |
|---|---|---|---|---|
| DATA-01 | Temps de trajet vers mes lieux | Navitia / OTP / Valhalla | MVP | todo |
| DATA-02 | DPE / GES réel et historique du bâtiment | ADEME | MVP | todo |
| DATA-03 | Prix au m² vs ventes réelles du quartier | DVF | MVP | todo |
| DATA-04 | Risques (inondation, argiles, radon, sols pollués) | Géorisques | MVP | todo |
| DATA-05 | Bruit (routes, rail, aérien) | Cartes de bruit, Bruitparif | MVP | todo |
| DATA-06 | Ensoleillement réel (étage, orientation, ombres) | SunCalc + BD TOPO | V1 | todo |
| DATA-07 | Vis-à-vis estimé | BD TOPO | V1 | todo |
| DATA-08 | Année de construction, hauteur du bâtiment | BDNB | V1 | todo |
| DATA-09 | Copropriété (lots, procédures, travaux) | RNIC | V1 | todo |
| DATA-10 | Fibre / débit | ARCEP | V1 | todo |
| DATA-11 | Écoles par niveau (maternelle, primaire, collège, lycée) : distance, secteur, IPS / résultats, public/privé | data.education.gouv.fr, carte scolaire | V1 | todo |
| DATA-12 | Qualité de l'air | Atmo / Airparif | V1 | todo |
| DATA-13 | Santé (médecins, pharmacies) et espaces verts à proximité | OSM, annuaire santé | V1 | todo |
| DATA-14 | Chantiers et permis de construire à venir | Sitadel, PLU | V2 | todo |
| DATA-15 | Encadrement des loyers | Open data villes | V1 | todo |
| DATA-16 | Délinquance commune, profil du quartier | SSMSI, INSEE | V2 | todo |
| DATA-17 | Antennes relais | ANFR | V2 | todo |
| DATA-18 | Ambiance du quartier calme / animé (bruit + densité de bars, restaurants, vie nocturne) | Cartes de bruit, OSM | V1 | todo |
| DATA-19 | Activités autour (sport, culture, loisirs, parcs) | OSM, data.gouv (équipements sportifs) | V1 | todo |
| DATA-20 | Commerces autour, catégorisés (alimentaire, boulangerie, restaurants, services…) | OSM | V1 | todo |
| DATA-21 | Supermarchés : taille (hyper / super / proximité) et gamme de prix (hard-discount → premium, via l'enseigne) | OSM (`shop=supermarket`, `brand`) | V1 | todo |
| DATA-22 | Marchés : distance, jours et horaires | OSM (`amenity=marketplace`), open data villes | V1 | todo |

## 6. Plus tard

| ID | Feature | Phase | État |
|---|---|---|---|
| LATER-01 | Détection d'annonces suspectes (prix aberrant, photos réutilisées) | V2 | todo |
| LATER-02 | Recherche partagée (couple / colocation) | V2 | todo |
| LATER-03 | Suivi des annonces (à voir → visite → dossier) et checklist de visite | V2 | todo |

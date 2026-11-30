# Apapartri — Plan produit (v1)

> Objectif : trouver un appartement en filtrant sur des critères **invisibles ou inaccessibles** sur les portails immobiliers (SeLoger, Leboncoin, PAP, Bien'ici…), en enrichissant chaque annonce avec des données publiques.

**Forme du produit : une extension navigateur.**
1. L'utilisateur paramètre ses critères **sur une carte** (lieux importants, zones, couches de données).
2. Sur les sites d'annonces, l'extension colore chaque annonce **rouge / jaune / vert** et affiche un **score** de correspondance.

Hypothèses de départ (à valider) : marché **France**, location **et** achat.

**Navigateurs** : **Firefox** dès le MVP ; **Chrome** puis **Safari** (si possible) en V2. Chaque navigateur supporté est couvert par des tests automatisés. Voir §1 bis.

Le suivi détaillé des features est dans [FEATURE.md](FEATURE.md).

---

## 1. Fonctionnement de l'extension

```
┌──────────────────────────┐        ┌──────────────────────────┐
│  Page d'options (carte)  │        │  Site immo (SeLoger…)    │
│  - lieux, zones, poids   │        │  content script :        │
│  - couches de données    │        │  - lit les annonces      │
└────────────┬─────────────┘        │  - badge couleur + score │
             │ profil de critères   └────────────┬─────────────┘
             ▼                                   │ annonce extraite
     browser.storage ◄───────── background ◄─────┘
                                 │  - géolocalise l'annonce
                                 │  - interroge les API publiques
                                 │  - calcule le score
                                 │  - cache des résultats
                                 ▼
                     API open data (BAN, ADEME, DVF, Géorisques…)
                     + éventuel backend léger (cache, calculs lourds)
```

- **Page de paramétrage (carte)** : page d'options de l'extension, plein écran. Carte MapLibre + tuiles OSM.
- **Content scripts** par portail : un adaptateur par site (sélecteurs DOM des listes et des fiches annonces).
- **Script d'arrière-plan** (event page sur Firefox, service worker sur Chrome/Safari) : enrichissement, scoring, cache. Les données restent locales (`browser.storage` / IndexedDB) — pas de compte utilisateur nécessaire au départ.
- **Backend optionnel** (plus tard) : cache partagé des enrichissements, calculs lourds (ensoleillement, isochrones), proxy pour les API à clé.

Pourquoi l'extension : elle lit uniquement la page que l'utilisateur affiche lui-même, sans scraping serveur. C'est l'approche la plus sûre juridiquement vis-à-vis des CGU des portails (à faire valider malgré tout).

## 1 bis. Compatibilité navigateurs

| Navigateur | Phase | Tests automatisés | Distribution |
|---|---|---|---|
| **Firefox** | MVP (navigateur utilisé au quotidien par le porteur du projet) | `web-ext lint` + E2E Selenium/geckodriver (extension chargée en temporaire) | addons.mozilla.org (gratuit, revue Mozilla) |
| **Chrome** (et Chromium : Edge, Brave…) | V2 (obligatoire) | E2E Playwright (Chromium avec extension chargée) | Chrome Web Store (5 $ une fois) |
| **Safari** (macOS, iOS) | V2 (si possible) | E2E `safaridriver` sur runner macOS (GitHub Actions) — chargement automatique d'une extension à investiguer | App Store, via une app conteneur Xcode (compte Apple Developer 99 $/an, Mac requis) |

Même si seul Firefox est livré au MVP, le code est écrit dès le départ pour rester portable, afin que l'ajout de Chrome et Safari en V2 soit surtout une question de build et de tests :
- Une **seule base de code WebExtensions** en Manifest V3, API `browser.*` (promesses) ; pas d'appel direct à `chrome.*`.
- Framework de build multi-navigateurs : **WXT** (recommandé) — génère un manifeste par cible (Firefox : `background.scripts` + `browser_specific_settings.gecko.id` ; Chrome : `background.service_worker`) et prépare le projet Safari.
- Le script d'arrière-plan doit être **sans état** (pas de variables globales durables) pour tourner aussi bien en event page qu'en service worker.
- Permissions d'hôte demandées explicitement (sur Firefox MV3, l'utilisateur doit les accorder) → écran d'accueil qui guide l'utilisateur.
- Éviter les API non portables (`chrome.offscreen`, `declarativeNetRequest` avancé, `sidePanel`…) ; pour le panneau de la fiche annonce, injection dans la page plutôt que `sidePanel` / `sidebar_action`.
- **Tests automatisés pour chaque navigateur**, lancés en CI (GitHub Actions) à chaque push :
  - Tests unitaires (Vitest) : scoring, parsing des annonces, géocodage — indépendants du navigateur.
  - Tests E2E par navigateur : charger l'extension, ouvrir des **pages d'annonces enregistrées** (fixtures HTML des portails, pour ne pas dépendre des sites réels), vérifier les pastilles rouge/jaune/vert et le score, ouvrir la page de réglages avec la carte.
  - Test de fumée périodique sur les vrais portails pour détecter quand un site change sa structure (→ adaptateur `to update`).

Point dur : **géolocaliser l'annonce** (les portails floutent l'adresse). Pistes : coordonnées présentes dans la page (carte du portail), géocodage du texte (BAN), recoupement DPE ADEME (surface + étiquette + commune), et en dernier recours placement manuel par l'utilisateur sur la carte.

---

## 2. Paramétrage par la carte

- **Mes lieux** : placer des points (travail, crèche, proches…) avec un temps de trajet max et un mode (transports, vélo, voiture, marche) → affichage des **isochrones**.
- **Zones** : dessiner des polygones « je veux » / « je ne veux pas », ou sélectionner des quartiers / communes / arrondissements.
- **Couches de données** activables pour visualiser avant de chercher : bruit, risques, prix DVF au m², qualité de l'air, fibre, écoles, espaces verts.
- **Critères** : chacun est soit **éliminatoire** (ex. « pas de rez-de-chaussée », « < 35 min du bureau »), soit **pondéré** (curseur d'importance).
- **Carte de compatibilité** : heatmap du score théorique par zone, pour savoir où chercher.
- Plusieurs **profils** de recherche (ex. location seule / achat en couple), import/export JSON.

---

## 3. Notation des annonces sur les portails

- Badge sur chaque annonce dans les **listes de résultats** : pastille colorée + score `/100`.
  - 🟢 **Vert** : score ≥ seuil haut, aucun critère éliminatoire violé
  - 🟡 **Jaune** : score intermédiaire ou donnée manquante / incertaine (ex. adresse approximative)
  - 🔴 **Rouge** : au moins un critère éliminatoire violé, ou score < seuil bas
- Seuils réglables par l'utilisateur.
- Au survol / clic : **détail explicable** (« +15 ensoleillement, −10 bruit, trajet bureau 28 min ✔ »).
- Sur la **fiche annonce** : panneau latéral complet avec mini-carte, toutes les données et les points à vérifier en visite.
- Option : masquer ou griser les annonces rouges.
- Portails visés en priorité : SeLoger, Leboncoin, PAP, Bien'ici (puis Logic-Immo, Jinka…).

---

## 4. Critères « cachés »

**Logement & bâtiment**
- Vrai DPE / GES et historique des DPE du bâtiment (ADEME), cohérence avec l'annonce
- Année de construction, hauteur du bâtiment (BDNB, BD TOPO)
- **Ensoleillement réel** selon étage, orientation et ombre des bâtiments voisins
- Vis-à-vis estimé
- Copropriété : nombre de lots, procédures, plan de travaux (RNIC)
- Prix au m² vs ventes réelles du quartier (DVF), plafond d'encadrement des loyers

**Environnement**
- Bruit (routes, rail, aérien), qualité de l'air
- Risques : inondation, argiles, radon, sites pollués (Géorisques)
- Chantiers et permis de construire à venir (Sitadel, PLU)
- Espaces verts, îlots de chaleur, antennes relais (ANFR)

**Vie quotidienne**
- Temps de trajet réels vers les lieux de l'utilisateur
- Ambiance du quartier : calme ou animé (bruit + densité de bars / vie nocturne)
- Écoles par niveau (maternelle, primaire, collège, lycée) : distance, secteur, IPS
- Commerces catégorisés, dont supermarchés (taille, gamme de prix selon l'enseigne) et marchés (jours, horaires)
- Activités autour : sport, culture, loisirs
- Fibre (ARCEP), santé (OSM)
- Délinquance à la commune (SSMSI), profil du quartier (INSEE IRIS)

---

## 5. Intégrations

### Données publiques
| Besoin | Source | Accès |
|---|---|---|
| Géocodage d'adresses | BAN — Base Adresse Nationale | API ouverte |
| Cadastre, bâtiments | IGN (Géoplateforme, BD TOPO) | API ouverte |
| Données bâtiment consolidées | BDNB (CSTB) | API / open data |
| DPE avec adresse | ADEME (Observatoire DPE) | API open data |
| Ventes réelles | DVF (Etalab, Cerema) | Fichiers + API |
| Copropriétés | RNIC | Open data |
| Risques | Géorisques | API ouverte |
| Urbanisme / permis | Géoportail de l'urbanisme, Sitadel | API / open data |
| Bruit | Cartes de bruit stratégiques, Bruitparif (IDF) | Open data / WMS |
| Air | Fédération Atmo, Airparif | API |
| Transports | transport.data.gouv.fr (GTFS), IDFM PRIM | Open data / API |
| Itinéraires / isochrones | Navitia, OpenTripPlanner, Valhalla (self-host) | API / self-host |
| POI | OpenStreetMap (Overpass) | Ouvert |
| Fibre | ARCEP | Open data |
| Écoles | data.education.gouv.fr | API |
| Délinquance, socio-démo | SSMSI, INSEE | Open data |
| Encadrement des loyers | Open data des villes concernées | Open data |
| Ensoleillement | SunCalc + hauteurs BD TOPO | Lib |

### Services tiers
- **Carte** : MapLibre GL + tuiles OSM / IGN (gratuit) ; Mapbox en option
- **Itinéraires temps réel** : Google Routes API, TravelTime (isochrones) si le self-host ne suffit pas
- **LLM** : extraction structurée du texte des annonces (étage, orientation, ascenseur, balcon…)

---

## 6. Phases

**MVP**
- Extension MV3 Firefox (build WXT), page d'options avec carte : lieux + temps de trajet max, zones dessinées
- Adaptateurs SeLoger + Leboncoin (listes + fiches)
- Enrichissement : géocodage, DPE, DVF, Géorisques, bruit, trajets
- Badge rouge/jaune/vert + score + détail au survol

**V1**
- PAP, Bien'ici ; couches de données sur la carte ; heatmap de compatibilité
- Ensoleillement, copropriété, fibre, écoles par niveau
- Ambiance du quartier, commerces catégorisés (supermarchés, marchés), activités
- Extraction LLM du texte des annonces, profils multiples

**V2**
- Chrome / Chromium, puis Safari (si possible), avec leurs tests E2E
- Backend de cache partagé
- Doublons multi-portails, historique de prix, détection d'arnaques
- Recherche partagée (couple / colocation), suivi des visites

---

## 7. Questions ouvertes
1. Location, achat, ou les deux ?
2. Zone de départ (Paris / IDF, où la donnée est la plus riche ?)
3. Modèle économique : gratuit, freemium, abonnement pendant la recherche ?
4. Validation juridique de la lecture des pages des portails par l'extension
5. Tout en local, ou backend dès le MVP (clés API, quotas, calculs lourds) ?

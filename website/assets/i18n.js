// Website translations: English (in the HTML) and French. Elements with data-i18n="key" get their
// text, data-i18n-placeholder their placeholder; blocks with data-lang="en|fr" show for one
// language. The choice follows the browser, can be switched, and is remembered on this device.
(() => {
  const FR = {
    'home.title': 'Appartri — notez les annonces sur ce que les portails ne montrent pas',
    'nav.features': 'Fonctionnalités',
    'nav.install': 'Installer',
    'nav.feedback': 'Votre avis',
    'home.tag': 'Extension de navigateur · Firefox',
    'home.h1': 'Trouvez un appartement sur ce que les annonces ne disent pas.',
    'home.lead': 'Appartri met une pastille de couleur et une note sur chaque annonce de SeLoger, Leboncoin et Bien’ici, selon vos propres critères : temps de trajet jusqu’au travail, quartiers voulus, commerces à proximité, budget, classe énergie.',
    'home.cta': 'Installer pour Firefox',
    'home.how': 'Comment ça marche',
    'mock.work': 'Travail : moins de 25 min en transports',
    'mock.area': 'Dans votre zone souhaitée « Paris 11e »',
    'mock.shop': 'Lidl (supermarché, hard-discount) : 6 min à pied',
    'mock.price': 'Prix 1 380 € (max 1 500 €)',
    'how.title': 'Comment ça marche',
    'how.s1.title': 'Réglez votre recherche sur une carte',
    'how.s1.text': 'Ajoutez les lieux qui comptent (travail, école, famille) avec un temps maximal à pied, à vélo, en voiture ou en transports, dessinez les zones voulues ou à éviter, et choisissez vos critères : budget, prix au m², surface, pièces, classe énergie, un supermarché proche.',
    'how.s2.title': 'Naviguez sur les portails comme d’habitude',
    'how.s2.text': 'Sur SeLoger, Leboncoin et Bien’ici, chaque annonce — résultats de recherche et pages d’annonce — reçoit une pastille et une note sur 100.',
    'how.s3.title': 'Voyez pourquoi en un coup d’œil',
    'how.s3.text': 'Survolez la pastille : les critères remplis, ceux qui ne le sont pas, et la fiabilité de la position. « Commerces autour » ouvre la carte sur l’annonce avec les magasins à distance de marche.',
    'how.green': 'Correspond à votre recherche',
    'how.yellow': 'Correspondance partielle, ou données incertaines',
    'how.red': 'Un critère éliminatoire n’est pas rempli',
    'features.title': 'Ce qu’Appartri vérifie',
    'features.intro': 'Tous les critères fonctionnent aujourd’hui à Paris et en Île-de-France ; les grandes villes de France arrivent ensuite, puis toute la France.',
    'f.travel.title': 'De vrais temps de trajet',
    'f.travel.text': 'À pied, à vélo, en voiture et en transports, tracés sur la carte. Les transports marchent sans compte, à partir du réseau ferré d’Île-de-France.',
    'f.areas.title': 'Vos zones',
    'f.areas.text': 'Un rayon autour d’une adresse ou d’un arrêt de métro, ou n’importe quelle forme dessinée sur la carte : voulue ou à éviter.',
    'f.shops.title': 'Commerces à proximité',
    'f.shops.text': 'Les supermarchés à distance de marche, par taille et niveau de prix, du hard-discount au premium.',
    'f.criteria.title': 'Vos critères',
    'f.criteria.text': 'Budget, prix au m², surface, pièces, classe énergie : chacun pondéré, ou éliminatoire.',
    'f.place.title': 'Adresses cachées',
    'f.place.text': 'Les portails floutent l’adresse : Appartri l’estime à partir du quartier, et vous pouvez placer une annonce vous-même.',
    'f.private.title': 'Confidentiel par principe',
    'f.private.text': 'Ni compte, ni pistage. Vos réglages restent dans votre navigateur ; seuls des services publics de données sont interrogés.',
    'next.title': 'Prochainement',
    'next.now': 'En cours',
    'next.now.text': 'V1 : la version 1.0 « Paris update » est sortie, en cours de revue sur addons.mozilla.org.',
    'next.soon': 'Ensuite',
    'next.soon.text': 'V1.x : des critères sur les nouvelles données, les écoles, l’encadrement des loyers, la fibre.',
    'next.v1.text': 'Les grandes villes : Lyon, Marseille, Toulouse, Bordeaux, Lille…',
    'next.later': 'Plus tard',
    'next.later.text': 'V3 : toute la France ; puis Chrome, Safari et l’Europe.',
    'install.title': 'Installer',
    'install.intro': 'Appartri fonctionne dans Firefox (ordinateur). Il sera sur addons.mozilla.org avec la version 1.0 « Paris update » ; d’ici là, il s’installe depuis son fichier.',
    'install.step1': '1. Téléchargez le dernier .zip d’Appartri sur la page des versions.',
    'install.step2': '2. Sur Firefox ESR, Developer Edition ou Nightly : dans about:config, mettez xpinstall.signatures.required à false, puis dans about:addons, ⚙️ → Installer un module depuis un fichier… et choisissez le .zip.',
    'install.step3': '3. Sur Firefox standard : ouvrez about:debugging, Ce Firefox → Charger un module complémentaire temporaire… (retiré à la fermeture de Firefox).',
    'install.download': 'Télécharger la dernière version',
    'fb.title': 'Une idée, un bug, un portail qui a changé ?',
    'fb.text': 'Appartri est jeune et se construit avec ses utilisateurs. Dites-nous ce dont vous avez besoin ou ce qui ne va pas.',
    'fb.idea': 'Proposer une idée',
    'fb.bug': 'Signaler un bug',
    'footer.data': 'Données : IGN, ADEME, DGFiP (DVF), Géorisques, INSEE, Île-de-France Mobilités, TBM, SNCF, Bordeaux Métropole, © les contributeurs d’OpenStreetMap.',
    'footer.privacy': 'Confidentialité',
    'footer.home': 'Accueil',
    'footer.license': 'Licence',
    'fbp.title': 'Votre avis — Appartri',
    'fbp.h1': 'Votre avis',
    'fbp.intro': 'Les retours sont recueillis sous forme d’issues GitHub, où vous pouvez suivre la réponse. Il faut un compte GitHub gratuit ; rien n’est envoyé avant que vous validiez sur GitHub.',
    'fbp.kind': 'De quoi s’agit-il ?',
    'fbp.idea': '💡 Une idée',
    'fbp.bug': '🐞 Un bug',
    'fbp.summary': 'En une phrase',
    'fbp.summaryIdea': 'ex. Afficher les boulangeries près de l’annonce',
    'fbp.summaryBug': 'ex. Pas de pastille sur une page de recherche Leboncoin',
    'fbp.detailsIdea': 'À quoi cela vous servirait-il ?',
    'fbp.detailsBug': 'Que s’est-il passé, et qu’attendiez-vous ?',
    'fbp.bugHint': 'Si cela concerne une annonce, collez son lien : ça aide beaucoup. Merci de ne pas partager d’informations personnelles.',
    'fbp.page': 'Page du portail (facultatif)',
    'fbp.context': 'Envoyé avec :',
    'fbp.error': 'Écrivez d’abord une phrase.',
    'fbp.submit': 'Continuer sur GitHub',
    'fbp.all': 'Tous les retours',
    'privacy.title': 'Confidentialité — Appartri',
    'nav.roadmap': 'Feuille de route',
    'home.version': 'Dernière version :',
    'home.changes': 'Nouveautés',
    'next.full': 'Voir toute la feuille de route',
    'rm.title': 'Feuille de route — Appartri',
    'rm.current': 'Version actuelle',
    'rm.h1': 'Feuille de route',
    'rm.intro': 'Ce qui arrive, dans l’ordre : la V1 couvre Paris et l’Île-de-France, la V2 les grandes villes de France, la V3 toute la France. Chaque étape sort en quelques petites versions. L’ordre suit vos retours : si quelque chose compte pour vous, dites-le.',
    'rm.suggest': '💡 Proposer une fonctionnalité',
    'rm.ideas': 'Voir les idées déjà proposées',
    'rm.details': 'Feuille de route détaillée sur GitHub',
    'rm.s.done': 'Fait',
    'rm.s.now': 'En cours',
    'rm.s.next': 'Ensuite',
    'rm.s.later': 'Plus tard',
    'rm.s.after': 'Après',
    'rm.m0.title': 'Les fondations',
    'rm.m0.i1': 'Réglages sur une carte : lieux, zones, critères',
    'rm.m0.i2': 'Pastilles et note sur SeLoger, Leboncoin et Bien’ici',
    'rm.m0.i3': 'Temps de trajet à pied, en voiture et en transports',
    'rm.m0.i4': 'Supermarchés à proximité et vue « Commerces autour » (Île-de-France)',
    'rm.m0.i5': 'Bruit routier et ferroviaire (Grand Paris)',
    'rm.m0.i6': 'Ce site, les retours et le partage',
    'rm.m1.n': 'Étape 1',
    'rm.m1.title': 'La vie quotidienne autour du logement',
    'rm.m1.goal': 'De « un supermarché pas loin » à ce à quoi ressemble la vie ici.',
    'rm.m1.i1': 'Ambiance du quartier : calme, équilibré ou animé (bars, restaurants, vie nocturne)',
    'rm.m1.i2': 'Densité de population, en couche sur la carte',
    'rm.m1.i3': 'Primeurs, boulangeries, boucheries, fromageries',
    'rm.m1.i4': 'Marchés et leurs jours',
    'rm.m1.i5': 'Parcs, sport, culture, puis santé',
    'rm.m2.n': 'Étape 2',
    'rm.m2.title': 'Ce que les annonces ne disent pas',
    'rm.m2.goal': 'Les données que les portails cachent, chacune avec sa source.',
    'rm.m2.i1': 'Prix au m² comparé aux ventes réelles à proximité',
    'rm.m2.i2': 'DPE réel du bâtiment',
    'rm.m2.i3': 'Risques d’inondation et autres risques naturels',
    'rm.m2.i4': 'Bruit routier, ferroviaire et aérien, de jour et de nuit (Île-de-France)',
    'rm.m2.i5': 'Une adresse mieux estimée, à partir du texte de l’annonce',
    'rm.m3.title': 'Version 1.0 « Paris update » sur addons.mozilla.org',
    'rm.m3.goal': 'L’installer en un clic depuis la boutique de Firefox.',
    'rm.m3.i1': 'Signée et publiée sur addons.mozilla.org',
    'rm.m3.i2': 'Un guide de premier lancement',
    'rm.m3.i3': 'Une vérification chaque semaine que les portails n’ont pas changé',
    'rm.m3.i5': 'Version 1.0 publiée',
    'rm.m3.i4': 'Une page de confidentialité et la collecte de données déclarée à Firefox',
    'rm.m8.title': 'Lignes de transport, une page plus légère, votre ville',
    'rm.m8.goal': 'Publié pendant que la 1.0 attend la revue de Mozilla.',
    'rm.m8.i1': 'Métro, RER ou tram de vos lignes à quelques minutes à pied, avec leurs logos officiels',
    'rm.m8.i2': 'Les lignes de métro, RER et tram sur la carte',
    'rm.m8.i3': 'Une page de réglages prête quatre fois plus vite',
    'rm.m8.i4': 'Choisissez votre ville : chacune garde ses lieux, zones et critères',
    'rm.m8.i5': 'Repartir de zéro : tout effacer et recommencer comme au premier jour',
    'rm.m6.title': 'Un Paris plus riche',
    'rm.m6.goal': 'Répondre sur le portail à ce que vous vérifieriez à la main.',
    'rm.m6.i1': 'Des critères sur les nouvelles données : prix face aux ventes voisines, risques, facture d’énergie',
    'rm.m6.i2': 'Écoles, encadrement des loyers, fibre, l’immeuble, qualité de l’air',
    'rm.m6.i3': 'PAP, profils de recherche, villes et quartiers comme zones',
    'rm.m9.title': 'Bordeaux, et le vélo',
    'rm.m9.goal': 'La première ville après Paris, avec des données téléchargées seulement si besoin.',
    'rm.m9.i1': 'Des paquets de données par ville : l’extension reste légère',
    'rm.m9.i2': 'Bordeaux : tram, bus, trains, commerces, bruit, ambiance et densité ; recherche d’arrêts',
    'rm.m9.i3': 'Le temps à vélo vers vos lieux',
    'rm.m9.i4': 'La pastille dit quand il n’y a pas de données là où est l’annonce',
    'rm.m4.title': 'Les grandes villes de France',
    'rm.m4.goal': 'Une annonce à Lyon, Marseille, Toulouse, Nice, Nantes, Montpellier, Strasbourg, Bordeaux, Lille ou Rennes reçoit la même pastille qu’à Paris.',
    'rm.m4.i1': 'Des paquets de données par ville, téléchargés seulement si besoin',
    'rm.m4.i2': 'Transports, commerces, bruit et ambiance dans chaque ville',
    'rm.m4.i3': 'Puis : ensoleillement, un panneau détaillé sur l’annonce, une carte de compatibilité',
    'rm.m7.title': 'Toute la France',
    'rm.m7.goal': 'Tous les critères partout, en métropole et outre-mer.',
    'rm.m7.i1': 'Des paquets de données par région',
    'rm.m7.i2': 'Les TER et tous les réseaux urbains',
    'rm.m5.title': 'Plus de navigateurs, plus de pays',
    'rm.m5.i1': 'Chrome et Safari, avec les réglages synchronisés',
    'rm.m5.i2': 'L’Europe, avec les portails de chaque pays',
    'rm.m5.i3': 'Puis le monde',
    'rm.cta.title': 'Il manque quelque chose ?',
    'rm.cta.text': 'Un critère que vous vérifiez à la main sur chaque annonce, un portail que vous utilisez, une ville où vous cherchez : proposez-le. Les idées sont discutées publiquement sur GitHub, et les plus demandées passent devant.',
  };
  const EN_EXTRA = {
    'fbp.summaryBug': 'e.g. No badge on a Leboncoin search page',
  };
  const KEY = 'appartri-lang';

  const read = () => {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved === 'en' || saved === 'fr') return saved;
    } catch {}
    return (navigator.languages || [navigator.language]).some((l) => /^fr\b/i.test(l || '')) ? 'fr' : 'en';
  };

  // English texts are the ones in the HTML: remember them before translating.
  const english = new Map();
  const remember = (element, attr) => {
    if (!english.has(element)) english.set(element, {});
    const store = english.get(element);
    if (!(attr in store)) store[attr] = attr === 'text' ? element.textContent : element.getAttribute(attr);
    return store[attr];
  };

  let lang = read();
  const apply = () => {
    document.documentElement.lang = lang;
    for (const element of document.querySelectorAll('[data-i18n]')) {
      const base = remember(element, 'text');
      const key = element.dataset.i18n;
      element.textContent = lang === 'fr' ? (FR[key] ?? base) : (EN_EXTRA[key] ?? base);
    }
    for (const element of document.querySelectorAll('[data-i18n-placeholder]')) {
      const key = element.dataset.i18nPlaceholder;
      const base = remember(element, 'placeholder');
      const text = lang === 'fr' ? FR[key] : EN_EXTRA[key];
      element.setAttribute('placeholder', text ?? base);
    }
    for (const element of document.querySelectorAll('[data-lang]')) element.hidden = element.dataset.lang !== lang;
    for (const button of document.querySelectorAll('[data-lang-toggle]')) {
      button.textContent = lang === 'fr' ? 'EN' : 'FR';
      button.setAttribute('aria-label', lang === 'fr' ? 'Switch to English' : 'Passer en français');
    }
  };

  window.appartriI18n = { apply };
  for (const button of document.querySelectorAll('[data-lang-toggle]')) {
    button.addEventListener('click', () => {
      lang = lang === 'fr' ? 'en' : 'fr';
      try {
        localStorage.setItem(KEY, lang);
      } catch {}
      apply();
    });
  }
  apply();
})();

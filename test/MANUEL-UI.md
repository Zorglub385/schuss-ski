# Campagne de vérification manuelle de l'interface

**Ne cocher une ligne qu'après un test réel.** Les tests unitaires ne remplacent pas cette campagne.

## 1. Installation et démarrage
- [ ] `npm ci` termine sans erreur.
- [ ] `npm test` passe.
- [ ] `npm run build` termine et génère `dist/`.
- [ ] `npm run preview` sert l'application sans erreur console.
- [ ] Installation PWA proposée et icônes correctes.
- [ ] Rechargement et mise à jour du service worker sans page blanche.

## 2. Chargement et actualisation des données
- [ ] Premier chargement en ligne : pistes, remontées et POI apparaissent.
- [ ] Données OSM mises en cache puis rechargement : données affichées avant le scan réseau.
- [ ] Erreur Overpass : code HTTP lisible, données locales conservées.
- [ ] Tous les serveurs Overpass indisponibles : message final explicite.
- [ ] Retour au premier plan : actualisation déclenchée sans double scan excessif.
- [ ] Changement rapide de station : aucune donnée de l'ancienne station ne remplace la nouvelle.
- [ ] Mode avion au démarrage sans cache : message explicite et possibilité de réessayer.
- [ ] Statut OSM absent reste « non renseigné ».
- [ ] Équipements abandonnés, désaffectés, démolis et retirés absents des objets actifs.
- [ ] Piste multi-tronçons : fermeture/arrêt temporaire prioritaire et statut mixte inconnu prudent.
- [ ] Valeurs `no`, `false`, `0` et inconnues contrôlées pour les tags booléens.

## 3. Carte et fonds
- [ ] Plan IGN affiché, attribution visible et lisible.
- [ ] Orthophoto affichée, attribution visible.
- [ ] Fond hybride réaliste : orthophoto, couches vectorielles outdoor, hillshade et pistes lisibles.
- [ ] Forêts, parcs, eau, cours d’eau, bâtiments et routes vectoriels s’affichent sans masquer les pistes.
- [ ] Indisponibilité OpenFreeMap : message ou repli visuel propre, sans bloquer les couches métier.
- [ ] Fond topographique alternatif affiché avec attribution.
- [ ] Aucun aplat blanc artificiel n'est présenté comme une couche d'enneigement.
- [ ] Relief 3D activé/désactivé plusieurs fois sans erreur.
- [ ] Orientation nord et cadrage complet du domaine.
- [ ] Zoom minimum/maximum cohérents avec la zone de station.
- [ ] Impossible de déplacer la carte très loin hors de l'enveloppe configurée de la station.
- [ ] Changement de station : limites cartographiques actualisées.
- [ ] POI regroupés en clusters aux petites échelles ; ouverture du cluster zoome vers ses éléments.
- [ ] Aucun POI n’est supprimé par un plafond arbitraire ; tous restent atteignables en zoomant.
- [ ] Gares terminales et labels masqués aux petites échelles.
- [ ] Pistes linéaires sélectionnables.
- [ ] Zones de pistes sélectionnables.
- [ ] Remontées et gares terminales sélectionnables.
- [ ] POI sélectionnables à différents niveaux de zoom.
- [ ] Pistes sans profil visibles en mode pente réelle avec couleur de repli.
- [ ] Sélection, surbrillance, curseur de profil et désélection fonctionnent.
- [ ] Changement de fond et de mode de couleur ne perd pas les objets.
- [ ] Changement de station rapide : aucun label ou tracé périmé.

## 4. Recherche, navigation et fiches
- [ ] Recherche par nom complet, partiel, accents et caractères minuscules/majuscules.
- [ ] Aucun résultat : message approprié.
- [ ] Ouverture/fermeture de la liste et retour à la carte.
- [ ] Fiche piste : statut, longueur, profil, pentes, altitude, neige, source OSM.
- [ ] Fiche piste sans profil : aucune valeur inventée ni erreur.
- [ ] Fiche remontée : type, statut, capacité, occupation, pinces, durée, source de l'année.
- [ ] Fiche remontée sans profil : aucun plantage.
- [ ] Fiche POI : description, horaires, accessibilité, tarif, téléphone, site web.
- [ ] Liens externes ouvrent la bonne page et ne permettent pas de protocole non HTTP(S).
- [ ] Les liens OSM pointent vers le bon type d'objet.
- [ ] Changement de vue après un itinéraire : l'ancienne route est effacée.

## 5. Audit
- [ ] Onglet Vérité : valeurs, comparaison marketing et mentions de limites.
- [ ] Onglet Pentes : comptage, seuils et ouverture de la fiche concernée.
- [ ] Onglet Neige : filtre, cas aucune donnée, données partielles et relief indisponible.
- [ ] Onglet Remontées : statistiques, années et estimation de bouchons.
- [ ] Station sans marketing : pas de NaN, pas de division par zéro, pas de comparaison inventée.
- [ ] Relief absent : part sous 1 600 m affichée indisponible, jamais comme 0 %.
- [ ] Les objets au statut inconnu ne sont pas présentés comme ouverts dans les suggestions de remontées ou le calcul de bouchon.

## 6. Géolocalisation et itinéraires
- [ ] GPS autorisé : position affichée et cadrage correct.
- [ ] GPS à plusieurs kilomètres / à plusieurs heures de route : itinéraire refusé avant l'appel au moteur distant.
- [ ] Départ et destination doivent tous deux se trouver dans la limite de station affichée.
- [ ] Sans limite calculable (aucune piste ni remontée), la navigation est refusée.
- [ ] Tracé retourné sortant de la limite : itinéraire refusé et non affiché.
- [ ] Avec les données réelles d’Ax, vérifier que le contour englobe la station sans absorber de domaine voisin.
- [ ] Départ et arrivée du tracé Valhalla doivent rejoindre les points demandés à moins de 250 m.
- [ ] GPS refusé : explication compréhensible.
- [ ] GPS indisponible / délai dépassé : message correct.
- [ ] Coordonnées hors plage rejetées.
- [ ] Itinéraire Valhalla sur un trajet réel dans la station.
- [ ] Réponse Valhalla vide, HTTP en erreur et délai dépassé : repli local tenté.
- [ ] Repli local hors ligne sur un chemin connecté.
- [ ] Sens uniques piétons et accès privés respectés.
- [ ] Position au milieu d'un segment correctement accrochée.
- [ ] Destination remontée toujours sur une gare terminale, jamais au milieu du câble.
- [ ] Destination piste refusée comme itinéraire piéton direct.
- [ ] Itinéraire absent : pas de ligne droite présentée comme chemin.
- [ ] Instructions, distance et durée cohérentes avec le tracé.

## 7. Import de données
- [ ] Import JSON Overpass valide.
- [ ] JSON vide, invalide, malformé et sans pistes/remontées rejetés.
- [ ] Coordonnées latitude/longitude hors plage rejetées.
- [ ] Import de plus de 50 Mo rejeté.
- [ ] Import de plus de 250 000 éléments rejeté.
- [ ] Erreur IndexedDB affichée sans annoncer une sauvegarde réussie.
- [ ] Données importées affichées immédiatement.
- [ ] Changement de station pendant l'import : aucun écrasement de la station cible.

## 8. Mode hors ligne / PWA
- [ ] Préparation lancée après chargement des données de la station.
- [ ] Trois étapes de progression clairement affichées.
- [ ] Annulation disponible et immédiate.
- [ ] Shell PWA vérifié dans le cache de préchargement.
- [ ] Données OSM confirmées dans IndexedDB après écriture.
- [ ] Inventaire hors ligne persistant (station, date, nombre d’objets, volume, URL et empreinte SHA-256 des ressources du shell).
- [ ] Altération d’un objet IndexedDB ou d’une ressource précachée détectée au contrôle d’intégrité.
- [ ] Espace de stockage insuffisant : message explicite, aucune fausse confirmation.
- [ ] Deux préparations successives : l'ancienne opération ne continue pas.
- [ ] Fermer complètement le navigateur après préparation.
- [ ] Activer le mode avion et relancer l'application.
- [ ] Shell, JS, CSS, polices, icônes et worker disponibles hors ligne.
- [ ] Données de pistes, remontées, services et réseau piéton disponibles hors ligne.
- [ ] Fiches et recherche disponibles hors ligne.
- [ ] Itinéraire local disponible hors ligne si le graphe piéton est présent.
- [ ] Les fonds déjà consultés sont visibles depuis le cache.
- [ ] Les fonds non consultés indiquent clairement qu'ils nécessitent une connexion.
- [ ] Aucun téléchargement massif n'est envoyé aux serveurs publics OSM ou OpenSnowMap.

## 9. Responsive et accessibilité
- [ ] iPhone Safari portrait et paysage.
- [ ] Android Chrome portrait et paysage.
- [ ] Ordinateur avec souris et clavier.
- [ ] Écrans étroits (320–360 px) : aucun panneau coupé.
- [ ] Safe areas iOS respectées.
- [ ] Panneaux et fiches défilent sans bloquer la carte.
- [ ] Boutons assez grands au toucher.
- [ ] Contraste et focus clavier visibles.
- [ ] Préférence de réduction des animations respectée.
- [ ] Aucun débordement horizontal.
- [ ] Aucune erreur non traitée dans la console.

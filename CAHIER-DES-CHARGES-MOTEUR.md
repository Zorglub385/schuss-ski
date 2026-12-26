# Slope UI — Cahier des charges du moteur cartographique et métier

**Version de travail : V2.4-dev — 26 décembre 2026**  
**Station pilote : Ax 3 Domaines**  
**Décisions validées : cartographie hybride réaliste ; paquet hors ligne limité au domaine et aux données essentielles.**

Ce document définit le moteur commun. Une station supplémentaire doit pouvoir être ajoutée par configuration et adaptateurs de données, sans réécrire les règles métier, la navigation, le rendu ou le mode hors ligne.

## 1. Objectifs non négociables

1. Fournir une représentation cartographique réaliste, lisible et cohérente du domaine skiable.
2. Distinguer strictement les données officielles, les données cartographiques communautaires, les estimations et les données inconnues.
3. Empêcher les itinéraires internes lorsque le départ ou l'arrivée est hors de la zone autorisée, ou lorsque le tracé sort de cette zone.
4. Réduire les marqueurs et labels selon le niveau de zoom et l'importance opérationnelle.
5. Préparer un paquet hors ligne vérifiable, reprenable et limité au domaine et aux données essentielles.
6. Conserver une architecture indépendante de la station et du fournisseur cartographique.
7. Ne jamais annoncer une donnée, un téléchargement ou un test comme valide sans preuve vérifiable.

## 2. Cartographie — choix validé : hybride réaliste

### 2.1 Présentation par défaut

Le fond par défaut combine :
- orthophotographie / imagerie aérienne lorsque la source et les conditions d'utilisation le permettent ;
- relief ombré (hillshade) et terrain 3D lorsque les données d'altitude sont disponibles ;
- pistes de ski superposées, avec difficulté, état connu et sélection ;
- remontées mécaniques et gares terminales ;
- routes, chemins, bâtiments, forêts, eau et autres repères issus d'un fond topographique/vectoriel autorisé ;
- POI utiles : secours, toilettes, restauration, parkings, gares, eau, informations, commerces et locations.

Le relief coloré blanc artificiel ne doit plus être le fond par défaut. Il ne doit pas simuler de la neige ni être présenté comme une couche d'enneigement. Une couche neige n'est acceptable que si elle repose sur une donnée réelle, datée et sourcée (mesure, bulletin ou modèle identifié).

### 2.2 Hiérarchie visuelle

- Les pistes et remontées restent les objets prioritaires.
- Les labels de pistes et remontées n'apparaissent qu'aux niveaux de zoom utiles.
- Les gares terminales sont masquées aux petites échelles.
- Les POI ne sont plus supprimés par un plafond arbitraire : ils sont conservés et regroupés par clustering selon le niveau de zoom. Secours et services essentiels restent prioritaires dans l’ordre de traitement.
- Les doublons géographiques doivent être fusionnés ou dédoublonnés à partir de leur identifiant source et de leur géométrie.
- Les couches ne doivent pas se masquer mutuellement ni créer une surcharge visuelle.
- Les couleurs de difficulté, de type de remontée et de statut doivent rester cohérentes entre carte, fiches, listes et audit.

### 2.3 Fonds et moteur de rendu

MapLibre GL JS est le moteur de rendu vectoriel/raster, pas un fournisseur de données. Le style cartographique doit être versionné et propriétaire à Slope UI. Les sources (IGN, OSM, relief, imagerie, fournisseur de tuiles) doivent être configurables indépendamment du style.

Le fond hybride V2.4-dev associe orthophoto, voile topographique IGN, hillshade, terrain 3D et couches vectorielles outdoor OpenFreeMap/OpenMapTiles (forêts, parcs, eau, hydrographie, bâtiments et routes), puis les objets métier. Le fond topographique seul reste une alternative. Les courbes de niveau détaillées et une source de secours restent à intégrer.

## 3. Architecture du moteur commun

### 3.1 Configuration station

Chaque station fournit uniquement :
- identité, centre, enveloppe cartographique et limites géographiques vérifiées ;
- secteurs, accès, parkings et zones d'exploitation ;
- sources et adaptateurs activés ;
- correspondances locales éventuelles (noms, codes, années, exploitant) ;
- paramètres spécifiques documentés.

Aucune règle de calcul métier ne doit être dupliquée dans un composant de station.

### 3.2 Adaptateurs de sources

Chaque adaptateur expose un format commun et déclare : fournisseur, licence, URL/API, date de collecte, couverture, fréquence, niveau de confiance et limites.

Sources candidates :
- OpenStreetMap / Overpass pour les objets cartographiques et chemins ;
- données spécialisées ski telles que les extractions OpenSnowMap, sous réserve de leurs licences et limites ;
- données IGN (BD ORTHO, BD TOPO, RGE ALTI, Plan IGN) via les services ou téléchargements explicitement autorisés ;
- bulletin officiel de la station pour les états d'ouverture ;
- météo comme estimation, clairement distinguée des capteurs.

Aucun adaptateur ne doit transformer une absence de donnée en preuve d'absence sur le terrain. Les états inconnus restent inconnus.

### 3.3 Normalisation et provenance

Tous les objets sont normalisés dans un schéma commun : identifiant stable, station, catégorie, géométrie, attributs, état opérationnel, source, horodatage, fraîcheur, confiance et éventuelle version.

Les données brutes doivent être conservées séparément des données normalisées. Les mises à jour ne doivent pas écraser les informations d'une autre station ni les modifications manuelles protégées.

### 3.4 Moteurs spécialisés

- **Géométrie/topologie :** nettoyage, validation, dédoublonnage, relations, gares et connectivité.
- **Exploitation :** ouvert, fermé, temporaire, prévu, abandonné, désaffecté ou inconnu ; priorité aux sources officielles.
- **Cartographie :** style, visibilité par zoom, filtres, terrain, attribution et interactions.
- **Navigation :** graphe piéton autorisé, géorepérage, accroche GPS et validation du tracé.
- **Hors ligne :** inventaire, téléchargement, reprise, intégrité, versionnement et diagnostic.
- **Temps réel :** actualisation, horodatage, cache et affichage de la fraîcheur.
- **API interne :** interface stable consommée par les vues React ; aucune règle métier importante ne doit vivre dans les composants d'interface.

## 4. Limites géographiques et navigation

Deux périmètres doivent rester distincts :

1. **Limite cartographique :** zone visible, avec marge contrôlée pour les accès, parkings et abords utiles. Le déplacement et le dézoom de la carte ne doivent pas permettre de partir à l'infini.
2. **Limite de station :** polygone commun carte / navigation / hors ligne, calculé automatiquement (enveloppe convexe des pistes, remontées et services proches + marge de 1 000 à 3 000 m, 1 500 m pour une emprise de 8 km). Un itinéraire suit toujours un réseau cartographié.

Règles :
- valider le départ ET la destination avant toute requête de routage ;
- refuser immédiatement une position éloignée de la station ;
- ne jamais accrocher artificiellement une position hors réseau à une piste ;
- refuser les points privés, interdits, en travaux ou abandonnés ;
- vérifier que chaque coordonnée du tracé retourné reste dans la zone autorisée ;
- en cas de GPS imprécis (seuil actuel : 150 m), de graphe absent ou de réseau trop incomplet, demander une nouvelle position ou refuser le calcul ;
- en mode hors ligne, utiliser uniquement le graphe local disponible ; ne jamais dessiner une ligne droite de remplacement.

**État actuel V2.5-dev :** la limite automatique est implémentée (`src/lib/boundary.ts`). Configuration par station : `boundary` (stratégie, marges, version de géométrie) et `bbox` (zone de recherche du cœur).

## 5. Hors ligne — choix validé : domaine et données essentielles

### 5.1 Contenu du paquet essentiel

- shell PWA (HTML, JS, CSS, polices, icônes et ressources locales nécessaires) ;
- données normalisées et données OSM nécessaires au domaine ;
- pistes, remontées, gares, POI et réseau piéton disponible ;
- configuration de la station et limites géographiques ;
- inventaire versionné du paquet, horodatage, nombre d'objets et taille estimée.

Les données météo en direct et les états officiels non disponibles hors ligne doivent être présentés comme indisponibles ou comme dernière donnée connue avec son horodatage.

### 5.2 Téléchargement et fiabilité

Le téléchargement doit proposer :
- étapes/progression réelle, nombre d'objets, volume estimé et état final ;
- annulation immédiate ;
- reprise sans recommencer les éléments déjà vérifiés ;
- contrôle de stockage disponible ;
- vérification après écriture et inventaire lisible ;
- gestion des erreurs partielles et diagnostic précis ;
- mise à jour incrémentale/versionnée à terme.

### 5.3 Tuiles et licences

Ne jamais précharger massivement les serveurs publics OSM ni OpenSnowMap. Les tuiles de fond ne peuvent être incluses dans un paquet que si le fournisseur autorise explicitement le préchargement et le stockage hors ligne. À défaut, utiliser un fournisseur qui l'autorise ou auto-héberger/générer les tuiles à partir de données redistribuables.

Le cache des tuiles consultées pendant une navigation normale reste distinct du téléchargement hors ligne. L'interface doit expliquer cette différence : une carte peut conserver certaines tuiles déjà vues, sans garantir toute l'imagerie du domaine en mode avion.

**État actuel V2.4-dev :** paquet versionné par station (`offline-v3`), empreinte SHA-256 des données IndexedDB, inventaire et empreinte des ressources PWA, comparaison des URL et des contenus au contrôle final, espace disponible contrôlé, écriture IndexedDB annulable via `AbortSignal`. Les fonds détaillés non consultés ne sont toujours pas garantis hors ligne. Le paquet essentiel n’est pas un mode cartographique intégralement autonome.

## 6. Qualité, tests et critères d'acceptation

- tests unitaires des fonctions de géométrie, normalisation, statuts et navigation ;
- tests d'intégration des adaptateurs et caches ;
- tests de non-régression de toutes les stations ;
- tests navigateur desktop/mobile ;
- tests réseau lent, interruption, annulation et reprise ;
- fermeture complète, redémarrage en mode avion et vérification de chaque fonction annoncée ;
- comparaison des pistes et remontées avec les plans officiels ;
- test GPS à l'intérieur, en bordure et hors station (dont position très éloignée) ;
- test de chaque route : départ, destination et tracé dans la zone autorisée ;
- contrôle de licence, attribution et politique de téléchargement de chaque fournisseur.

Une fonctionnalité est « validée » uniquement lorsque les tests correspondants ont été exécutés et consignés. Les tests simulés ne remplacent pas les essais réels.

## 7. Critères d'ajout d'une station

Une nouvelle station doit pouvoir être activée en ajoutant : configuration station, zone de recherche et réglages de limite, adaptateurs disponibles et correspondances locales. Aucun changement dans les algorithmes centraux ne doit être nécessaire. Une suite de tests commune doit s'exécuter sur toutes les stations configurées.

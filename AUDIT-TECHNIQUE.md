# Slope UI — audit technique V2.4-dev

Date : 26 décembre 2026  
Base : archive source V2.3-dev inspectée et modifiée dans cette passe  
Station pilote : Ax 3 Domaines  
Statut : **corrections de code réalisées ; tests de régression réussis ; compilation et essais navigateur non certifiés**

## 1. Verdict

La V2.4-dev corrige plusieurs défauts concrets identifiés dans l'audit critique précédent : géorepérage polygonal générique, validation du tracé, précision GPS, contrôle de l'intégrité du paquet hors ligne, annulation IndexedDB, suppression du plafond POI et regroupement des POI, ajout de couches vectorielles outdoor. Un doublon de couche MapLibre `areas` a également été supprimé.

**La navigation interne d'Ax 3 Domaines est volontairement désactivée** tant que le polygone exact et sourcé de la zone autorisée n'est pas renseigné. Il serait dangereux de remplacer ce polygone par la bbox rectangulaire. La structure de configuration est prête (`navigationArea`), mais les coordonnées du périmètre n'ont pas été inventées.

**La V2.4-dev n'est pas déclarée prête à publier.** Les tests de logique passent, mais la compilation Vite complète, le rendu MapLibre dans un navigateur et les tests PWA/GPS sur appareil restent non exécutés.

## 2. Modifications réellement effectuées

### 2.1 Géométrie et navigation
- `src/lib/geo.ts` gère maintenant un polygone fermé, vérifie ses coordonnées, son aire et les auto-intersections, puis teste l'appartenance des points.
- `routeWithinArea()` vérifie chaque segment du tracé et les intersections avec la frontière. Un trajet qui traverse une encoche concave est refusé même si ses deux extrémités sont à l'intérieur.
- `Station.navigationArea` permet de définir un polygone par station.
- `App.tsx` refuse les itinéraires si le polygone n'existe pas, si le départ/la destination sont hors polygone ou si un point du tracé en sort.
- Valhalla : départ et arrivée du tracé doivent rejoindre les points demandés à moins de 250 m ; les ruptures géométriques anormales de plus de 5 km sont rejetées.
- GPS : précision absente, `NaN`, infinie, nulle ou négative rejetée ; précision supérieure à 150 m rejetée.

**Limite restante :** aucun polygone exact d'Ax n'est configuré. Le calcul d'itinéraire reste donc bloqué à Ax, ce qui est volontaire et plus sûr que l'ancien contrôle bbox.

### 2.2 Carte hybride outdoor
- Ajout d'une source vectorielle OpenFreeMap/OpenMapTiles.
- Couches vectorielles ajoutées : forêts, parcs, eau, cours d'eau, bâtiments et routes.
- Conservation de l'orthophoto IGN, du plan IGN, du hillshade, du terrain 3D et des couches métier.
- Suppression du doublon de l'identifiant de couche MapLibre `areas` (deux déclarations avec le même ID).
- La source OpenFreeMap est publique et sans clé selon sa documentation, mais ne fournit pas de garantie de disponibilité permanente. Une source de secours reste à prévoir.
- Les courbes de niveau vectorielles détaillées et le repli automatique en cas d'indisponibilité du fournisseur ne sont pas finalisés.

### 2.3 POI
- Suppression du `slice(0, 80)` qui supprimait arbitrairement les services au-delà du 80e.
- Tous les POI reçus restent dans la source GeoJSON.
- Clustering MapLibre aux niveaux de zoom éloignés ; toucher un cluster rapproche la carte vers ses éléments.
- Les points individuels restent sélectionnables à partir du zoom prévu.
- Le rendu réel et les performances sur un téléphone doivent encore être vérifiés.

### 2.4 Paquet hors ligne
- Nouvelle clé distincte `stationId:offline-v3`, afin que l'actualisation du cache normal `stationId:v2` ne remplace pas silencieusement le paquet préparé.
- Manifeste versionné, attaché à l'identifiant de station et à la date des données.
- Empreinte SHA-256 des données sérialisées et vérification après écriture IndexedDB.
- Inventaire des ressources précachées : URL, code HTTP, taille et empreinte SHA-256 du contenu ; vérification au contrôle final et au redémarrage.
- Contrôle du quota disponible avant écriture.
- `writeCache()` accepte désormais un `AbortSignal` et annule la transaction IndexedDB en cours lorsque possible.
- Annulation de préparation et changement de station interrompent le travail en cours.
- Les fonds non consultés ne sont toujours pas téléchargés. Le paquet n'est pas une carte intégralement autonome en mode avion.

### 2.5 Tests et maintenance
- 42 tests de régression passent, dont de nouveaux cas sur polygone concave, polygone auto-intersecté, précision GPS non exploitable, inventaire hors ligne et clustering.
- Vérification syntaxique TypeScript des 15 fichiers TS/TSX : zéro diagnostic de transpilation.
- Vérification statique des identifiants de couche : aucun doublon après correction.
- Les tests actuels restent principalement des tests métier et des assertions statiques ; ils ne remplacent pas un test de navigateur.

## 3. Fichiers modifiés

| Fichier | Modification |
|---|---|
| `src/lib/geo.ts` | Géométrie polygonale, validation et contrôle de segment |
| `src/lib/stations.ts` | Configuration facultative `navigationArea` |
| `src/lib/navigation.ts` | Contrôle de précision GPS et validation du tracé Valhalla |
| `src/lib/overpass.ts` | Annulation transactionnelle de `writeCache`, erreurs de sauvegarde remontées |
| `src/App.tsx` | Navigation fail-closed, paquet hors ligne V3, empreintes et annulation |
| `src/components/MapView.tsx` | Fond vectoriel outdoor, clustering POI, retrait du plafond, suppression du doublon `areas` |
| `test/regression.cjs` | 42 tests, cas géographiques/GPS/hors ligne/carte mis à jour |
| `test/MANUEL-UI.md` | Scénarios de validation manuelle actualisés |
| `CAHIER-DES-CHARGES-MOTEUR.md` | État technique mis à jour |
| `README.md` | Version, limites et installation |
| `package.json` | Version `2.5.0-dev` |

Aucun jeu de données utilisateur ou contenu de station n'a été modifié.

## 4. Résultats de tests

| Contrôle | Résultat |
|---|---|
| `node --test test/regression.cjs` | **42 réussis, 0 échec** |
| Transpilation syntaxique TS/TSX (15 fichiers) | **0 diagnostic** |
| Identifiants de couches MapLibre | **aucun doublon détecté** |
| `npm ci --ignore-scripts --no-audit --no-fund --offline` | **échec environnement** : `zustand@5.1.1` absent du cache npm (`ENOTCACHED`) |
| `tsc --noEmit` | non réalisable : `vite/client` absent (`TS2688`) tant que les dépendances ne sont pas installées |
| `npm run build` | non validé, dépendances non installées |
| Tests Chromium / Safari / iPhone | non exécutés |
| Test réseau réel OpenFreeMap / IGN / relief | non exécuté dans le navigateur |
| Service worker, fermeture puis redémarrage en mode avion | non exécutés |
| GPS réel | non exécuté |
| Navigation réelle à Ax | bloquée volontairement en attente du polygone officiel |

L'accès réseau au registre npm n'a pas été disponible depuis l'environnement de travail. Aucun résultat de compilation n'est donc revendiqué.

## 5. Anomalies restantes / points bloquants

| ID | Sujet | État V2.4-dev |
|---|---|---|
| PA-037 | Polygone exact de station | **Bloquant navigation Ax** : configuration générique ajoutée, polygone Ax vérifié manquant |
| PA-038 | Autorisation de préchargement des fonds | Pas de préchargement massif ; choix d'un fournisseur offline autorisé toujours requis |
| PA-039 | Compilation et tests E2E | **Bloquant publication** : build et navigateur non validés |
| PA-040 | Moteur générique multi-stations | Cahier des charges et configuration en place, adaptateurs multi-stations non finalisés |
| PA-041 | Carte intégralement autonome hors ligne | Non résolu : tuiles non consultées exclues |
| PA-042 | Fond vectoriel outdoor | **Partiellement corrigé** : couches vectorielles OSM intégrées ; courbes de niveau et fournisseur de secours manquants |
| PA-043 | Préparation hors ligne | **Corrigé au niveau du code** : le paquet V3 réutilise les données déjà chargées, mais ne télécharge pas de nouveaux fonds |
| PA-044 | Intégrité hors ligne | **Corrigé au niveau du code** : version, station, SHA-256 des données et inventaire PWA |
| PA-045 | Annulation hors ligne | **Corrigé au niveau du code** : AbortSignal transmis à la transaction IndexedDB |
| PA-046 | Plafond POI arbitraire | **Corrigé** : plafond retiré et clustering ajouté |
| PA-047 | Précision GPS invalide | **Corrigé** : précision non finie ou non positive refusée |
| PA-048 | Itinéraire hors zone | **Corrigé au niveau du moteur** : polygone requis et géométrie complète vérifiée ; Ax reste bloqué sans polygone configuré |
| PA-049 | Tests statiques insuffisants | **Partiellement corrigé** : cas supplémentaires ; tests E2E navigateur encore nécessaires |

## 6. Étapes nécessaires avant publication

1. Obtenir et vérifier la limite géographique de navigation d'Ax (données officielles ou géométrie OSM identifiée, datée et auditée), puis la renseigner dans `navigationArea`.
2. Installer les dépendances sur un environnement avec accès npm, exécuter `npm ci`, `npm run build` et corriger tous les diagnostics.
3. Lancer l'application dans Chromium et Safari/iPhone ; tester les clusters, les interactions, le changement de station et les erreurs réseau.
4. Préparer le paquet hors ligne, fermer l'application, passer en mode avion, redémarrer et vérifier les ressources et données réellement utilisables.
5. Tester le GPS et les itinéraires sur le terrain, uniquement après validation du polygone.
6. Choisir une source vectorielle et un fournisseur de tuiles hors ligne avec conditions d'utilisation compatibles ; prévoir un repli si OpenFreeMap est indisponible.

## 7. Références

- OpenFreeMap, guide officiel d'intégration MapLibre : https://openfreemap.org/quick_start/
- OpenFreeMap, description du service public : https://openfreemap.org/
- OpenMapTiles, schéma des couches vectorielles : https://openmaptiles.org/schema/
- OpenStreetMap, attribution et licence : https://www.openstreetmap.org/copyright

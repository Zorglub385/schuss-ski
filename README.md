# Slope UI V3.0-dev — Ax 3 Domaines

Application web cartographique et d'audit des domaines skiables. Ax 3 Domaines est la station pilote ; chaque station est un fichier de `src/stations/` (voir [`src/stations/README.md`](./src/stations/README.md)).

## Cahier des charges du moteur

Voir [`CAHIER-DES-CHARGES-MOTEUR.md`](./CAHIER-DES-CHARGES-MOTEUR.md) : cartographie hybride réaliste et paquet hors ligne domaine + données essentielles.

## Installation locale

Prérequis : Node.js compatible avec Vite 8 et npm.

```bash
npm ci
npm test
npm run build
npm run preview
```

Pour le développement :

```bash
npm run dev
```

La géolocalisation et le mode hors ligne nécessitent un contexte sécurisé (HTTPS ou localhost).

## Vérification

- 56 tests de régression passent ; `npm run build` réussit après `npm ci`.
- Essai Chromium avec données simulées (téléphone et bureau) : limite, itinéraire local, paquet hors ligne, groupes de points, migration des données.
- Non vérifiés : données OSM réelles, fonds IGN/OpenFreeMap, Safari/iPhone, mode avion et GPS sur le terrain.
- La navigation est bornée par la limite automatique (`src/lib/boundary.ts`) : enveloppe de la station + marge. Ce n’est ni la frontière officielle du domaine, ni une garantie que le terrain est praticable.
- Lire `RAPPORT-CORRECTIONS-V3.0-dev.md` et `test/MANUEL-UI.md` avant toute publication. `AUDIT-TECHNIQUE.md` décrit l’état antérieur (V2.4).

## Données et limites

- OpenStreetMap fournit les objets cartographiques et le réseau piéton, pas les états officiels d'exploitation.
- Open-Meteo fournit une estimation météorologique, pas les mesures des capteurs de la station.
- Les statuts inconnus restent inconnus ; ils ne sont pas assimilés à « ouvert ».
- La disponibilité d’un service dépend de sa présence et de sa qualité de description dans OpenStreetMap.
- Le fond outdoor vectoriel utilise OpenFreeMap / OpenMapTiles ; c’est un service public sans garantie de disponibilité permanente. Prévoir un fournisseur ou un hébergement de secours avant une exploitation critique.

## Licence des données

Les données OpenStreetMap sont soumises à l'ODbL et nécessitent l'attribution appropriée. Les fonds IGN et les tuiles d'altitude ont leurs propres conditions d'utilisation : vérifier les conditions des fournisseurs avant un déploiement public à grande échelle. Le téléchargement hors ligne ne précharge pas les tuiles tierces non autorisées ; les fonds déjà consultés peuvent rester en cache.

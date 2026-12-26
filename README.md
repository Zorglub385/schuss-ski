# Slope UI

Le GPS des pistes des Pyrénées : carte 3D, itinéraires à ski et à pied, partage de positions et mode hors ligne, dans une application web installable (PWA).

## Fonctions

- **43 stations** françaises, andorranes et espagnoles, avec recherche, favoris et tri par distance.
- **Itinéraires** entre deux lieux quelconques (piste, remontée, service, point touché sur la carte, position GPS), avec les moments où déchausser.
- **Partage** d'un point, d'une position, d'un itinéraire ou d'une station par lien.
- **Hors ligne** : téléchargement par station et gestionnaire des données enregistrées.
- Audit du domaine, pentes réelles, météo, services (restaurants, toilettes, secours…).

## Démarrer

Node 22 ou plus récent.

```bash
npm ci
npm run dev      # développement
npm test         # tests
npm run build    # production dans dist/
```

La géolocalisation et le mode hors ligne demandent HTTPS (ou `localhost`).

## Déploiement (Vercel)

Le fichier `vercel.json` suffit : importer le dépôt, c'est tout. L'aperçu des liens (WhatsApp, etc.) utilise l'adresse de production fournie par Vercel (`VERCEL_PROJECT_PRODUCTION_URL`). Sur un autre hébergeur, définir `SITE_URL=https://votre-domaine` au moment de la construction.

## Installer sur téléphone

- iPhone : Safari, Partager, « Sur l'écran d'accueil ».
- Android : Chrome, menu, « Installer l'application ».

## Organisation

| Dossier | Contenu |
| --- | --- |
| `src/stations/` | un fichier JSON par station ([format](src/stations/README.md)) |
| `src/lib/` | moteur : collecte OSM, analyse, itinéraires, limite, hors ligne, liens |
| `src/components/` | carte, itinéraire, sélecteur de station, fiches, réglages |
| `test/` | tests de non-régression |

## Ajouter une station

Créer `src/stations/<id>.json` avec `id`, `name`, `country`, `bbox` et `center`. Aucun code à modifier.

## Limites connues

- Les données viennent d'OpenStreetMap : une piste absente ou mal dessinée là-bas le sera ici.
- Les emprises des stations (`verified: false`) sont approximatives et restent à contrôler avec les données réelles.
- L'ouverture des pistes et remontées n'est pas connue en temps réel. Les itinéraires sont indicatifs : suivez le balisage. Secours : **112**.

## Données et licence

Code sous licence MIT. Données © contributeurs OpenStreetMap (ODbL), fonds IGN Géoplateforme et OpenFreeMap, relief Terrain Tiles, météo Open-Meteo, itinéraires piétons Valhalla.

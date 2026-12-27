<div align="center">

<img src="public/schuss.svg" width="96" alt="">

# Schuss

**Le GPS des pistes des Pyrénées.** Gratuit, sans compte, sans store, sans pub, et même sans réseau.

### [➜ schuss-ski.vercel.app](https://schuss-ski.vercel.app)

[![Licence MIT](https://img.shields.io/badge/licence-MIT-38bdf8)](LICENSE)
[![Données des stations](https://github.com/Zorglub385/schuss-ski/actions/workflows/data.yml/badge.svg)](https://github.com/Zorglub385/schuss-ski/actions/workflows/data.yml)
[![Tests](https://github.com/Zorglub385/schuss-ski/actions/workflows/ci.yml/badge.svg)](https://github.com/Zorglub385/schuss-ski/actions/workflows/ci.yml)
![PWA](https://img.shields.io/badge/PWA-installable-0f172a)

<img src="public/captures/carte.png" width="240" alt="Carte du domaine"> <img src="public/captures/itineraire.png" width="240" alt="Itinéraire à ski">

</div>

## Ce que ça fait

- 🧭 **Vous emmène** d'un point à un autre, à ski ou à pied, et dit quand déchausser.
- 🗺️ **43 stations** en France, en Andorre et en Espagne.
- 📍 **Partage** un point de rendez-vous ou votre position par lien.
- 📴 **Marche sans réseau** une fois la station téléchargée.
- 🆘 **Bouton SOS** : appel au 112 et vos coordonnées.
- 🍽️ **L'utile sur la carte** : secours, toilettes, restaurants ; le reste à la demande.

## Installer sur son téléphone

| iPhone | Android |
| --- | --- |
| Ouvrir le site dans Safari → **Partager** → **Sur l'écran d'accueil** | Ouvrir le site dans Chrome → **Installer l'application** |

## Une question ? Une erreur ?

[Poser une question](https://github.com/Zorglub385/schuss-ski/issues/new?template=question.yml) · [Signaler une station](https://github.com/Zorglub385/schuss-ski/issues/new?template=station.yml) · [Proposer une idée](https://github.com/Zorglub385/schuss-ski/issues/new?template=idee.yml)

## Pour les développeurs

Node 22 ou plus récent.

```bash
npm ci
npm run dev      # développement
npm test         # tests
npm run build    # production dans dist/
```

| Dossier | Contenu |
| --- | --- |
| `src/stations/` | un fichier JSON par station ([format](src/stations/README.md)) |
| `src/lib/` | moteur : analyse, itinéraires, limite, hors ligne, liens |
| `src/components/` | interface |
| `scripts/` | robot qui prépare les données |
| `public/data/` | données des stations, générées automatiquement |

**Données :** chaque lundi, GitHub Actions télécharge OpenStreetMap pour toutes les stations et publie les fichiers avec l'application. Elle n'interroge OpenStreetMap en direct qu'en secours.

**Ajouter une station :** créer `src/stations/<id>.json` avec `id`, `name`, `country`, `bbox` et `center`. Le robot fait le reste.

**Déploiement :** Vercel, sans configuration. Voir [CONTRIBUTING](CONTRIBUTING.md) pour participer.

## Limites

Les données viennent d'OpenStreetMap : ce qui y manque manque ici. L'ouverture des pistes n'est pas connue en temps réel. Les itinéraires sont indicatifs, le balisage et les pisteurs priment. En cas d'urgence : **112**.

## Licence

Code sous [licence MIT](LICENSE). Données © contributeurs OpenStreetMap (ODbL), fonds IGN et OpenFreeMap, relief Terrain Tiles, météo Open-Meteo, itinéraires piétons Valhalla.

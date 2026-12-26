# Rapport de corrections — Slope UI V2.5-dev

Date : 26 décembre 2026

## Bugs de la V2.4 corrigés

1. `npm run build` échouait (erreurs TypeScript dans `MapView.tsx`).
2. Toucher un groupe de points ne zoomait pas (ancienne forme d'appel de `getClusterExpansionZoom`).
3. `npm test` échouait sur une installation propre : TypeScript 7 n'expose plus l'API utilisée par les tests (`typescript-api`, TypeScript 5.9, ajouté).
4. Compteur des groupes : police `Open Sans Bold` remplacée par `Noto Sans Bold`, la famille servie par OpenFreeMap (à confirmer en réseau réel).
5. Les aplats vectoriels (forêts à 62 %) masquaient l'orthophoto : fortement allégés en mode hybride.
6. Le contrôle polygonal recalculait la validité (O(n²)) pour chaque point : résultat mémorisé. Les croisements de très petits segments n'étaient pas détectés.
7. L'itinéraire local traçait des lignes droites entre la position et le chemin : elles sont remplacées par une indication de distance.
8. Les tuiles vectorielles OpenFreeMap n'étaient pas mises en cache après consultation.

## Limite automatique

- Cœur : pistes et remontées actives touchant la zone de recherche `bbox`.
- Services à moins de 500 m du cœur inclus dans l'emprise.
- Enveloppe convexe + marge en mètres : `1500 × √(étendue / 8 km)`, bornée à 1 000–3 000 m, arrondie à 50 m.
- Utilisée pour le masque et le cadrage de la carte, le filtrage des objets, le paquet hors ligne et le contrôle des itinéraires.
- La collecte OSM couvre la zone de recherche élargie de 3 000 m.

L'enveloppe est convexe : elle remplit les creux du domaine. La marge sert à retrouver son chemin, pas à déclarer le terrain praticable. MapLibre ne borne la caméra que par un rectangle, plus large que le contour.

## Renommage

PisteAudit / SkiTruth → Slope UI. Nouveau logo `public/slope-ui.svg` et icônes PNG régénérées. Les données locales de l'ancienne base `pisteaudit` sont copiées vers `slope-ui` (seule mention restante de l'ancien nom).

## Vérifications

- 49 tests de régression réussis ; build réussi.
- Chromium, téléphone et bureau, **données simulées** : limite, masque, itinéraire local, préparation hors ligne, clic sur un groupe, migration.

## Non vérifié

Données OSM réelles (taille et forme du contour d'Ax), fonds cartographiques, Valhalla en ligne, Safari/iPhone, redémarrage en mode avion, GPS sur le terrain. Seule Ax est configurée.

# Ajouter une station

Créer `src/stations/<id>.json`, puis reconstruire (`npm run build`). Aucun code à modifier.

Minimum :

```json
{
  "id": "ma-station",
  "name": "Ma station",
  "bbox": [42.75, 0.40, 42.82, 0.49]
}
```

`bbox` = sud, ouest, nord, est : un rectangle qui contient les pistes et remontées (les stations voisines sont écartées automatiquement si elles sont séparées de plus de 700 m). Pistes, remontées, services et limite sont ensuite calculés depuis OpenStreetMap.

Facultatif : `center`, `country` (FR, AD, ES), `nordic`, `clusterGapMeters`, `weatherAltitude`, `boundary` (marges en mètres), `links` (`bulletin`, `webcams`, `observations`), `marketing`, `lifts`, `sources` (exemple complet : `ax.json`).

**Contrôle :** `npm run check` (ou `npm run check -- <id>`) vérifie les données. Ajouter `"expected": { "pistes": 80, "lifts": 18 }` avec les chiffres du plan officiel pour que le robot signale un écart. `linkedWith` indique les stations reliées.

Laisser `verified` à `false` tant que le contour n'a pas été contrôlé à l'écran avec les données réelles. `npm test` vérifie tous les fichiers.

# Rapport de corrections — Slope UI V2.4-dev

Date : 26 décembre 2026

## Résultat

La V2.3-dev a été modifiée sur les anomalies prioritaires PA-037 et PA-042 à PA-049. La livraison comprend le code source complet, les tests adaptés, le cahier des charges et le rapport d'audit technique.

## Corrigé

- Ajout d'un vrai moteur de contrôle de polygone : coordonnées, fermeture, aire, auto-intersections, points et segments. Les segments qui traversent l'extérieur d'un polygone concave sont refusés.
- Ajout du champ `navigationArea` par station et refus de navigation si le périmètre validé manque.
- Validation du début et de la fin des itinéraires Valhalla, plus contrôle des ruptures géométriques.
- Rejet des précisions GPS `NaN`, infinies, nulles et négatives ; rejet maintenu au-delà de 150 m.
- Ajout de couches vectorielles outdoor OpenFreeMap/OpenMapTiles : forêts, parcs, eau, cours d'eau, bâtiments et routes.
- Retrait du plafond arbitraire de 80 POI et ajout du clustering.
- Suppression d'une déclaration de couche MapLibre `areas` en double.
- Paquet hors ligne versionné `offline-v3`, empreinte SHA-256 des données, empreinte du contenu des ressources PWA, inventaire d'URL, contrôle final, espace disponible et annulation IndexedDB via AbortSignal.

## Limites importantes

- Le polygone exact d'Ax n'a pas été inventé : il n'est pas renseigné. La navigation interne à Ax est donc désactivée tant que la limite n'est pas vérifiée et configurée. La bbox rectangulaire ne permet pas de délimiter le domaine exact.
- Le fond vectoriel est branché à OpenFreeMap, mais aucun test navigateur en réseau réel n'a pu être exécuté. Le service public n'a pas de garantie de disponibilité permanente ; un repli reste à faire.
- Le paquet hors ligne conserve les données essentielles et les ressources PWA. Il ne précharge pas les tuiles non consultées : l'application n'est pas une carte complète autonome en mode avion.
- Compilation Vite non validée : dépendances npm absentes de l'environnement (`zustand@5.1.1` non caché, erreur TS2688 `vite/client`).

## Vérifications réellement effectuées

- `node --test test/regression.cjs` : **42 tests réussis, 0 échec**.
- Transpilation syntaxique des 15 fichiers TS/TSX : **0 diagnostic**.
- Identifiants de couches MapLibre : **aucun doublon** détecté.
- Pas de test E2E, pas de test GPS réel, pas de test mode avion, pas de build déclaré réussi.

## Fichiers importants

- `AUDIT-TECHNIQUE.md` : état détaillé, résultats et anomalies restantes.
- `CAHIER-DES-CHARGES-MOTEUR.md` : architecture et exigences du moteur.
- `test/MANUEL-UI.md` : campagne de tests manuels à réaliser avant publication.

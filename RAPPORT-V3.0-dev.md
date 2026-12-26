# Slope UI V3.0-dev — 26 décembre 2026

## Nouveautés
- Itinéraire à ski : descentes, remontées, liaisons et chemins ; difficulté maximale ; consignes de déchaussage et rechaussage ; départ GPS ou « Partir d'ici ».
- Une station = un fichier JSON. Ax, Peyragudes, Piau-Engaly et Guzet.
- Fond « Hiver » par défaut (relief blanc, ombrage, forêts, eau, bâtiments, routes). La photo aérienne (été) et le plan IGN restent disponibles.
- Hors ligne : paquet réduit à l'essentiel ; audit, âge et débit des remontées masqués.
- Secours : appel du 112 et coordonnées de la position.

## Règles de l'itinéraire
- Pistes dans le sens de la descente ; hors-piste (freeride), pistes et remontées fermées exclus.
- Télécabines et téléphériques dans les deux sens sauf `oneway=yes` ; autres remontées en montée.
- Raccords aux extrémités des tracés : 80 m (120 m aux remontées). Jusqu'à 30 m on reste chaussé, au-delà on déchausse.
- Attente supposée de 3 min par remontée ; vitesses indicatives.

## Limites
- Essais sur des données simulées seulement. Peyragudes, Piau et Guzet : rectangles estimés d'après les coordonnées Wikipédia, à contrôler.
- L'état de la neige, l'ouverture du jour et les horaires de fermeture des remontées ne sont pas connus.
- Une erreur de tracé dans OpenStreetMap donne une erreur d'itinéraire.
- Rendu des fonds de carte non vérifié en réseau réel.

## Pistes d'évolution
- Heure de dernière remontée et « retour avant fermeture ».
- Bulletin avalanche de Météo-France (données publiques).
- OpenSkiData (openskidata.org, licence ODbL) pour préparer les fichiers de nouvelles stations.
- Ouvertures du jour via une source autorisée (API Pyrénéige, sur demande).

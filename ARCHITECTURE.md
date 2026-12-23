# Architecture
Le proxy Node stdio délègue les outils historiques au processus enfant upstream. Les extensions isolent les profils, les archives ZIP/XML et les résultats de chaque tranchage. Les handlers sont indépendants du transport. Aucun accès machine implicite. Les données privées restent hors du dépôt.

## Flux de données

Le serveur extensions/server.mjs agrège tools/list et route tools/call. Les appels locaux utilisent des fonctions séparées de la sérialisation MCP. Le registre pourra être réutilisé avec un autre transport.

Le moteur résout les profils par fournisseur. Le générateur 3MF associe géométries, relations, paramètres du projet, instances et événements natifs. Le slicer utilise un répertoire neuf par appel. Le lecteur de trajectoires sépare modèle, supports, voyages et amorçage. Les extensions de profils natifs ciblent uniquement le dossier utilisateur. La mémoire upstream reste sous le contrôle du processus original.

Les secrets LAN sont lus depuis l’environnement uniquement. Les commandes de machine sont simulées. Les clients doivent limiter les appels aux fichiers de confiance.

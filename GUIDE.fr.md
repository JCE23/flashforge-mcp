# FlashForge MCP pour Windows

Utiliser la branche dev. Node 22 ou plus récent, npm et Flash Studio Desktop sont requis. Dans PowerShell, depuis le clone, lancer les commandes suivantes.

```powershell
npm.cmd test
.\extensions\install.ps1 -Integration
```

Le script installe les dépendances verrouillées et affiche les configurations adaptées au chemin local. Il ne modifie aucun client. Pour Codex CLI et Desktop, ajouter le bloc suivant à la configuration TOML et redémarrer le client.

```toml
[mcp_servers.flashforge]
command = 'C:\Program Files\nodejs\node.exe'
args = ['--max-old-space-size=6144', 'E:\CNC\flashforge-mcp\extensions\server.mjs']
startup_timeout_sec = 30
tool_timeout_sec = 1000
```

Pour les clients acceptant mcpServers, dont les intégrations Jarvis ou Nexus à vérifier sur place, utiliser le JSON émis ou renseigner les mêmes champs command et args en mode stdio. Ne pas enregistrer simultanément le serveur original sous les mêmes noms. Le lancement direct reste possible avec `node --max-old-space-size=6144 extensions/server.mjs`.

Seuls les fichiers de confiance doivent être ouverts. Les tranchages bloquent le traitement des autres appels d’extension pendant leur exécution. Les sorties temporaires sont sous %TEMP%. Fournir des chemins absolus pour conserver les projets. Ne jamais considérer un fichier de simulation comme autorisé à imprimer.

## Référence MCP

Les huit outils d’origine restent accessibles tels quels. Voir [le guide original](README.fr.md) pour leurs paramètres. Utiliser flash_profiles pour les profils, flash_printer pour les spécifications, flash_analyze pour les surplombs, flash_pack pour le placement, flash_slice pour les tranchages historiques, flash_info pour le contrôle, flash_advise pour les conseils et flash_memory pour les préférences et retours. Le traitement historique peut aplatir un projet ou résoudre un mauvais diamètre. Pour un projet multicolore, utiliser flash_project_slice et vérifier chaque dépôt.

### Réglages

role accepte machine, process ou filament. name désigne le fichier sans extension. Les valeurs sont généralement des chaînes, avec le signe % si présent dans le profil. Les tableaux gardent leur longueur.

| Outil | Entrée et résultat |
|---|---|
| flash_settings_catalogue | role et query facultatif. Clés observées dans les profils Flashforge du rôle avec un exemple. |
| flash_settings_list | Clés du profil hérité choisi. |
| flash_settings_search, flash_settings_get | Filtre query sur la clé. Retourne la valeur héritée et celle après application de current. |
| flash_settings_set | Fusionne current et values. Transmettre le résultat comme settings lors de la création ou édition. |
| flash_settings_validate | Contrôle values sur le profil. Validation partielle des types, tableaux, bornes et énumérations. |
| flash_settings_diff | Compare deux dictionnaires current et values. |
| flash_settings_save, flash_settings_load | Enregistre ou relit une configuration locale par id. |
| flash_settings_verify | Compare values aux commentaires du G-code file. Une valeur absente reste non vérifiée. |

### Projets

| Outil | Utilisation |
|---|---|
| flash_project_create | file STL binaire ou ASCII, OBJ simple ou projet 3MF éditable à copier. out doit être inédit. colors contient 1 à 4 codes HEX. filaments accepte par couleur un objet name et values issu d’un profil compatible. |
| flash_project_read | file 3MF. Retourne entrées ZIP, réglages, XML des objets et événements. |
| flash_project_edit | file et out. source ajoute un STL ou OBJ. id cible un objet, part une partie, head une tête 1 à 4, plate un plateau, objectSettings les paramètres locaux et settings les réglages globaux. |
| flash_project_remove | file et id. Supprime un objet à instance unique et produit une nouvelle archive. |
| flash_project_slice | file 3MF. Renvoie les chemins de G-code du moteur réel, sans conversion de secours. |
| flash_project_open | file 3MF. Lance Flash Studio et renvoie le PID. |

La matrice transform remplace la transformation d’instance. Les neuf premiers nombres représentent la rotation et l’échelle selon 3MF, les trois derniers la translation en mm. Exemple de rotation de 90° autour de Z et translation vers le centre du plateau : `[0,1,0,-1,0,0,0,0,1,128,128,0]`. Vérifier les collisions après modification. Un original édité est copié dans un répertoire temporaire, son chemin est renvoyé dans backup. Les anciennes données de tranchage sont retirées.

### HueForge

Les outils flash_hueforge_parse, flash_hueforge_plan et flash_hueforge_preview rendent les intervalles de couleurs et leurs hauteurs. Fournir text en français ou anglais et labels dans l’ordre des têtes, ou start et swaps. Chaque changement contient la couche, la tête, puis éventuellement la hauteur attendue. La première couche porte le numéro 1. En cas d’ambiguïté utiliser les valeurs structurées.

Exemple pour flash_hueforge_create, en remplaçant les chemins par ceux du modèle et de la sortie.

```json
{
  "file": "E:/modeles/relief.stl",
  "out": "E:/modeles/relief-C5P.3mf",
  "first": 0.16, "height": 0.08,
  "labels": ["Jade Blanc", "Rouge", "Jaune", "Noir"],
  "start": 4,
  "swaps": [[8,1,0.72],[13,2,1.12],[24,3,2],[29,4,2.4]]
}
```

Les couleurs par défaut sont illustratives. Les profils par défaut sont Generic PLA @FF C5P. La pièce est centrée avec un décalage de 30 mm vers la gauche pour la tour. Fournir transform pour un autre placement. Vérifier la place disponible avant utilisation.

Passer le projet à flash_project_slice. Utiliser ensuite flash_hueforge_verify avec la même séquence et file pointant sur le G-code. En cas de divergence, ouvrir le projet, sélectionner manuellement le filament prévu au début de chaque plage dans l’aperçu, retrancher et revérifier. Ne pas ajouter de commande T manuellement.

### Aperçu, supports et comparaison

- flash_paths analyse file G-code et retourne les têtes utilisées par couche, les changements et les longueurs extrudées identifiées pour supports et tour.
- flash_preview retourne un PNG MCP. Fournir file G-code, layer facultatif dès 1, view parmi top, front, side, perspective, filter parmi model, travel, support, prime et colors dans l’ordre des têtes. La vue oblique est une projection parallèle. Les arcs sont approchés par des segments.
- flash_supports compare deux tranchages normal et tree pour file. interfaceHead requiert un projet multimatériau préconfiguré. La recommandation minimise les changements puis la longueur de filament des supports.
- flash_optimize tranche file pour chaque dictionnaire de variants, au maximum douze. priceKg permet de recalculer le coût estimé. Consulter differences pour les écarts de configuration. Le nombre de parois et le remplissage sont des indicateurs de structure, sans prédiction mécanique.

### Stockage et profils

- flash_materials et flash_history acceptent action list, get, save, export ou import. Utiliser id alphanumérique avec tiret ou soulignement et data pour enregistrer. L’import attend le dictionnaire exporté et refuse un identifiant existant. Les données se trouvent dans le sous-dossier extensions de FLASHFORGE_MCP_HOME ou de ~/.flashforge-mcp.
- Pour chaque bobine, conserver dans data les champs brand, reference, material, color, hex, td, diameter, density, temperatures, maxVolumetricSpeed, flowRatio, pressureAdvance, retraction, cooling, remainingGrams, dryingHistory, openedAt, head, prints, calibrations et source. Omettre les données inconnues. Utiliser base et settings pour les paramètres Flash Studio. L’action profile retourne un JSON dérivé et peut le sauvegarder via out. Aucune valeur constructeur n’est préremplie pour Elegoo Rapid PLA+, PolyLite PLA, Bambu PLA Basic, PETG ou TPU.
- flash_history complète flash_memory. Enregistrer par exemple matière, type de pièce, tête, paramètres, résultat, cause, correction et calibration. L’export JSON est le point d’intégration prévu avec Nexus.
- flash_native_profile agit sur le dossier utilisateur actif de Flash Studio. Fermer Flash Studio avant écriture. Utiliser action list ou get, puis create ou update avec role process ou filament, name et values. base est un profil système compatible. Exemple : `{"action":"create","role":"process","name":"Relief fin C5P","values":{"initial_layer_print_height":"0.16"}}`. Relancer Flash Studio. Pour restaurer un profil modifié, fermer l’application et recopier sa paire JSON et INFO depuis backup dans le dossier utilisateur du rôle. L’écriture est refusée si la synchronisation distante est active.

### Machine

flash_device consulte uniquement l’hôte configuré via FF_HOST, FF_SERIAL et FF_CODE dans l’environnement local. Les actions status, files, camera et events interrogent le LAN à la demande. Appeler events périodiquement pour les transitions de fin et d’erreur. Le flux caméra est lu sur 8080 et les informations sur 8898. Aucun scan réseau. Le protocole local HTTP demande un réseau de confiance.

flash_device_command simule exclusivement upload, start, pause, resume, cancel et light. Aucun transfert ni envoi de commande. Référence étudiée : [creator5-agent](https://github.com/smrht/creator5-agent).

### Synchronisation

Depuis dev propre, exécuter `./extensions/sync.ps1 -CheckOnly` pour vérifier la fusion. Sans cette option, le script avance main et dev en fast-forward après les tests et publie les branches ensemble. Les rapports Markdown et JSON sont dans le dossier temporaire. Une fusion conflictuelle reste dans un worktree de diagnostic. Corriger la divergence sans écraser les branches locales.

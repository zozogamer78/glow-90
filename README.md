# Glow up

Appli web installable sur iPhone : une routine quotidienne à cocher (matin, journée, soir, semaine, mois), avec suivi, courbes et photos.
Ce dépôt ne contient que le code. Le programme et les données sont dans un dépôt privé (`nuage.js`), lu avec une clé saisie par l'utilisateur et gardée dans son téléphone.

- Mémoire : `glow.*` dans localStorage et IndexedDB (deux copies), puis une copie en ligne. Chaque case porte sa valeur et son heure : la plus récente gagne, rien n'est effacé.
- Dépôt privé attendu : `contenu.json` (le programme), `suivi/<mois>.json`, `photos/`. Changer `contenu.json` suffit pour modifier le programme.
- Essayer sur le PC : `node outils/serveur.mjs chemin/vers/contenu.json` puis http://localhost:4174 (faux GitHub, aucune donnée envoyée)
- Tests : `npm test`
- Après une modification : augmenter `VERSION` dans `sw.js` (et lancer `sh outils/liste.sh` si un fichier est ajouté)
- Police des titres : Big Shoulders (licence libre, voir titre-licence.txt)

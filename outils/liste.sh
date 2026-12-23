#!/bin/sh
# Refait fichiers.js après un ajout de fichier. À lancer depuis le dossier de l'appli.
{ echo "// Liste des fichiers gardés hors ligne (fabriquée par outils/liste.sh)"; echo "const FICHIERS = ["
for f in ./ index.html style.css app.js logic.js nuage.js titre.ttf manifest.webmanifest img/*; do echo "  '$f',"; done; echo "];"; } > fichiers.js

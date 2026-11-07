#!/bin/sh
# Publie l'application web sur le serveur. À lancer depuis n'importe quel dossier du dépôt :
#   sh deploy/deploy.sh <hôte-ssh>
set -eu

HOST="${1:?Usage : sh deploy/deploy.sh <hôte-ssh>}"
cd "$(dirname "$0")/.."

tar -cf - \
  index.html web \
  extension/popup.css extension/popup.js extension/shared.js extension/api-key.js extension/groq.js \
  -C deploy docker-compose.yml nginx.conf \
| ssh "$HOST" '
    set -eu
    mkdir -p ~/lingua/site
    cd ~/lingua
    rm -rf incoming && mkdir incoming
    tar -xf - -C incoming
    mv incoming/docker-compose.yml incoming/nginx.conf .
    # Le dossier site/ est monté dans le conteneur : on remplace son contenu, pas le dossier
    find site -mindepth 1 -delete
    mv incoming/* site/
    rmdir incoming
    docker compose up -d --force-recreate
  '

#!/usr/bin/env bash
set -euo pipefail
#Needs to be run as sudo

# Service compose du serveur : server, ou sandbox_server lancé depuis /opt/sandbox (cf. ansible/tasks/sandbox_deploy.yml).
readonly SERVICE="${1:-server}"
readonly LOG_DIR="/var/log/data-jobs"
# Nom de journal de la prod inchangé.
if [ "$SERVICE" = server ]; then readonly LOG_PREFIX=run-migrations; else readonly LOG_PREFIX="run-migrations_${SERVICE}"; fi
readonly LOG_FILEPATH="${LOG_DIR}/${LOG_PREFIX}_$(date +'%Y-%m-%d_%H%M%S').log"

if [ ! -d "$LOG_DIR" ]; then
    sudo mkdir -p "$LOG_DIR"
    sudo chown $(whoami):$(whoami) "$LOG_DIR"
fi

run_migrations(){
    echo "Application des migrations ..."
    /opt/app/tools/docker-compose.sh run --rm --no-deps "$SERVICE" yarn cli migrations:up 2>&1 | tee "$LOG_FILEPATH"
} 

run_migrations

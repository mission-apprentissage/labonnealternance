#!/usr/bin/env bash
set -euo pipefail
#Needs to be run as sudo

# Service compose du serveur : server, ou sandbox_server pour la base sandbox.
readonly SERVICE="${1:-server}"
readonly LOG_DIR="/var/log/data-jobs"
readonly LOG_FILEPATH="${LOG_DIR}/run-migrations_${SERVICE}_$(date +'%Y-%m-%d_%H%M%S').log"

if [ ! -d "$LOG_DIR" ]; then
    sudo mkdir -p "$LOG_DIR"
    sudo chown $(whoami):$(whoami) "$LOG_DIR"
fi

run_migrations(){
    echo "Application des migrations ..."
    /opt/app/tools/docker-compose.sh run --rm --no-deps "$SERVICE" yarn cli migrations:up 2>&1 | tee "$LOG_FILEPATH"
} 

run_migrations

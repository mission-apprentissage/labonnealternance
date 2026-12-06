#!/usr/bin/env bash
set -euo pipefail
#Needs to be run as sudo

# Service compose du serveur : server, ou sandbox_server lancé depuis /opt/sandbox (cf. ansible/tasks/sandbox_deploy.yml).
readonly SERVICE="${1:-server}"

sync_indexes(){
    echo "Creation des indexes MongoDB"
    /opt/app/tools/docker-compose.sh run --rm --no-deps "$SERVICE" yarn cli indexes:recreate --queued
}

sync_indexes

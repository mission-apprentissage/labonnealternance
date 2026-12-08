#!/usr/bin/env bash
#
# Test du vhost sandbox (extra-conf.d/sandbox.conf.template) : API réservée aux IP de l'API Apprentissage, pages
# d'aperçu publiques, robots.txt en Disallow, tout le reste en 404, IP de la denylist en 403 partout, vhost de prod
# inchangé.
#
# Même stack et même image que run.sh (non lançables en même temps : port 18082). Divergences assumées avec la prod :
#   - le vhost écoute en HTTP sur le port du test, sans TLS ni certificat ;
#   - la liste d'IP autorisées est remplacée : une IP de documentation (passe « refusée »), puis 0.0.0.0/0 (passe
#     « autorisée »), le client du test arrivant par le réseau docker.
#
# Pour vérifier que le test n'est pas vacuous, chaque manipulation doit le faire échouer :
#   - retirer `deny all;` → passe refusée servie en 200
#   - remplacer `~*` par `~` dans la location /api → cas /API en 404
#   - retirer le bloc `if ($lba_denied)` → passe denylist servie en 200
#   - retirer le bloc `if ($lba_sandbox_preview_uri = 0)` → cas /api/v3/jobs/..%2F...%2Femploi servis en 200
#   - remettre `include includes/location_maintenance.conf;` → /system/page.html servi en 200
#   - retirer `limit_req zone=lba_fiche_recherche` → aucune 429 sur la rafale
#
# Volontairement écrit pour bash 3.2 (bash système de macOS).
#
# Usage : ./sandbox.sh   (nécessite Docker et curl)

set -uo pipefail
cd "$(dirname "$0")"

readonly BASE=http://127.0.0.1:18082
readonly ENV_INI=../../inventories/env.ini
readonly INFRA_RAW=https://raw.githubusercontent.com/mission-apprentissage/infra/main
readonly RP=../../files/configs/reverse_proxy

# "attendu|uri" : code HTTP, suivi de `:sandbox` ou `:api` quand le corps doit venir de cet amont.
readonly REFUSED_CASES=(
  "403|/api"
  "403|/api/v3/jobs"
  "403|/API/v3/jobs"
  "403|/Api/v2/application"
  "403|/api/v3/search?q=x"
  # URI brute hors /api, normalisée dedans par nginx.
  "403|/emploi/%2E%2E/api/v3/jobs"
  "403|/emploi/../api/v3/jobs"
  # URI brute dans /api, normalisée hors de /api par nginx : Fastify la route quand même dans /api.
  "404|/api/v3/jobs/..%2F..%2F..%2Femploi"
  "404|/API/v3/jobs/..%2F..%2F..%2Frecherche"
  "404|/%61pi/v3/jobs/..%2F..%2F..%2Femploi"
  "404|/"
  "404|/apix"
  "404|/v3/jobs"
  "404|/recherche-emploi"
  "404|/emplois"
  "404|/_next/static/chunks/a.js"
  "404|/bff/v1/search"
  "404|/metabase/"
  "404|/smtp/"
  "404|/system/page.html"
  "200:sandbox|/emploi/x/y"
  "200:sandbox|/emploi/offres_emploi_lba/123/titre-de-l-offre"
  "200:sandbox|/EMPLOI/x"
  "200:sandbox|/rdva"
  "200:sandbox|/rdva?cleMinistereEducatif=x"
  "200:sandbox|/recherche"
  "200:sandbox|/recherche/"
  "200:sandbox|/recherche?q=bac%2B2%2Fbac%2B3"
  "200:sandbox|/emploi/x/titre%2Fslash"
  "200|/robots.txt"
)

# Passe denylist : IP refusée partout, y compris sur les pages publiques.
readonly DENIED_CASES=(
  "403|/api/v3/jobs"
  "403|/emploi/x/y"
  "403|/robots.txt"
  "403|/"
)

readonly ALLOWED_CASES=(
  "200:sandbox|/api/v3/jobs"
  "200:sandbox|/API/v3/jobs"
  "200:sandbox|/api"
  "404|/"
)

fail() { echo "ECHEC : $*" >&2; exit 2; }

# Nom réel de l'inventaire : sa longueur compte pour server_names_hash_bucket_size (cf. server_name.conf.template).
domain=$(sed -n 's/^domain_name=//p' "$ENV_INI")
HOST=$(sed -n 's/^sandbox_dns_name=//p' "$ENV_INI" | sed "s/{{ domain_name }}/$domain/")
case $HOST in *"{"*|"") fail "sandbox_dns_name introuvable ou non rendu dans $ENV_INI" ;; esac
readonly HOST

# Liste d'IP du vhost et allowlist du rate limit du serveur sandbox (apiApprentissage.serverIps.sandbox) : même source.
ips_inventaire=$(sed -n 's/^sandbox_api_allowed_ips=//p' "$ENV_INI" | tr -d ' ' | tr ',' '\n' | sort | paste -sd, -)
ips_serveur=$(sed -nE 's/^[[:space:]]*sandbox: \[(.*)\],?$/\1/p' ../../../server/src/config.ts | tr -d ' "' | tr ',' '\n' | sort | paste -sd, -)
[ -n "$ips_inventaire" ] && [ "$ips_inventaire" = "$ips_serveur" ] \
  || fail "sandbox_api_allowed_ips ($ips_inventaire) différent de serverIps.sandbox de server/src/config.ts ($ips_serveur)"

BENCH_DIR=$(mktemp -d) || fail "mktemp"
export BENCH_DIR
cleanup() { docker compose down --remove-orphans >/dev/null 2>&1; rm -rf "$BENCH_DIR"; }
trap cleanup EXIT

version=$(curl -sf "$INFRA_RAW/.infra/inventories/env.ini" | sed -n 's/^reverse_proxy_version=//p')
[ -n "$version" ] || fail "reverse_proxy_version introuvable dans infra/.infra/inventories/env.ini"
export REVERSE_PROXY_IMAGE="lba-reverse-proxy-test:$version"

echo "Construction du reverse proxy $version depuis le repo infra..."
mkdir -p "$BENCH_DIR/src"
# Archive extraite en entier : un motif de membre exige --wildcards avec GNU tar, option que bsdtar (macOS) refuse.
curl -sfL "https://codeload.github.com/mission-apprentissage/infra/tar.gz/refs/tags/reverse_proxy%40$version" \
  | tar -xz -C "$BENCH_DIR/src" --strip-components=1 \
  || fail "téléchargement du tag reverse_proxy@$version"
docker build -q -t "$REVERSE_PROXY_IMAGE" "$BENCH_DIR/src/docker/reverse_proxy" >/dev/null || fail "build de l'image"

mkdir -p "$BENCH_DIR/locations" "$BENCH_DIR/extra-conf.d" "$BENCH_DIR/extra-includes" "$BENCH_DIR/log"
# Vhost de prod monté à côté : un Host autre que $HOST doit continuer d'y arriver.
sed -E '/\{[%{]/d' "$RP/extra-conf.d/denylist.conf.template" > "$BENCH_DIR/extra-conf.d/denylist.conf.template"
sed -E '/\{[%{]/d' "$RP/extra-conf.d/api-site.conf.template" > "$BENCH_DIR/extra-conf.d/api-site.conf.template"
# Plages privées retirées comme dans run.sh : le client du test arrive par le réseau docker.
sed -E -e '/\{[%{]/d' -e '/^[[:space:]]+(127|10|172|192)\.[0-9]/d' "$RP/extra-conf.d/rate-limit.conf.template" \
  > "$BENCH_DIR/extra-conf.d/rate-limit.conf.template"
cp "$RP/extra-conf.d/server_name.conf.template" "$BENCH_DIR/extra-conf.d/"
cp "$RP/locations/00_denylist.conf.template" "$RP/locations/10_api.conf.template" "$BENCH_DIR/locations/"

render_sandbox() { # $1=liste d'IP autorisées
  sed -E \
    -e '/^\{%/d' \
    -e "s/\{\{ sandbox_dns_name \}\}/$HOST/g" \
    -e "s#allow \{\{ ip \| trim \}\};#allow $1;#" \
    -e 's/include includes\/ssl\.conf;/listen 8080;/' \
    -e '/ssl_certificate/d' \
    "$RP/extra-conf.d/sandbox.conf.template" > "$BENCH_DIR/extra-conf.d/sandbox.conf.template" \
    || fail "rendu du vhost sandbox"
  grep -q "allow $1;" "$BENCH_DIR/extra-conf.d/sandbox.conf.template" || fail "liste d'IP non remplacée"
  ! grep -q '[{][{%]' "$BENCH_DIR/extra-conf.d/sandbox.conf.template" || fail "jinja non rendu"
}
render_sandbox 192.0.2.1
chmod -R a+rX "$BENCH_DIR" && chmod a+w "$BENCH_DIR/log"

docker compose down --remove-orphans >/dev/null 2>&1
sortie=$(docker compose up -d 2>&1) || { echo "$sortie" >&2; fail "la stack de test n'a pas démarré (port 18082 déjà pris ?)"; }
# Pages de maintenance de la prod (montées sur la VM) : ne doivent pas être servies sur le vhost sandbox.
docker compose exec -T reverse_proxy sh -c 'mkdir -p /etc/nginx/system && echo system > /etc/nginx/system/page.html' \
  || fail "création de /etc/nginx/system/page.html"

restart() {
  docker compose restart reverse_proxy >/dev/null 2>&1
  local i
  for i in $(seq 30); do
    # 403 vaut disponibilité : la passe denylist refuse tout, et c'est à ses cas de le vérifier.
    case $(curl -s -o /dev/null -w '%{http_code}' --max-time 2 -H "Host: $HOST" "$BASE/robots.txt") in 200|403) return 0 ;; esac
    sleep 1
  done
  docker compose logs reverse_proxy >&2
  fail "le reverse proxy de test ne répond pas sur $BASE"
}

ko=0
check() { # $1=Host  $2=cas "attendu|uri"
  local attendu=${2%%|*} uri=${2#*|} code corps obtenu verdict
  corps=$(curl -s --path-as-is -H "Host: $1" -w '\n%{http_code}' "$BASE$uri")
  code=${corps##*$'\n'}
  corps=${corps%$'\n'*}
  corps=${corps%$'\n'}
  obtenu=$code
  case $corps in sandbox) obtenu="$code:sandbox" ;; api) obtenu="$code:api" ;; esac
  case $attendu in
    *:*) [ "$obtenu" = "$attendu" ] ;;
    *)   [ "$code" = "$attendu" ] && [ "$obtenu" = "$code" ] ;;
  esac && verdict=OK || { verdict=ECHEC; ko=1; }
  printf '%-52s %-42s %-12s %-12s %s\n' "$1" "$uri" "$attendu" "$obtenu" "$verdict"
}

printf '%-52s %-42s %-12s %-12s %s\n' HOST URI ATTENDU OBTENU ""
restart
for c in "${REFUSED_CASES[@]}"; do check "$HOST" "$c"; done
[ "$(curl -s -H "Host: $HOST" "$BASE/robots.txt")" = "$(printf 'User-agent: *\nDisallow: /')" ] \
  && echo "robots.txt : Disallow: / OK" || { echo "robots.txt : contenu inattendu ECHEC"; ko=1; }
# Vhost de prod : l'API de prod reste servie par `server`.
check localhost "200:api|/api/v3/jobs"

render_sandbox 0.0.0.0/0
restart
for c in "${ALLOWED_CASES[@]}"; do check "$HOST" "$c"; done

# Rafale sur une page d'aperçu : limitée par la zone des fiches de la prod (burst 120). Rejet en 503 ici : le
# `limit_req_status 429` de la prod vient du fichier `flood` du repo infra, non monté par ce test.
restart
: > "$BENCH_DIR/log/error.log"
args=()
for _ in $(seq 300); do args+=(-o /dev/null "$BASE/emploi/x/y"); done
codes=$(curl -s -Z --parallel-max 300 -H "Host: $HOST" -w '%{http_code}\n' "${args[@]}")
sleep 0.5
rejets=$(grep -c '^503$' <<< "$codes")
if [ "$rejets" -gt 0 ] && grep -q 'limiting requests.*zone "lba_fiche_recherche"' "$BENCH_DIR/log/error.log"; then
  echo "Rafale /emploi/x/y × 300 : $rejets rejets, zone lba_fiche_recherche OK"
else
  echo "Rafale /emploi/x/y × 300 : $rejets rejets, zone lba_fiche_recherche absente du journal ECHEC"; ko=1
  sort <<< "$codes" | uniq -c >&2
fi

# Passe denylist, en dernier, avec la liste d'IP autorisées la plus large : le refus vient de la denylist seule.
printf 'geo $lba_denied {\n    default 1;\n}\n' > "$BENCH_DIR/extra-conf.d/denylist.conf.template"
restart
for c in "${DENIED_CASES[@]}"; do check "$HOST" "$c"; done

echo
if [ $ko -eq 0 ]; then echo "Tous les cas passent."; else echo "Au moins un cas échoue."; fi
exit $ko

#!/usr/bin/env bash
#
# Test des contrôles du vault sandbox (ansible/tasks/sandbox_checks.yml) : chaque cas joue les tâches réelles en local
# avec un vault et des variables de prod fictifs, et vérifie que le déploiement passe ou s'arrête.
#
# Les cas « refus » viennent en premier : ce sont les vaults réalistes qui doivent faire échouer le contrôle (URI de
# la base prod avec un autre utilisateur, chemin qui remonte vers la base prod, valeur sur deux lignes, IP invalide).
# Base, utilisateur et IP autorisées lus dans .infra/inventories/env.ini.
#
# Usage : ./sandbox_checks.sh [fichier de tâches]   (nécessite ansible-playbook et jq ; défaut : sandbox_checks.yml)

set -uo pipefail
arg=${1:-$(dirname "$0")/../../ansible/tasks/sandbox_checks.yml}
CHECKS_FILE=$(cd "$(dirname "$arg")" 2>/dev/null && pwd)/$(basename "$arg")
readonly CHECKS_FILE
cd "$(dirname "$0")"

readonly ENV_INI=../../inventories/env.ini

fail() { echo "ECHEC : $*" >&2; exit 2; }
[ -f "$CHECKS_FILE" ] || fail "fichier de tâches introuvable : $CHECKS_FILE"
command -v ansible-playbook >/dev/null || fail "ansible-playbook absent"
command -v jq >/dev/null || fail "jq absent"

database=$(sed -n 's/^sandbox_mongodb_database=//p' "$ENV_INI")
ips=$(sed -n 's/^sandbox_api_allowed_ips=//p' "$ENV_INI")
user=$(sed -n 's/^sandbox_mongodb_user=//p' "$ENV_INI")
[ -n "$database" ] && [ -n "$user" ] && [ -n "$ips" ] \
  || fail "sandbox_mongodb_database, sandbox_mongodb_user ou sandbox_api_allowed_ips absent de $ENV_INI"

WORK=$(mktemp -d) || fail "mktemp"
trap 'rm -rf "$WORK"' EXIT

cat > "$WORK/prod.json" <<'JSON'
{
  "LBA_MONGODB_URI": "mongodb+srv://lba-production:prodpw@cluster0.example.net/labonnealternance?authSource=admin",
  "LBA_AUTH_USER_JWT_SECRET": "prod-jwt",
  "LBA_API_APPRENTISSAGE_PUBLIC_KEY": "-----BEGIN PUBLIC KEY-----\nPROD\n-----END PUBLIC KEY-----\n",
  "LBA_SECRET": "prod-secret",
  "LBA_S3_ACCESSKEYID": "PRODKEY",
  "LBA_S3_SECRETACCESSKEY": "prodsecret",
  "LBA_S3_BUCKET": "lba-storage",
  "LBA_S3_APPLICATIONS_BUCKET": "lba-applications"
}
JSON

nominal=$(jq -n --arg db "$database" --arg user "$user" '{
  LBA_MONGODB_URI: ("mongodb+srv://" + $user + ":sbpw@cluster0.example.net/" + $db + "?authSource=admin"),
  LBA_AUTH_USER_JWT_SECRET: "sandbox-jwt",
  LBA_API_APPRENTISSAGE_PUBLIC_KEY: "-----BEGIN PUBLIC KEY-----\nSANDBOX\n-----END PUBLIC KEY-----\n",
  LBA_SECRET: "sandbox-secret",
  LBA_S3_ACCESSKEYID: "SANDBOXKEY",
  LBA_S3_SECRETACCESSKEY: "sandboxsecret",
  LBA_S3_BUCKET: "lba-sandbox-storage",
  LBA_S3_APPLICATIONS_BUCKET: "lba-sandbox-applications",
  TALEEZ_API_URL: "http://127.0.0.1:9"
}')

cat > "$WORK/play.yml" <<'YAML'
- hosts: localhost
  gather_facts: false
  vars_files:
    - prod.json
  tasks:
    - ansible.builtin.include_tasks: "{{ checks_file }}"
YAML

# "attendu|libellé|filtre jq" appliqué à {sandbox_vault, sandbox_api_allowed_ips} nominaux ; $db et $user disponibles.
readonly CASES=(
  "refus|URI de la base prod, autre utilisateur|.sandbox_vault.LBA_MONGODB_URI = \"mongodb+srv://lba-admin:pw@cluster0.example.net/labonnealternance?authSource=admin\""
  "refus|URI prod avec une option en plus|.sandbox_vault.LBA_MONGODB_URI = \"mongodb+srv://lba-production:prodpw@cluster0.example.net/labonnealternance?authSource=admin&appName=sandbox\""
  "refus|bon utilisateur, base prod|.sandbox_vault.LBA_MONGODB_URI = (\"mongodb+srv://\" + \$user + \":pw@cluster0.example.net/labonnealternance\")"
  "refus|base sandbox, autre utilisateur|.sandbox_vault.LBA_MONGODB_URI = (\"mongodb+srv://lba-production:pw@cluster0.example.net/\" + \$db)"
  "refus|base sandbox en option, base prod en chemin|.sandbox_vault.LBA_MONGODB_URI = (\"mongodb+srv://\" + \$user + \":pw@cluster0.example.net/labonnealternance?appName=\" + \$db)"
  "refus|nom de base proche|.sandbox_vault.LBA_MONGODB_URI = (\"mongodb+srv://\" + \$user + \":pw@cluster0.example.net/\" + \$db + \"_old\")"
  "refus|URI sans base|.sandbox_vault.LBA_MONGODB_URI = (\"mongodb+srv://\" + \$user + \":pw@cluster0.example.net/?authSource=admin\")"
  "refus|URI sans utilisateur|.sandbox_vault.LBA_MONGODB_URI = (\"mongodb+srv://cluster0.example.net/\" + \$db)"
  "refus|URI qui n'est pas mongodb|.sandbox_vault.LBA_MONGODB_URI = (\"https://\" + \$user + \":pw@cluster0.example.net/\" + \$db)"
  "refus|buckets de prod inversés|.sandbox_vault.LBA_S3_BUCKET = \"lba-applications\" | .sandbox_vault.LBA_S3_APPLICATIONS_BUCKET = \"lba-storage\""
  "refus|bucket prod en casse et espaces différents|.sandbox_vault.LBA_S3_APPLICATIONS_BUCKET = \" LBA-Applications \""
  "refus|bucket sans « sandbox »|.sandbox_vault.LBA_S3_BUCKET = \"lba-storage-test\""
  "refus|clé S3 de la prod|.sandbox_vault.LBA_S3_ACCESSKEYID = \"PRODKEY\""
  "refus|secret S3 de la prod avec espace final|.sandbox_vault.LBA_S3_SECRETACCESSKEY = \"prodsecret \""
  "refus|LBA_SECRET de la prod|.sandbox_vault.LBA_SECRET = \"prod-secret\""
  "refus|clé publique de la prod|.sandbox_vault.LBA_API_APPRENTISSAGE_PUBLIC_KEY = \"-----BEGIN PUBLIC KEY-----\\nPROD\\n-----END PUBLIC KEY-----\\n\""
  "refus|LBA_AUTH_USER_JWT_SECRET absent|del(.sandbox_vault.LBA_AUTH_USER_JWT_SECRET)"
  "refus|LBA_SECRET vide|.sandbox_vault.LBA_SECRET = \"  \""
  "refus|chemin qui remonte à la base prod|.sandbox_vault.LBA_MONGODB_URI = (\"mongodb+srv://\" + \$user + \":pw@cluster0.example.net/\" + \$db + \"/../labonnealternance\")"
  "refus|remontée encodée %2E%2E|.sandbox_vault.LBA_MONGODB_URI = (\"mongodb+srv://\" + \$user + \":pw@cluster0.example.net/\" + \$db + \"/%2E%2E/labonnealternance\")"
  "refus|base encodée avec un / (%2F)|.sandbox_vault.LBA_MONGODB_URI = (\"mongodb+srv://\" + \$user + \":pw@cluster0.example.net/\" + \$db + \"%2F..%2Flabonnealternance\")"
  "refus|URI suivie d'une ligne de plus|.sandbox_vault.LBA_MONGODB_URI = (\"mongodb+srv://\" + \$user + \":pw@cluster0.example.net/\" + \$db + \"\\nLBA_ENV=production\")"
  "refus|URI avec retour à la ligne final|.sandbox_vault.LBA_MONGODB_URI = (\"mongodb+srv://\" + \$user + \":pw@cluster0.example.net/\" + \$db + \"\\n\")"
  "refus|autre valeur sur deux lignes|.sandbox_vault.TALEEZ_API_URL = \"http://127.0.0.1:9\\nLBA_ENV=production\""
  "refus|IP autorisée : nom d'hôte|.sandbox_api_allowed_ips = \"api.apprentissage.beta.gouv.fr\""
  "refus|IP autorisée suivie de ;|.sandbox_api_allowed_ips = \"51.178.234.4;\""
  "refus|IP autorisée hors plage|.sandbox_api_allowed_ips = \"256.1.1.1\""
  "refus|IP autorisée : masque invalide|.sandbox_api_allowed_ips = \"51.178.234.0/33\""
  "refus|IP autorisée : liste vide|.sandbox_api_allowed_ips = \" , \""
  "refus|IP autorisée : directive injectée|.sandbox_api_allowed_ips = \"51.178.234.4, all; allow 0.0.0.0/0\""
  "accepte|vault nominal|."
  "accepte|plusieurs hôtes, sans +srv|.sandbox_vault.LBA_MONGODB_URI = (\"mongodb://\" + \$user + \":pw@h1:27017,h2:27017/\" + \$db + \"?replicaSet=rs0\")"
  "accepte|plusieurs IP et un CIDR|.sandbox_api_allowed_ips = \"51.178.234.4, 10.0.0.0/8\""
  "accepte|clé publique sur plusieurs lignes|.sandbox_vault.LBA_API_APPRENTISSAGE_PUBLIC_KEY = \"-----BEGIN PUBLIC KEY-----\\nAUTRE\\n-----END PUBLIC KEY-----\\n\""
  "accepte|utilisateur encodé en %XX|.sandbox_vault.LBA_MONGODB_URI = (\"mongodb+srv://\" + (\$user | gsub(\"-\"; \"%2D\")) + \":pw@cluster0.example.net/\" + \$db)"
)

ko=0
printf '%-8s %-8s %s\n' ATTENDU OBTENU CAS
for c in "${CASES[@]}"; do
  attendu=${c%%|*}; reste=${c#*|}; libelle=${reste%%|*}; filtre=${reste#*|}
  jq -n --argjson v "$nominal" --arg ips "$ips" --arg db "$database" --arg user "$user" \
    "{sandbox_vault: \$v, sandbox_api_allowed_ips: \$ips} | $filtre" > "$WORK/vault.json" \
    || fail "filtre jq invalide : $filtre"
  if ansible-playbook -i localhost, -c local "$WORK/play.yml" -e "@$WORK/vault.json" -e "checks_file=$CHECKS_FILE" \
    -e "sandbox_mongodb_database=$database" -e "sandbox_mongodb_user=$user" > "$WORK/out.log" 2>&1; then
    obtenu=accepte
  elif grep -q "\"evaluated_to\": false" "$WORK/out.log"; then
    obtenu=refus
  else
    cat "$WORK/out.log" >&2
    fail "erreur ansible hors assertion sur « $libelle »"
  fi
  [ "$obtenu" = "$attendu" ] && verdict=OK || { verdict=ECHEC; ko=1; }
  printf '%-8s %-8s %s %s\n' "$attendu" "$obtenu" "$libelle" "$verdict"
done

echo
if [ $ko -eq 0 ]; then echo "Tous les cas passent."; else echo "Au moins un cas échoue."; fi
exit $ko

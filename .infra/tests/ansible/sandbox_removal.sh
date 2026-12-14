#!/usr/bin/env bash
#
# Test du shell de la tâche « Retrait de la sandbox désactivée » (ansible/tasks/sandbox_prepare.yml) : le marqueur
# /opt/sandbox/docker-compose.sandbox.yml ne doit être retiré qu'une fois la stack supprimée, sinon les déploiements
# suivants ne retentent plus et la sandbox reste orpheline.
#
# Le shell est extrait du YAML et lancé par /bin/sh (comme le module shell), avec sudo, docker et rm simulés : aucun
# fichier ni service réel n'est touché.
#
# Usage : ./sandbox_removal.sh   (nécessite yq)

set -uo pipefail
cd "$(dirname "$0")"

readonly TASKS=../../ansible/tasks/sandbox_prepare.yml
readonly MARQUEUR=/opt/sandbox/docker-compose.sandbox.yml

fail() { echo "ECHEC : $*" >&2; exit 2; }
command -v yq >/dev/null || fail "yq absent"

WORK=$(mktemp -d) || fail "mktemp"
trap 'rm -rf "$WORK"' EXIT

yq -r '.[] | select(.name == "Retrait de la sandbox désactivée") | .shell.cmd' "$TASKS" \
  | sed -e 's/{% raw %}//g' -e 's/{% endraw %}//g' > "$WORK/cmd.sh"
grep -q "docker stack rm lba_sandbox" "$WORK/cmd.sh" || fail "shell de retrait introuvable dans $TASKS"

mkdir "$WORK/bin"
cat > "$WORK/bin/sudo" <<'EOF'
#!/bin/sh
exec "$@"
EOF
# STACK_LS : sortie de `docker stack ls` (« echec » pour une erreur) ; STACK_RM : code de sortie de `docker stack rm`.
cat > "$WORK/bin/docker" <<'EOF'
#!/bin/sh
case "$1 $2" in
  "stack ls") [ "$STACK_LS" = echec ] && exit 1; printf '%s\n' "$STACK_LS" ;;
  "stack rm") echo "stack rm $3" >> "$JOURNAL"; exit "$STACK_RM" ;;
  *) exit 99 ;;
esac
EOF
cat > "$WORK/bin/rm" <<'EOF'
#!/bin/sh
echo "rm $*" >> "$JOURNAL"
EOF
chmod +x "$WORK/bin/"*

# "attendu|libellé|STACK_LS|STACK_RM" ; attendu = code (0 ou non0) puis marqueur (retire ou garde).
readonly CASES=(
  "non0:garde|stack rm en échec|lba
lba_sandbox|1"
  "non0:garde|docker stack ls en échec|echec|0"
  "0:retire|stack présente, suppression réussie|lba
lba_sandbox|0"
  "0:retire|stack déjà absente|lba|0"
  "0:retire|nom proche seulement (lba_sandbox_old)|lba_sandbox_old|1"
)

ko=0
for c in "${CASES[@]}"; do
  attendu=${c%%|*}; reste=${c#*|}; libelle=${reste%%|*}; reste=${reste#*|}
  stack_ls=${reste%|*}; stack_rm=${reste##*|}
  : > "$WORK/journal"
  JOURNAL="$WORK/journal" STACK_LS="$stack_ls" STACK_RM="$stack_rm" PATH="$WORK/bin:$PATH" /bin/sh "$WORK/cmd.sh" \
    > /dev/null 2>&1
  code=$?
  [ "$code" -eq 0 ] && obtenu=0 || obtenu=non0
  if grep -qx "rm -f $MARQUEUR" "$WORK/journal"; then obtenu="$obtenu:retire"; else obtenu="$obtenu:garde"; fi
  [ "$obtenu" = "$attendu" ] && verdict=OK || { verdict=ECHEC; ko=1; }
  printf '%-12s %-12s %s %s\n' "$attendu" "$obtenu" "$libelle" "$verdict"
done

echo
if [ $ko -eq 0 ]; then echo "Tous les cas passent."; else echo "Au moins un cas échoue."; fi
exit $ko

#!/bin/sh
# Affiche les notes d'une version, tirées de CHANGELOG.md. Échoue si elles manquent, ou si elles ne disent pas quoi faire.
set -eu
notes="$(awk -v title="## $1" '/^## / { on = ($0 == title); next } on' "$(dirname "$0")/CHANGELOG.md")"
if [ -z "$notes" ]; then
  echo "CHANGELOG.md ne décrit pas la version $1." >&2
  exit 1
fi
if ! printf '%s\n' "$notes" | grep -qx '### À faire'; then
  echo "CHANGELOG.md : la version $1 n'a pas de partie « ### À faire ». S'il n'y a rien à faire, l'écrire." >&2
  exit 1
fi
printf '%s\n' "$notes"

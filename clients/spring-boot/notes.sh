#!/bin/sh
# Affiche les notes d'une version, tirées de CHANGELOG.md. Échoue si elles manquent.
set -eu
notes="$(awk -v title="## $1" '/^## / { on = ($0 == title); next } on' "$(dirname "$0")/CHANGELOG.md")"
if [ -z "$notes" ]; then
  echo "CHANGELOG.md ne décrit pas la version $1." >&2
  exit 1
fi
printf '%s\n' "$notes"

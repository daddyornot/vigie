#!/bin/sh
# Prépare la publication du script dans un dossier : ses notes, sa fiche (script.json) et la page d'installation.
# Refuse une version sans notes, ou dont les notes ne disent pas quoi faire.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
out="$1"
log="$here/CHANGELOG.md"
repo="https://github.com/daddyornot/vigie"

version="$(sh "$here/vigie" version)"
printf '%s\n' "$version" | grep -Eqx '[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}' || { echo "Version invalide : $version" >&2; exit 1; }
[ "$(sed -n 's/^## //p' "$log" | head -n 1)" = "$version" ] || {
  echo "CHANGELOG.md doit commencer par la version $version, celle du script." >&2
  exit 1
}
notes="$(awk -v title="## $version" '/^## / { on = ($0 == title); next } on' "$log")"
printf '%s\n' "$notes" | grep -qx '### À faire' || {
  echo "La version $version n'a pas de partie « ### À faire ». S'il n'y a rien à faire, l'écrire." >&2
  exit 1
}
sha="$(sha256sum "$here/vigie" | cut -d' ' -f1)"
# La plus récente des versions qui corrigent une faille.
security="$(awk '/^## / { version = $2 } $0 == "### Sécurité" { print version; exit }' "$log")"
command="curl -fsSL $repo/releases/download/vigie-script-$version/vigie -o vigie-$version && echo \"$sha  vigie-$version\" | sha256sum -c - && sudo install -m 755 vigie-$version /usr/local/bin/vigie && rm vigie-$version"

mkdir -p "$out/page"
# shellcheck disable=SC2016
{
  printf '%s\n\n' "$notes"
  printf '### Installer ou mettre à jour\n\nRien ne s'"'"'installe si le contrôle échoue.\n\n```bash\n%s\n```\n' "$command"
} >"$out/notes.md"
printf '{"version":"%s","sha256":"%s","security":%s}\n' "$version" "$sha" "$([ -n "$security" ] && printf '"%s"' "$security" || echo null)" >"$out/page/script.json"
# shellcheck disable=SC2016
printf '# Installer le script « vigie »\n\nDernière version : **%s**. [Ce qui change](%s/releases/tag/vigie-script-%s), et [le guide](%s/blob/main/docs/serveur.md).\n\nLa même commande sert à installer et à mettre à jour. Rien ne s'"'"'installe si le contrôle échoue.\n\n```bash\n%s\n```\n\nCette page est écrite par la publication du script.\n' \
  "$version" "$repo" "$version" "$repo" "$command" >"$out/page/README.md"
echo "$version"

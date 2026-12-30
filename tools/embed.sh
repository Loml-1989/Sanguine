#!/bin/sh
# Copies web/ into src/assets.blood, so that the program is one file. Run it after changing web/.
#   tools/embed.sh          writes src/assets.blood
#   tools/embed.sh --check  fails when src/assets.blood is out of date
set -eu
cd "$(dirname "$0")/.."

out=$(mktemp)
trap 'rm -f "$out"' EXIT

embed() {
  if grep -q '"##' "$2"; then
    echo "embed: $2 contains \"##, which would end the text early" >&2
    exit 1
  fi
  printf '\npub const %s: str = r##"' "$1"
  cat "$2"
  printf '"##\n'
}

{
  echo '/// The files of `web/`, copied here by `tools/embed.sh`. Edit those, not this.'
  echo 'namespace sanguine'
  embed INDEX_HTML web/index.html
  embed SCENE_JS web/scene.js
  embed PULSE_JS web/pulse.js
  embed APP_JS web/app.js
  embed STYLE_CSS web/style.css
  embed ICON_SVG web/icon.svg
} > "$out"

if [ "${1:-}" = "--check" ]; then
  cmp -s "$out" src/assets.blood || { echo "embed: src/assets.blood is out of date; run tools/embed.sh" >&2; exit 1; }
else
  cat "$out" > src/assets.blood
fi

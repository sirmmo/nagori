#!/bin/sh
# Builds Nagori for Wavedash (https://wavedash.com) and uploads it as a new build:
#   sh tools/wavedash.sh
# wavedash.toml (at the root) says where: _wavedash/, filled by tools/assemble.sh as for the site
# (the page, code, engine, ruleset, data, models and achievements; no tests, tools, store art or
# docs), then made a Wavedash build:
#  - the bought 2D art (GuttyKreum portraits and icons) goes inside, packed: dist/nagori-art.pak
#    (deflated and scrambled, unpacked in memory as on the site) and dist/pak.json, and the page's
#    <meta name="nagori-pak-base"> points at the build's own dist/. Built first with
#    `node tools/build-pak.mjs` if dist/ has no pak (needs the packs, /srv/games/assets/humble or
#    HUMBLE); never a loose image from the packs;
#  - js/wavedash.js is added to index.html, before openachievements: it calls Wavedash.init() once
#    the game is shown (until then Wavedash keeps its own loading screen up).
# It then checks the build (every relative path the pages and scripts name is in it; no raw pack
# files; at most MAX_FILES (900) files and MAX_MB (500) MB, as itch.io takes at most 1,000 and 500)
# and, with the `wavedash` CLI on PATH (or at ~/.wavedash/bin), runs `wavedash build push`
# (WAVEDASH_TOKEN from the environment, else the CLI's own login). WAVEDASH_DRY_RUN=1 only says
# what it would push. Publishing a build is a separate step (`wavedash publish <build id>`).
# The game id: WAVEDASH_GAME_ID_NAGORI or WAVEDASH_GAME_ID, else game_id in wavedash.toml.
set -e
cd "$(dirname "$0")/.."

MAX_FILES=${MAX_FILES:-900}
MAX_MB=${MAX_MB:-500}
out=_wavedash
command -v wavedash >/dev/null 2>&1 || PATH="$PATH:$HOME/.wavedash/bin"

check() {
  b=$1
  [ -f "$b/index.html" ] || { echo "$b/index.html is missing" >&2; exit 1; }
  files=$(find "$b" -type f | wc -l | tr -d ' ')
  echo "$b: $files files (at most $MAX_FILES)"
  [ "$files" -le "$MAX_FILES" ] || { echo "$b has $files files, more than $MAX_FILES (itch.io takes at most 1,000)" >&2; exit 1; }
  mb=$(du -sm "$b" | cut -f1)
  echo "$b: $mb MB (at most $MAX_MB)"
  [ "$mb" -le "$MAX_MB" ] || { echo "$b is $mb MB, more than $MAX_MB" >&2; exit 1; }
  # Nothing that is not the game: no tests, tools, store art, sources of the bought art.
  extra=$(find "$b" \( -name tests -o -name tools -o -name store -o -name '.raw' -o -name '*.mjs' -o -name '*.py' -o -name 'sw.js' \) -print)
  [ -z "$extra" ] || { echo "not for the build: $extra" >&2; exit 1; }
  raw=$(find "$b" -type f | grep -Ei 'GuttyKreum|JapanCollection|Portraitsv1|transparent_bg|Individual_Icons' || true)
  [ -z "$raw" ] || { echo "raw files from the bought packs: $raw" >&2; exit 1; }
  grep -q '<meta name="nagori-pak-base" content="dist/">' "$b/index.html" || { echo "$b/index.html does not load the pak from dist/" >&2; exit 1; }
  grep -q 'src="js/wavedash.js"' "$b/index.html" || { echo "$b/index.html does not load js/wavedash.js" >&2; exit 1; }
  bad=$(find "$b" -type f \( -name '*.html' -o -name '*.js' -o -name '*.css' \) ! -path '*/vendor/*' ! -name '*.min.js' |
    while read -r f; do
      d=$(dirname "$f")
      { grep -oE '(src|href)="[^"]*"' "$f" | sed -E 's/^(src|href)="//; s/"$//'
        grep -oE "(from|import\\() *['\"]\\.{1,2}/[^'\"]*['\"]" "$f" | sed -E "s/^(from|import\\() *['\"]//; s/['\"]\$//"
      } | while read -r r; do
        case $r in '' | '#'* | *'://'* | '//'* | data:* | mailto:* | javascript:* | *'$'* | *'{'*) continue ;; /*) echo "$f: $r starts at /"; continue ;; esac
        p=${r%%[?#]*}
        [ -z "$p" ] || [ -e "$d/$p" ] || echo "$f: $r is not in the build"
      done
    done)
  [ -z "$bad" ] || { echo "$bad" >&2; exit 1; }
}

# The bought art, packed.
if [ ! -f dist/nagori-art.pak ] || [ ! -f dist/pak.json ]; then
  echo "dist/ has no pak: building it (node tools/build-pak.mjs)"
  node tools/build-pak.mjs
fi
[ -f dist/nagori-art.pak ] || { echo "no dist/nagori-art.pak: the packs are not on this machine (HUMBLE=…); the build would draw stand-ins" >&2; exit 1; }

rm -rf "$out"
sh tools/assemble.sh "$out"
mkdir -p "$out/dist"
cp dist/nagori-art.pak dist/pak.json "$out/dist/"
sed -i 's#<meta name="nagori-pak-base" content="https://packs.fantasymaps.org/nagori/">#<meta name="nagori-pak-base" content="dist/">#' "$out/index.html"
sed -i 's#<script src="vendor/openachievements/openachievements.js"></script>#<script src="js/wavedash.js"></script>\n&#' "$out/index.html"
check "$out"

id=${WAVEDASH_GAME_ID_NAGORI:-${WAVEDASH_GAME_ID:-$(sed -n 's/^game_id *= *"\([^"]*\)".*/\1/p' wavedash.toml)}}
msg=${WAVEDASH_MESSAGE:-"nagori $(git rev-parse --short HEAD 2>/dev/null || echo local)"}
size=$(du -sh "$out" | cut -f1)
if command -v wavedash >/dev/null 2>&1 && [ -z "${WAVEDASH_DRY_RUN:-}" ]; then
  [ -n "$id" ] || { echo "no Wavedash game id: set WAVEDASH_GAME_ID_NAGORI or game_id in wavedash.toml" >&2; exit 1; }
  echo "pushing $out ($size) to Wavedash game $id"
  WAVEDASH_GAME_ID=$id wavedash build push -m "$msg"
else
  echo "would push $out ($size) to Wavedash game ${id:-SET-ME}: wavedash build push -m \"$msg\""
fi

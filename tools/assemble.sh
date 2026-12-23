#!/bin/sh
# Assembles a build of Nagori into a folder (for a site, Wavedash or itch.io):
#   sh tools/assemble.sh <folder>
# The page, its code, the engine, the ruleset, the data, the models and the achievements. Not the
# bought art: dist/ goes to the pack host (https://packs.fantasymaps.org/nagori/) separately.
set -e
cd "$(dirname "$0")/.."
out=${1:?usage: sh tools/assemble.sh <folder>}
mkdir -p "$out"
cp -r index.html style.css help-it.html help-en.html js game data stories models vendor "$out/"
sed -i 's#<meta name="nagori-pak-base" content="dist/">#<meta name="nagori-pak-base" content="https://packs.fantasymaps.org/nagori/">#' "$out/index.html"
rm -f "$out/game/bot.plan"

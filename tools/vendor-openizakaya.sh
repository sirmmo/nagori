#!/bin/sh
# Copies OpenIzakaya (https://github.com/sirmmo/openizakaya) into vendor/openizakaya/: its headless
# core (engine/) and the story layer with its OpenInn host (hosts/layer.js, hosts/openinn/), the
# licence; and notes the commit in vendor/openizakaya/VERSION. Nagori runs its stories (stories/,
# built by tools/stories.mjs) on them.
#   sh tools/vendor-openizakaya.sh [path to an openizakaya checkout]   (default: ../openizakaya, or $OPENIZAKAYA)
# Nagori changes nothing in vendor/: change OpenIzakaya there, and copy it again.
set -e
cd "$(dirname "$0")/.."
src=${1:-${OPENIZAKAYA:-../openizakaya}}
[ -f "$src/hosts/openinn/adapter.js" ] || { echo "no OpenIzakaya checkout (with the OpenInn host) at $src" >&2; exit 1; }
dst=vendor/openizakaya
rm -rf "$dst"
mkdir -p "$dst/engine" "$dst/hosts/openinn"
cp "$src"/engine/*.js "$dst/engine/"
cp "$src/hosts/layer.js" "$dst/hosts/"
cp "$src"/hosts/openinn/*.js "$dst/hosts/openinn/"
cp "$src/LICENSE" "$dst/"
commit=$(git -C "$src" rev-parse --short=12 HEAD 2>/dev/null || echo unknown)
branch=$(git -C "$src" rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)
dirty=$(git -C "$src" status --porcelain --untracked-files=no 2>/dev/null | grep -q . && echo " (with uncommitted changes)" || true)
printf 'openizakaya\ncommit %s (%s)%s\ncopied %s by tools/vendor-openizakaya.sh\n' "$commit" "$branch" "$dirty" "$(date -u +%Y-%m-%d)" > "$dst/VERSION"
cat "$dst/VERSION"

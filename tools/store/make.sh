#!/bin/sh
# Regenerates the store kit in store/: the staged shops, the covers and banners, the screenshots and
# the preview video. Needs Docker (node:22-slim and mcr.microsoft.com/playwright:v1.58.0-noble) and a
# folder with playwright@1.58.0 in node_modules (PW=…/node_modules; `npm i playwright@1.58.0` makes one).
#   PW=/path/to/node_modules sh tools/store/make.sh [shops|art|stills|video|all]
# The game is served from this checkout on 127.0.0.1:$PORT for the time it takes, then stopped.
# Build the art pak first (node tools/build-pak.mjs) so the portraits and icons show in the
# screenshots; the covers never use them.
set -e
cd "$(dirname "$0")/../.."
what=${1:-all}
PORT=${PORT:-8798}
PW=${PW:?set PW to a node_modules folder with playwright 1.58.0}
IMG=mcr.microsoft.com/playwright:v1.58.0-noble
[ -f dist/nagori-art.pak ] || echo "make.sh: no dist/nagori-art.pak: the screenshots will show the drawn stand-ins" >&2
docker run --rm -v "$PWD:/w" -w /w node:22-slim node tools/store/shops.mjs store/.raw
[ "$what" = shops ] && exit 0
python3 -m http.server "$PORT" --bind 127.0.0.1 >/dev/null 2>&1 &
server=$!
trap 'kill $server' EXIT
sleep 1
run() { docker run --rm --network host -e URL="http://127.0.0.1:$PORT/" -v "$PWD:/w" -v "$PW:/w/node_modules" -w /w "$IMG" node "$@"; }
case "$what" in
  art) run tools/store/art.mjs store ;;
  stills) run tools/store/stills.mjs store ;;
  video) run tools/store/video.mjs store/preview.webm ;;
  all) run tools/store/art.mjs store; run tools/store/stills.mjs store; run tools/store/video.mjs store/preview.webm ;;
esac

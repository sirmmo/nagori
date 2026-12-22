#!/bin/sh
# Copies the OpenInn engine (https://github.com/sirmmo/openinn, branch main) into vendor/openinn/:
# the engine compiled to WebAssembly (openinn.wasm), its JavaScript wrapper (engine.js), the 3D
# view (view.js; cast.js: who each guest looks like; crew.js and walk.js: where the crew work and
# how they walk there) with three.js and its loaders, Export to Foundry (foundry.js: a level of the
# inn as a Foundry VTT scene; ofm-scene.js: the scene format, codes and files), the licences; and
# notes the version and commit in vendor/openinn/VERSION.
#   sh tools/vendor-openinn.sh [path to an openinn checkout]   (default: ../openinn, or $OPENINN)
# It builds the WebAssembly with that checkout's cargo profile `wasm` (Rust with the
# wasm32-unknown-unknown target). Nagori changes nothing in vendor/: change the engine there, and
# copy it again.
set -e
cd "$(dirname "$0")/.."
src=${1:-${OPENINN:-../openinn}}
[ -f "$src/crates/openinn/src/tycoon.rs" ] || { echo "no OpenInn checkout (with the tycoon lines) at $src" >&2; exit 1; }
(cd "$src" && cargo build --profile wasm --target wasm32-unknown-unknown -p openinn-web)
dst=vendor/openinn
rm -rf "$dst"
mkdir -p "$dst/jsm/loaders" "$dst/jsm/utils"
cp "$src/target/wasm32-unknown-unknown/wasm/openinn_web.wasm" "$dst/openinn.wasm"
cp "$src/web/js/engine.js" "$src/web/js/view.js" "$src/web/js/cast.js" "$src/web/js/crew.js" "$src/web/js/walk.js" \
  "$src/web/js/foundry.js" "$src/web/js/ofm-scene.js" "$src/LICENSE" "$dst/"
cp "$src/web/vendor/three.module.min.js" "$src/web/vendor/three-LICENSE.txt" "$dst/"
cp "$src/web/vendor/jsm/loaders/GLTFLoader.js" "$dst/jsm/loaders/"
cp "$src/web/vendor/jsm/utils/"*.js "$dst/jsm/utils/"
# view.js imports its loaders from ../vendor/jsm/: here they sit next to it.
sed -i "s#'../vendor/jsm/#'./jsm/#g" "$dst/view.js"
version=$(sed -n 's/^version *= *"\([^"]*\)".*/\1/p' "$src/Cargo.toml" | head -1)
commit=$(git -C "$src" rev-parse --short=12 HEAD 2>/dev/null || echo unknown)
branch=$(git -C "$src" rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)
dirty=$(git -C "$src" status --porcelain --untracked-files=no 2>/dev/null | grep -q . && echo " (with uncommitted changes)" || true)
printf 'openinn %s\ncommit %s (%s)%s\ncopied %s by tools/vendor-openinn.sh\n' "$version" "$commit" "$branch" "$dirty" "$(date -u +%Y-%m-%d)" > "$dst/VERSION"
cat "$dst/VERSION"

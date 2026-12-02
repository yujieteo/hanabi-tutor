#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-only
set -eu
cd "$(dirname "$0")/.."
if [ "$#" -gt 1 ]; then echo 'Usage: build.sh [compiled-engine.wasm]' >&2; exit 2; fi

# The Docker build compiles Rust in its own stage and passes the resulting module here.
if [ "$#" -eq 1 ]; then
    wasm=$1
else
    (cd engine && cargo build --locked --release --target wasm32-unknown-unknown --target-dir target)
    wasm=engine/target/wasm32-unknown-unknown/release/hanabi_engine.wasm
fi
engine_mode=${HANABI_ENGINE_MODE:-native}
case "$engine_mode" in
    native|portable) ;;
    *) echo "HANABI_ENGINE_MODE must be native or portable" >&2; exit 2 ;;
esac
stage=$(mktemp -d .dist-XXXXXXXX)
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/site"
tsc --project tsconfig.json --outDir "$stage/site"
if [ "$engine_mode" = portable ]; then
    printf '%s\n' '// SPDX-License-Identifier: GPL-3.0-only' 'export const engineMode = "portable";' > "$stage/site/engine-mode.js"
fi
cp public/index.html public/tutor.css "$stage/site/"
cp LICENSE "$stage/site/LICENSE.txt"
cp "$wasm" "$stage/site/engine.wasm"
wasm2js "$wasm" --all-features -O2 -o "$stage/site/hanabi_engine_fallback.js"

node scripts/bundle.mjs "$stage/site"

# Only replace the previously built site after both toolchains have succeeded.
if [ -e dist ]; then mv dist "$stage/previous"; fi
if ! mv "$stage/site" dist; then
    if [ -e "$stage/previous" ]; then mv "$stage/previous" dist; fi
    exit 1
fi
echo "Built the $engine_mode static site in dist/"

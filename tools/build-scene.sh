#!/bin/sh
# Compiles scene/pulse.blood to WebAssembly and puts it into src/pulse_wasm.blood, so that the next
# build of sanguine carries it. Without this step the page runs web/pulse.js, a translation of the
# same source. Needs Clang 19 or newer and wasm-ld; name them in BLOOD_CC and BLOOD_WASM_LD if they
# are not the default ones.
set -eu
cd "$(dirname "$0")/.."

out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT

(cd scene && blood build pulse.root --emit cdylib --target wasm32-unknown-unknown -o "$out/pulse.wasm")
{
  sed '/^pub const/,$d' src/pulse_wasm.blood
  printf 'pub const PULSE_WASM: str = "'
  base64 < "$out/pulse.wasm" | tr -d '\n'
  printf '"\n'
} > "$out/pulse_wasm.blood"
cat "$out/pulse_wasm.blood" > src/pulse_wasm.blood
echo "build-scene: $(wc -c < "$out/pulse.wasm") bytes of WebAssembly"

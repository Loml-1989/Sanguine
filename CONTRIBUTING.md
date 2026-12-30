# Contributing to Sanguine

## Requirements

- Blood 0.0.26 (`sh tools/install-blood.sh` installs it into `~/.blood`)
- Clang 16 or newer (Clang 19 or newer and `wasm-ld` to rebuild the WebAssembly scene)
- Python 3 (for `tools/scene.py`)
- Node.js (for `web_tests/` and `tools/scene_parity.mjs`)

## Checks before opening a pull request

```sh
blood pkg fetch
blood check --frozen
blood test --frozen
(cd scene && blood test --frozen)
tools/scene.py --check
tools/embed.sh --check
node --test "web_tests/*.test.js"
blood build --frozen sanguine.main -o ./sanguine
tools/smoke.sh ./sanguine
```

If you change `scene/pulse.blood`, also run:

```sh
tools/scene.py
tools/build-scene.sh --wasm-out pulse.wasm
node tools/scene_parity.mjs pulse.wasm
rm -f pulse.wasm
```

If you change files in `web/` (or regenerate `web/pulse.js`), run `tools/embed.sh` so `src/assets.blood` stays in sync. Do not edit `src/assets.blood`, `src/pulse_wasm.blood`, or `web/pulse.js` by hand.

## Security issues

Do not open a public issue for a security vulnerability. Follow [SECURITY.md](SECURITY.md).

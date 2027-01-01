#!/bin/bash
# Keep the running preview and any existing local libraries untouched.
set -euo pipefail
cd "$(dirname "$0")/.."
export WEBKIT_EXECUTABLE="${1:-${WEBKIT_EXECUTABLE:-}}"
# Reuse an isolated test build when repeating only the WebKit checks.
if [[ -n "${2:-}" ]]; then
  export CARGO_TARGET_DIR="$2/target" DEMENTIA_TEST_DIST="$2/web"
  test -x "$CARGO_TARGET_DIR/debug/examples/device"
  test -f "$DEMENTIA_TEST_DIST/index.html"
  exec node tests/ios.mjs
fi
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
export CARGO_TARGET_DIR="$work/target" DEMENTIA_TEST_DIST="$work/web"
cargo build --locked -p dementia-core --example device
cargo build --locked -p dementia-core --release --target wasm32-unknown-unknown
wasm-bindgen --target web --out-dir src/wasm "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/dementia_core.wasm"
node_modules/.bin/tsc --noEmit
node_modules/.bin/vite build --outDir "$DEMENTIA_TEST_DIST"
node scripts/offline.mjs "$DEMENTIA_TEST_DIST"
node tests/ios.mjs
node tests/protection-native.mjs
DEMENTIA_IOS_TEST=1 node tests/protection-paired.mjs

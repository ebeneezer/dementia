#!/bin/bash
# Test only on a fresh GitHub-hosted runner, never against a user's library.
set -euo pipefail
[[ "${RUNNER_ENVIRONMENT:-}" == github-hosted && "${RUNNER_OS:-}" == macOS ]]
app=target/release/bundle/macos/Dementia.app
plist="$app/Contents/Info.plist"
bundle=$(plutil -extract CFBundleIdentifier raw "$plist")
[[ "$bundle" == io.github.ebeneezer.dementia ]]
binary=$(plutil -extract CFBundleExecutable raw "$plist")
exe="$app/Contents/MacOS/$binary"
lipo -verify_arch arm64 "$exe"
codesign --verify --deep --strict --verbose=2 "$app"

records="$HOME/Library/Application Support/$bundle/records"
test ! -e "$records"
"$exe" &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
shopt -s nullglob
for i in {1..60}; do
  kill -0 "$pid"
  files=("$records"/*.note)
  if [[ ${#files[@]} == 1 && -s "${files[0]}" ]]; then break; fi
  sleep 1
done
[[ ${#files[@]} == 1 && -s "${files[0]}" ]]
security find-generic-password -s Dementia -a "$bundle.local.v1" >/dev/null
kill -0 "$pid"
echo 'App gestartet, Schlüssel im Schlüsselbund und erster Ordner auf der Festplatte.'
mkdir -p artifacts
ditto -c -k --keepParent "$app" artifacts/Dementia-Mac.zip
shasum -a 256 artifacts/Dementia-Mac.zip

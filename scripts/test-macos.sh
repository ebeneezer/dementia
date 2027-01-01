#!/bin/bash
# Test only on a fresh GitHub-hosted runner, never against a user's library.
set -euo pipefail
[[ "${RUNNER_ENVIRONMENT:-}" == github-hosted && "${RUNNER_OS:-}" == macOS ]]
cargo test --locked -p dementia-apple-notes -p dementia-onenote
xcrun swiftc -parse-as-library src-tauri/src/TouchID.swift tests/mac-touchid.swift -o "$RUNNER_TEMP/slots"
"$RUNNER_TEMP/slots"
xcrun clang -fobjc-arc -fblocks tests/mac-touchid-prompt.m -framework AppKit -framework LocalAuthentication \
  -framework LocalAuthenticationEmbeddedUI -framework QuartzCore -o "$RUNNER_TEMP/mac-touchid-ui"
"$RUNNER_TEMP/mac-touchid-ui"
app=target/release/bundle/macos/Dementia.app
plist="$app/Contents/Info.plist"
bundle=$(plutil -extract CFBundleIdentifier raw "$plist")
[[ "$bundle" == io.github.ebeneezer.dementia ]]
binary=$(plutil -extract CFBundleExecutable raw "$plist")
exe="$app/Contents/MacOS/$binary"
lipo "$exe" -verify_arch arm64
codesign --verify --deep --strict --verbose=2 "$app"
# Usage descriptions alone still leave capture disabled under Hardened Runtime.
# Read the effective signature of the executable that will go into the ZIP.
entitlements="$RUNNER_TEMP/Dementia-entitlements.plist"
codesign --display --entitlements - "$exe" > "$entitlements"
for device in camera audio-input; do
  [[ "$(/usr/libexec/PlistBuddy -c "Print :com.apple.security.device.$device" "$entitlements")" == true ]]
done
for usage in NSCameraUsageDescription NSMicrophoneUsageDescription; do
  test -n "$(plutil -extract "$usage" raw "$plist")"
done
echo 'Mac-Signatur für Kamera und Audioeingang geprüft.'

xcrun clang -fobjc-arc -fblocks tests/mac-camera.m -framework AVFoundation -framework Foundation \
  -framework CoreImage -framework CoreMedia -framework CoreVideo -framework CoreGraphics -framework ImageIO \
  -o "$RUNNER_TEMP/mac-camera"
"$RUNNER_TEMP/mac-camera"

icon=src-tauri/icons/Dementia.icon
cmp assets/Dementia-App-Icon-Transparent-1024.png "$icon/Assets/Note.png"
test -s "$app/Contents/Resources/Assets.car"
test -n "$(plutil -extract CFBundleIconName raw "$plist")"
test -s "$app/Contents/Resources/$(plutil -extract CFBundleIconFile raw "$plist")"
ictool="$(dirname "$(xcode-select -p)")/Applications/Icon Composer.app/Contents/Executables/ictool"
icon_checks=("$app")
if [[ -x "$ictool" ]]; then
  for style in Default Dark; do
    preview="$RUNNER_TEMP/$style.png"
    "$ictool" "$icon" --export-image --output-file "$preview" --platform macOS \
      --rendition "$style" --width 256 --height 256 --scale 1
    icon_checks+=("$preview")
  done
fi
xcrun swift scripts/check-macos-icon.swift "${icon_checks[@]}"

records="$HOME/Library/Application Support/$bundle/records"
# Disposable CI profiles must not allocate public storage.
export DEMENTIA_LOCAL_ONLY=1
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
first=$(shasum -a 256 "${files[0]}")
kill "$pid"
wait "$pid" || true
"$exe" &
pid=$!
# The native store holds the lock only after reopening the local key.
for i in {1..30}; do
  kill -0 "$pid"
  if lsof -t -a -p "$pid" "$records/lock" >/dev/null; then break; fi
  sleep 1
done
lsof -t -a -p "$pid" "$records/lock" >/dev/null
files=("$records"/*.note)
[[ ${#files[@]} == 1 && "$(shasum -a 256 "${files[0]}")" == "$first" ]]
echo 'Zweiter Start mit demselben lokalen Bestand, Ordnerdatei unverändert.'
mkdir -p artifacts
ditto -c -k --keepParent "$app" artifacts/Dementia-Mac.zip
shasum -a 256 artifacts/Dementia-Mac.zip

# Use the same production frontend on Apple Silicon. Keep simulated permissions
# and printed samples separate from the two launches of the actual app above.
export OCR_TEST_DIR="$RUNNER_TEMP/ocr-models"
mkdir -p "$OCR_TEST_DIR"
for lang in deu eng fra spa; do
  curl -fsSL --retry 3 --max-time 60 "https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/4.1.0/$lang.traineddata" -o "$OCR_TEST_DIR/$lang.traineddata"
done
npx playwright install webkit
npx playwright test tests/capture.spec.ts tests/mac-camera.spec.ts tests/file-preview.spec.ts tests/recording.spec.ts --browser=webkit --workers=1

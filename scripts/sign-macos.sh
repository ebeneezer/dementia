#!/bin/bash
# Sign a copy of the tested app. The input and the installed app stay untouched.
set -euo pipefail
umask 077
[[ "$(uname -s)" == Darwin ]] || { echo "macOS mit Xcode erforderlich." >&2; exit 1; }
: "${APPLE_TEAM_ID:?Apple Team-ID fehlt}"
: "${NOTARY_PROFILE:?Schlüsselbundprofil für notarytool fehlt}"
[[ "$APPLE_TEAM_ID" =~ ^[A-Z0-9]{10}$ ]] || { echo "Ungültige Team-ID." >&2; exit 1; }
source_app=${1:?Pfad zu Dementia.app fehlt}
out=${2:?Zielverzeichnis fehlt}
[[ -d "$source_app" && -d "$out" ]]
work=$(mktemp -d "$out/.dementia-sign.XXXXXXXX")
trap 'rm -rf "$work"' EXIT

# Select exactly one valid Developer ID Application identity for this team.
find_args=(find-identity -v -p codesigning)
if [[ -n "${SIGNING_KEYCHAIN:-}" ]]; then find_args+=("$SIGNING_KEYCHAIN"); fi
identity=$(security "${find_args[@]}" |
  awk -v team="$APPLE_TEAM_ID" '/"Developer ID Application: / && index($0, "(" team ")\"") {print $2}')
if ! [[ "$identity" =~ ^[A-Fa-f0-9]{40}$ ]]; then
  echo 'Genau ein gültiges Zertifikat „Developer ID Application“ mit privatem Schlüssel für das Team erforderlich.' >&2
  exit 1
fi

app="$work/Dementia.app"
ditto "$source_app" "$app"
plist="$app/Contents/Info.plist"
[[ "$(plutil -extract CFBundleIdentifier raw "$plist")" == io.github.ebeneezer.dementia ]]
[[ "$(plutil -extract CFBundleExecutable raw "$plist")" == dementia ]]
codesign --verify --deep --strict "$app"
# Keep the tested capture permissions when replacing the ad hoc signature.
codesign --force --preserve-metadata=entitlements --options runtime --timestamp --sign "$identity" "$app"
codesign --verify --deep --strict "$app"
codesign --display --entitlements - "$app" > "$work/entitlements.plist"
for device in camera audio-input; do
  [[ "$(/usr/libexec/PlistBuddy -c "Print :com.apple.security.device.$device" "$work/entitlements.plist")" == true ]]
done
details=$(codesign --display --verbose=4 "$app" 2>&1)
grep -q '^Authority=Developer ID Application: ' <<< "$details"
grep -Fxq "TeamIdentifier=$APPLE_TEAM_ID" <<< "$details"
grep -q '^Timestamp=' <<< "$details"
grep -q 'flags=.*runtime' <<< "$details"

ditto -c -k --keepParent "$app" "$work/submission.zip"
result="$work/notary.json"
if ! xcrun notarytool submit "$work/submission.zip" --keychain-profile "$NOTARY_PROFILE" \
     --wait --output-format json > "$result" ||
   [[ "$(plutil -extract status raw "$result")" != Accepted ]]; then
  echo "Apple hat die Notarisierung nicht bestätigt." >&2
  plutil -extract id raw "$result" >&2 || true
  exit 1
fi
xcrun stapler staple "$app"
xcrun stapler validate "$app"
codesign --verify --deep --strict "$app"
spctl --assess --type execute --verbose=4 "$app"

# A ZIP cannot carry a stapled ticket itself. Repack the validated app.
ditto -c -k --keepParent "$app" "$work/Dementia-Mac.zip"
mv "$work/Dementia-Mac.zip" "$out/Dementia-Mac.zip"
shasum -a 256 "$out/Dementia-Mac.zip"

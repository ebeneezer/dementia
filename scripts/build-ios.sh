#!/bin/bash
# Build the embedded UI and Rust store, then link the matching ARM64 target.
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-device}" in
  device) target=aarch64-apple-ios; sdk=iphoneos; destination="generic/platform=iOS" ;;
  simulator) target=aarch64-apple-ios-sim; sdk=iphonesimulator; destination="generic/platform=iOS Simulator" ;;
  *) echo "Use device or simulator" >&2; exit 2 ;;
esac
export IPHONEOS_DEPLOYMENT_TARGET=18.0
export CARGO_TARGET_DIR="$PWD/target"
export IOS_VERSION="$(node -p "require('./src-tauri/tauri.conf.json').version")"
export IOS_BUILD="$(node -p "const [x,y,z]=process.env.IOS_VERSION.split('.').map(Number); x*1e6+y*1000+z")"
test "$IOS_VERSION" = "$(node -p "require('./package.json').version")"
test "$IOS_VERSION" = "$(sed -n 's/^version = "\(.*\)"/\1/p' src-tauri/Cargo.toml)"
npm run build
cargo rustc --locked -p dementia --lib --crate-type staticlib --release --target "$target" --features tauri/custom-protocol
(cd src-tauri/ios && xcodegen generate)
out="$PWD/target/ios-$sdk"
sign=(CODE_SIGNING_ALLOWED=NO)
if [[ "$sdk" == iphonesimulator ]]; then
  # The simulator needs Xcode's application-identifier for its Keychain.
  sign=(CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=-)
fi
xcodebuild -project src-tauri/ios/Dementia.xcodeproj -scheme Dementia -configuration Release \
  -destination "$destination" -derivedDataPath "$out" -sdk "$sdk" \
  ARCHS=arm64 ONLY_ACTIVE_ARCH=YES "${sign[@]}" build
app="$out/Build/Products/Release-$sdk/Dementia.app"
plist="$app/Info.plist"
test "$(plutil -extract CFBundleVersion raw "$plist")" = "$IOS_BUILD"
test "$(plutil -extract CFBundleShortVersionString raw "$plist")" = "$IOS_VERSION"
test "$(plutil -extract CFBundleIdentifier raw "$plist")" = io.github.ebeneezer.dementia
for usage in NSFaceIDUsageDescription NSCameraUsageDescription NSMicrophoneUsageDescription NSPhotoLibraryUsageDescription; do
  test -n "$(plutil -extract "$usage" raw "$plist")"
done
test -s "$app/Assets.car"
test -s "$app/de.lproj/InfoPlist.strings"
test -s "$app/en.lproj/InfoPlist.strings"
lipo "$app/Dementia" -verify_arch arm64
xcrun vtool -show-build "$app/Dementia"
if [[ "$sdk" == iphonesimulator ]]; then
  codesign --verify --strict "$app"
  bash scripts/test-ios.sh "$app" "$IOS_BUILD"
else
  xcrun vtool -show-build "$app/Dementia" | grep -Eq 'platform IOS$'
  stage="$(mktemp -d "$out/package.XXXXXXXX")"
  mkdir -p "$stage/Payload" artifacts
  ditto "$app" "$stage/Payload/Dementia.app"
  (cd "$stage" && zip -qr Dementia-iOS.ipa Payload)
  mv "$stage/Dementia-iOS.ipa" artifacts/
  shasum -a 256 artifacts/Dementia-iOS.ipa
fi

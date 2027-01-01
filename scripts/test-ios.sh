#!/bin/bash
set -euo pipefail
app="$1"
bundle=io.github.ebeneezer.dementia
# Use a fresh simulator for each run. Never touch an existing library.
runtime="$(xcrun simctl list runtimes available -j | python3 -c '
import sys,json
print(max((r for r in json.load(sys.stdin)["runtimes"] if ".iOS-" in r["identifier"] and r["isAvailable"]),key=lambda r:tuple(map(int,r["version"].split("."))))["identifier"])')"
device="$(xcrun simctl create "Dementia-$2" com.apple.CoreSimulator.SimDeviceType.iPhone-16-Pro "$runtime")"
trap 'xcrun simctl shutdown "$device" || true; xcrun simctl delete "$device"' EXIT
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
data="$(xcrun simctl get_app_container "$device" "$bundle" data)"
for phase in write read; do
  SIMCTL_CHILD_DEMENTIA_LOCAL_ONLY=1 SIMCTL_CHILD_DEMENTIA_IOS_TEST="$phase" \
    xcrun simctl launch "$device" "$bundle" -AppleLanguages '(en)' -AppleLocale en_US
  for i in {1..60}; do
    if [[ -s "$data/Documents/probe.txt" && "$(cat "$data/Documents/probe.txt")" == "OK Build $2" ]]; then break; fi
    sleep 1
  done
  cat "$data/Documents/probe.txt"
  echo
  test "$(cat "$data/Documents/probe.txt")" = "OK Build $2"
  mv "$data/Documents/probe.txt" "$data/Documents/$phase.txt"
  sleep 1
  xcrun simctl terminate "$device" "$bundle"
  find "$data/Library" -name '*.note' -exec shasum -a 256 {} + | sort > "$data/$phase.sha"
  test "$(wc -l < "$data/$phase.sha")" -eq 2
  if find "$data/Library" -name '*.note' -exec grep -a -l 'Dementia Offline 8427' {} + | grep -q .; then exit 1; fi
done
cmp "$data/write.sha" "$data/read.sha"
echo "iOS $2 simulator: encrypted note reopened, two records unchanged"

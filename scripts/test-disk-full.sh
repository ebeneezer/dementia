#!/bin/bash
# Build outside the private mount namespace so the compiler has normal scratch space.
set -euo pipefail
cd "$(dirname "$0")/.."
cargo test --locked -p dementia-core --test records --no-run
scratch=$(mktemp -d)
trap 'rmdir "$scratch"' EXIT
unshare --user --map-root-user --mount --propagation private sh -ec '
  mount -t tmpfs -o size=1m,nosuid,nodev,noexec tmpfs "$1"
  TMPDIR="$1" cargo test --locked -p dementia-core --test records -- \
    --ignored --exact full_disk_preserves_last_commit_and_allows_retry
' sh "$scratch"

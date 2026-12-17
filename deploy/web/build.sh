#!/usr/bin/env bash
# Builds the Bloom web app (`packages/frontend`) into packages/frontend/.bloom/dist/web and checks the result:
#
#   deploy/web/build.sh                      # BLOOM_CMD=bloom by default
#   RELEASE_SHA=<commit> deploy/web/build.sh # also writes /release.txt, the commit a deployment serves
#
# `--release` builds the production page. Oxy's API is the same in every build (bloom.json's `config.oxyApi`).
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$root/packages/frontend"
# shellcheck disable=SC2086 # BLOOM_CMD is a command line, split on purpose.
${BLOOM_CMD:-bloom} build web --renderer dom --release

dist="$root/packages/frontend/.bloom/dist/web"
worker="$root/packages/frontend/.bloom/dist/web-worker/index.js"
for file in "$dist/index.html" "$dist/entry.js" "$dist/bloom.css" "$worker"; do
  [ -f "$file" ] || { echo "build.sh: $file was not written" >&2; exit 1; }
done
# The API's address is in whichever of the build's scripts holds the module that names it (the entry, or a chunk of it).
grep -a -q 'https://api.oxy.so' "$dist"/*.js || { echo "build.sh: the page does not read https://api.oxy.so" >&2; exit 1; }
# No React in a page that claims to have none.
if grep -a -q -E 'react-dom|react-native|react/jsx|jsx-runtime|jsxDEV|__REACT_' "$dist"/*.js; then
  echo "build.sh: the bundle names React" >&2
  exit 1
fi
# The commit this build is, served as /release.txt: the deploy's smoke reads it back, and the cutover tells which build is live.
if [ -n "${RELEASE_SHA:-}" ]; then
  [[ "$RELEASE_SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "build.sh: RELEASE_SHA is not a commit" >&2; exit 1; }
  printf '%s\n' "$RELEASE_SHA" >"$dist/release.txt"
fi
echo "build.sh: $(find "$dist" -type f | wc -l | tr -d ' ') files, $(du -sh "$dist" | cut -f1), in $dist"

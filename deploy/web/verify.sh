#!/usr/bin/env bash
# Checks a deployed Inbosh web app with curl alone, as main's deploy.yml checked inbo.sh after each Expo release: the build is
# the one deployed (/release.txt), the page loads its entry and carries the policy that reaches Oxy and Alia, the crawler
# files are files, a mailbox address is the app's page, an unknown one a real 404, a missing chunk a 404, and a beta is
# kept out of search results.
#
#   deploy/web/verify.sh beta.inbo.sh                     # as the host resolves
#   RELEASE_SHA=<commit> deploy/web/verify.sh inbo.sh     # and that commit is the one served
#
# Exits 1 when anything differs. A zone's bot protection that answers a challenge (403) shows here as a failure of that path.
set -uo pipefail
host="${1:?usage: verify.sh <host>}"
failed=0
bad() { echo "  FAIL $*"; failed=1; }
c() { curl --max-time 30 -s "$@"; }
# A query no cache has seen, so the edge answers this deployment and not a copy of the last one.
fresh="build=${RELEASE_SHA:-$(date +%s)}"

if [[ -n "${RELEASE_SHA:-}" ]]; then
  release="$(c "https://$host/release.txt?$fresh" | tr -d '[:space:]')"
  echo "/release.txt -> $release"
  [[ "$release" == "$RELEASE_SHA" ]] || bad "/release.txt is '$release', not $RELEASE_SHA"
fi

headers="$(c -D - -o /dev/null "https://$host/?$fresh" | tr -d '\r')"
echo "$headers" | grep -i -E '^HTTP|^content-type|^x-robots-tag' | sed 's/^/  \/ /'
page="$(c "https://$host/?$fresh")"
grep -q '/entry.js' <<<"$page" || bad "/ does not load /entry.js"
grep -q -E '<title>[^<]*Inbosh' <<<"$page" || bad "/ has no Inbosh title"
csp="$(grep -i '^content-security-policy:' <<<"$headers" || true)"
for source in https://api.oxy.so wss://api.oxy.so https://api.gemies.ai wss://api.gemies.ai; do
  grep -qF "$source" <<<"$csp" || bad "the page's policy does not allow $source"
done
if [[ "$host" == beta.* ]]; then
  grep -q -i '^x-robots-tag: noindex, nofollow' <<<"$headers" || bad "the beta's page is not noindex"
else
  grep -q -i '^x-robots-tag:' <<<"$headers" && bad "the home page is not indexable"
fi

expect() {
  local got
  got="$(c -o /dev/null -w '%{http_code} %{content_type}' "https://$host$1?$fresh")"
  echo "$1 -> $got"
  # shellcheck disable=SC2053 # $2 is a pattern on purpose.
  [[ "$got" == $2 ]] || bad "$1 answered '$got', expected '$2'"
}
expect /robots.txt '200 text/plain*'
expect /sitemap.xml '200 application/xml*'
expect /llms.txt '200 text/plain*'
expect /manifest.webmanifest '200 application/manifest+json*'
expect /sw.js '200 *javascript*'
expect /sent '200 text/html*'
robots="$(c -D - -o /dev/null "https://$host/sent?$fresh" | tr -d '\r' | grep -i '^x-robots-tag:' || true)"
echo "/sent robots -> ${robots:-none}"
if [[ "$host" != beta.* ]]; then
  grep -q -i 'noindex, follow' <<<"$robots" || bad "/sent is not noindex, follow"
fi
expect /conversation/smoke '200 text/html*'
expect /zzz-not/a-page '404 text/html*'
expect /chunk-notthere.js '404 text/plain*'
exit "$failed"

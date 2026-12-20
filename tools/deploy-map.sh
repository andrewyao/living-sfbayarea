#!/bin/sh
# Build the map-only site (no live data) and publish it at andrewyao.app/live-sf.
#   tools/deploy-map.sh           build and publish
#   tools/deploy-map.sh build     build only, into out/map-only
set -eu
cd "$(dirname "$0")/.."
export CITY=sfbay MAP_ONLY=1 BASE_PATH=/live-sf/ PUBLIC_URL=https://andrewyao.app/live-sf
SITE=out/map-only
rm -rf "$SITE"
export OUT_DIR="$SITE/live-sf"
npm run build
node tools/pack-map.mjs "$SITE" "$BASE_PATH"
[ "${1:-}" = build ] || npx --yes wrangler@4 deploy -c deploy/cloudflare/wrangler.toml

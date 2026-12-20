#!/bin/sh
# Build the Bay Area site (plain files and the live-data Worker) and publish it at andrewyao.app/living-sfbayarea.
#   tools/deploy-map.sh           build and publish
#   tools/deploy-map.sh build     build only, into out/map-only
set -eu
cd "$(dirname "$0")/.."
export CITY=sfbayarea LIVE_DATA=poll BASE_PATH=/living-sfbayarea/ PUBLIC_URL=https://andrewyao.app/living-sfbayarea
SITE=out/map-only
rm -rf "$SITE"
export OUT_DIR="$SITE/living-sfbayarea"
npm run build
node tools/pack-map.mjs "$SITE" "$BASE_PATH"
# addresses the site had before
for old in live-sf live-sfbay; do printf '/%s %s 301\n/%s/* %s:splat 301\n' "$old" "$BASE_PATH" "$old" "$BASE_PATH"; done > "$SITE/_redirects"
[ "${1:-}" = build ] && exit
city=$(node -p 'JSON.stringify(JSON.parse(fs.readFileSync(`cities/${process.env.CITY}/city.json`, "utf8")))')
npx --yes wrangler@4 deploy -c deploy/cloudflare/wrangler.toml --define "__CITY__:$city"

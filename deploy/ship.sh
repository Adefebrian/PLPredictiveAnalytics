#!/bin/bash
# Puts the site on Cloudflare Workers. Run by its owner; asks once before anything leaves this machine.
#   bash deploy/ship.sh            export, check, ask, publish
#   bash deploy/ship.sh check      export and check only
# The live forecast is not part of it: .github/workflows/live.yml sends that up after every match.
set -euo pipefail
cd "$(dirname "$0")/.."
SITE=deploy/site; WRANGLER="npx --yes wrangler@4.177.0"; export WRANGLER_SEND_METRICS=false

echo "1/3 Writing the site"; (cd prototype && bun run build >/dev/null && bun tools/export.ts ../$SITE && bun build edge/worker.ts --target=browser --format=esm --minify --outfile=../deploy/edge/worker.js)
echo "2/3 Checking what is in it"; bun deploy/scan.ts $SITE
[ "${1:-}" = check ] && exit 0
MODEL=$(basename "$(readlink data/forecast/published)")
echo "3/3 Forecast $MODEL goes to pl.adefebrian.com."
read -r -p "Publish it now? Everybody can see it afterwards. [y/N] " yes; [ "$yes" = y ] || { echo "Nothing was sent."; exit 0; }
# The message is given here, because wrangler would otherwise send the last commit message of a surrounding repository.
$WRANGLER deploy --config deploy/wrangler.jsonc --message "PL forecast $MODEL"

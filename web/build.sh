#!/usr/bin/env bash
# Builds the website version of PayPlan (a public web address, no Claude
# login) into web-build/dist: index.html, assets/, icons and app manifest.
#   It reuses claude-web/ArtifactGate.jsx, storage.js, accounts.js and
#   gmailScan.js, the Gmail parser in server/, and
#   your src/ screens unchanged; web/ supplies what differs (web/site.js,
#   web/browserDb.js, web/main.jsx, the # page addresses and the icons).
# Usage: bash web/build.sh <folder that has node_modules, src/ and public/>
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SHARED="$HERE/../claude-web"
PROJECT="${1:?give the project folder that has node_modules}"
WORK="$PROJECT/web-build"

rm -rf "$WORK"
mkdir -p "$WORK"
cp "$SHARED"/{ArtifactGate.jsx,storage.js,accounts.js,gmailScan.js} "$WORK"/
cp "$HERE"/{index.html,main.jsx,site.js,browserDb.js,gmailBrowser.js,googleConfig.js,router-shim.js,phoneUsage.js,vite.config.js} "$WORK"/
cp -r "$HERE/public" "$WORK/public"

# The Gmail parser, as an ES module (same file your backend uses)
python3 - "$PROJECT/server/gmailSubscriptionParser.cjs" "$WORK/parser.mjs" <<'PY'
import re, sys
src = open(sys.argv[1]).read()
src = src.replace("'use strict';", "")
src, n = re.subn(r"module\.exports\s*=\s*\{", "export {", src)
assert n == 1, "module.exports not found"
open(sys.argv[2], "w").write(src)
PY

# For a test build only: PAYPLAN_GOOGLE_CLIENT_ID=... bash web/build.sh <folder>
if [ -n "${PAYPLAN_GOOGLE_CLIENT_ID:-}" ]; then
  sed -i "s|export const GOOGLE_CLIENT_ID = \".*\";|export const GOOGLE_CLIENT_ID = \"$PAYPLAN_GOOGLE_CLIENT_ID\";|" "$WORK/googleConfig.js"
fi

(cd "$PROJECT" && npx vite build --config web-build/vite.config.js --logLevel warn)

# GitHub Pages: serve the files as they are
touch "$WORK/dist/.nojekyll"
echo "built $WORK/dist"
ls -la "$WORK/dist" "$WORK/dist/assets"

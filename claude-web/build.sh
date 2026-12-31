#!/usr/bin/env bash
# Builds the Claude-hosted version of PayPlan into ONE html file: dist/decivio.html
#   1. turns server/gmailSubscriptionParser.cjs into an ES module (parser.mjs)
#   2. builds with Vite (uses your src/ screens unchanged)
#   3. puts the JavaScript and CSS inside the html file
# Usage: bash claude-web/build.sh <folder that has node_modules, src/ and server/>
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PROJECT="${1:?give the project folder that has node_modules}"
WORK="$PROJECT/claude-web"

rm -rf "$WORK"
mkdir -p "$WORK"
cp "$HERE"/{index.html,main.jsx,ArtifactGate.jsx,site.js,storage.js,accounts.js,gmailScan.js,router-shim.js,vite.config.js} "$WORK"/

python3 - "$PROJECT/server/gmailSubscriptionParser.cjs" "$WORK/parser.mjs" <<'PY'
import re, sys
src = open(sys.argv[1]).read()
src = src.replace("'use strict';", "")
src, n = re.subn(r"module\.exports\s*=\s*\{", "export {", src)
assert n == 1, "module.exports not found"
open(sys.argv[2], "w").write(src)
PY

(cd "$PROJECT" && npx vite build --config claude-web/vite.config.js --logLevel warn)

python3 - "$WORK/dist" <<'PY'
import glob, os, re, sys
dist = sys.argv[1]
html = open(os.path.join(dist, "index.html")).read()

def inline_js(match):
    path = os.path.join(dist, match.group(1).lstrip("./"))
    code = open(path).read().replace("</script", "<\\/script").replace("<!--", "<\\!--")
    return '<script type="module">' + code + "</script>"

def inline_css(match):
    path = os.path.join(dist, match.group(1).lstrip("./"))
    return "<style>" + open(path).read().replace("</style", "<\\/style") + "</style>"

html, js = re.subn(r'<script type="module" crossorigin src="([^"]+)"></script>', inline_js, html)
html, css = re.subn(r'<link rel="stylesheet" crossorigin href="([^"]+)">', inline_css, html)
assert js == 1 and css == 1, (js, css)
# keep the loading message first, scripts last in <body>
script = re.search(r'<script type="module">.*?</script>', html, re.S).group(0)
html = html.replace(script, "")
html = html.replace("</body>", script + "\n</body>")
open(os.path.join(dist, "decivio.html"), "w").write(html)
print("built", os.path.join(dist, "decivio.html"), len(html), "bytes")
PY

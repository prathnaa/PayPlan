#!/usr/bin/env bash
# Makes the Safari extension zip. It shares lib.js, popup.* and the icon with browser-extension/.
# Usage: bash safari-extension/build.sh <output.zip>
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$(realpath -m "$1")"
W="$(mktemp -d)"
cp "$HERE"/../browser-extension/{lib.js,popup.js,popup.html,icon.png,bridge.js} "$W"/
cp "$HERE"/{background.js,content.js} "$W"/
# The pages the tracker runs on come from the same list of sites.
node --input-type=module - "$HERE" "$W" <<'JS'
import { readFileSync, writeFileSync } from "node:fs";
const [here, work] = process.argv.slice(2);
const { SITES } = await import(`${work}/lib.js`);
const manifest = JSON.parse(readFileSync(`${here}/manifest.json`, "utf8"));
manifest.content_scripts[0].matches = [...new Set(SITES.map(([, a]) => `*://*.${a.split("/")[0]}/*`))];
writeFileSync(`${work}/manifest.json`, JSON.stringify(manifest, null, 2));
// Custom websites are not tracked in Safari, so hide that form.
const page = readFileSync(`${work}/popup.html`, "utf8");
writeFileSync(`${work}/popup.html`, page.replace("<details>", "<details hidden>"));
JS
rm -f "$OUT"
(cd "$W" && zip -q "$OUT" *)
rm -rf "$W"
echo "built $OUT"

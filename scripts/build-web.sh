#!/usr/bin/env bash
# Builds the web version (PWA) into dist-web/, ready for GitHub Pages.
#
# Expo exports the app; then what the bundler cannot do: MapLibre's worker
# beside the page, the map's fonts as glyphs/<font>/<range>.pbf, the icon and
# the manifest for "Add to Home Screen" (iPhone) / "Install" (Android, Windows),
# and 404.html so any address under the site opens the app.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=dist-web
rm -rf "$OUT"
npx expo export -p web --output-dir "$OUT"

cp node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs "$OUT/"

for f in assets/glyphs/*.pbf; do
  base=$(basename "$f" .pbf)            # Noto_Sans_Regular_0-255
  range=${base##*_}                     # 0-255
  stack=${base%_*}; stack=${stack//_/ } # Noto Sans Regular
  mkdir -p "$OUT/glyphs/$stack"
  cp "$f" "$OUT/glyphs/$stack/$range.pbf"
done

python3 - "$OUT" <<'PY'
import json, sys
from PIL import Image
out = sys.argv[1]
icon = Image.open("assets/icon.png").convert("RGBA")
for size in (180, 192, 512):
    icon.resize((size, size), Image.LANCZOS).save(f"{out}/icon-{size}.png")
json.dump({
    "name": "PalmMap",
    "short_name": "PalmMap",
    "start_url": ".",
    "scope": ".",
    "display": "standalone",
    "background_color": "#FFFFFF",
    "theme_color": "#2456A4",
    "icons": [
        {"src": "icon-192.png", "sizes": "192x192", "type": "image/png"},
        {"src": "icon-512.png", "sizes": "512x512", "type": "image/png"},
    ],
}, open(f"{out}/manifest.json", "w"), indent=1)
path = f"{out}/index.html"
html = open(path, encoding="utf-8").read()
head = (
    '<link rel="manifest" href="manifest.json">'
    '<link rel="apple-touch-icon" href="icon-180.png">'
    '<meta name="apple-mobile-web-app-capable" content="yes">'
    '<meta name="mobile-web-app-capable" content="yes">'
    '<meta name="apple-mobile-web-app-title" content="PalmMap">'
    '<meta name="apple-mobile-web-app-status-bar-style" content="default">'
    '<meta name="theme-color" content="#2456A4">'
    "<style>input,textarea{outline:none}</style>"
    '<meta name="referrer" content="strict-origin-when-cross-origin">'
)
html = html.replace("</head>", head + "</head>", 1)
# The map fills the screen; no page scroll or zoom on a phone.
html = html.replace('content="width=device-width, initial-scale=1"',
                    'content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover"')
open(path, "w", encoding="utf-8").write(html)
open(f"{out}/404.html", "w", encoding="utf-8").write(html)
PY
touch "$OUT/.nojekyll"
echo "Web version in $OUT"

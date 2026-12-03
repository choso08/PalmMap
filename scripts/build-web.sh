#!/usr/bin/env bash
# Builds the web version (PWA) into dist-web/, ready for GitHub Pages.
#
# Expo exports the app; then what the bundler cannot do: MapLibre's worker
# beside the page, the map's fonts as glyphs/<font>/<range>.pbf, the icon and
# the manifest for "Add to Home Screen" (iPhone) / "Install" (Android, Windows),
# 404.html so any address under the site opens the app, a service worker so
# the app itself opens with no network, and (with HORARIOS=1) a copy of the
# published timetables beside the page — a browser may not read GitHub Release
# downloads.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=dist-web
rm -rf "$OUT"
node scripts/web-icons.js
npx expo export -p web --output-dir "$OUT"

cp node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs "$OUT/"

for f in assets/glyphs/*.pbf; do
  base=$(basename "$f" .pbf)            # Noto_Sans_Regular_0-255
  range=${base##*_}                     # 0-255
  stack=${base%_*}; stack=${stack//_/ } # Noto Sans Regular
  mkdir -p "$OUT/glyphs/$stack"
  cp "$f" "$OUT/glyphs/$stack/$range.pbf"
done

if [ "${HORARIOS:-0}" = 1 ]; then
  # horarios.json and the v2 files (what this app reads), from the Release.
  mkdir -p "$OUT/horarios"
  base=https://github.com/choso08/PalmMap/releases/download/horarios
  curl -fsSL --retry 3 "$base/horarios.json" -o "$OUT/horarios/horarios.json"
  python3 -c "
import json, sys
for e in json.load(open(sys.argv[1]))['horarios']:
    print(e.get('ficheiro2') or e['ficheiro'])
" "$OUT/horarios/horarios.json" | while read -r name; do
    case "$name" in */*|..*|'') continue ;; esac  # plain file names only
    curl -fsSL --retry 3 "$base/$name" -o "$OUT/horarios/$name"
  done
  du -sh "$OUT/horarios"
fi

python3 - "$OUT" <<'PY'
import json, sys
from PIL import Image
out = sys.argv[1]
# Home-screen icons are full squares with no transparency: iOS cuts its own
# rounded corners and paints anything see-through black, so the APK's icon
# (rounded, transparent corners) showed black corners. Built from the adaptive
# icon's two layers, the palm a little larger, as the APK's icon shows it.
back = Image.open("assets/android-icon-background.png").convert("RGBA")
front = Image.open("assets/android-icon-foreground.png").convert("RGBA").resize(back.size, Image.LANCZOS)
full = Image.alpha_composite(back, front).convert("RGB")
w, h = full.size
cut = int(w * 0.11)
home = full.crop((cut, cut, w - cut, h - cut))
for size in (180, 192, 512):
    home.resize((size, size), Image.LANCZOS).save(f"{out}/icon-{size}.png")
# Elsewhere (a computer's taskbar, a browser tab, the "any" icons) a white
# square with hard corners stood out against the dark Windows taskbar
# (author's screenshot, 2 December 2026): those get the same picture with
# rounded, transparent corners, as the APK's own icon.
from PIL import ImageDraw
for size in (32, 192, 512):
    picture = home.resize((size, size), Image.LANCZOS).convert("RGBA")
    big = size * 4
    mask = Image.new("L", (big, big), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, big - 1, big - 1), radius=int(big * 0.22), fill=255)
    picture.putalpha(mask.resize((size, size), Image.LANCZOS))
    picture.save(f"{out}/icon-round-{size}.png")
# Android's "Install app" masks the icon itself: the whole square, palm in the
# safe zone.
full.resize((512, 512), Image.LANCZOS).save(f"{out}/icon-maskable-512.png")
json.dump({
    "name": "PalmMap",
    "short_name": "PalmMap",
    "start_url": ".",
    "scope": ".",
    "display": "standalone",
    "background_color": "#FFFFFF",
    "theme_color": "#2456A4",
    "icons": [
        {"src": "icon-round-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any"},
        {"src": "icon-round-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any"},
        {"src": "icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"},
    ],
}, open(f"{out}/manifest.json", "w"), indent=1)
path = f"{out}/index.html"
html = open(path, encoding="utf-8").read()
head = (
    '<link rel="manifest" href="manifest.json">'
    '<link rel="apple-touch-icon" href="icon-180.png">'
    '<link rel="icon" type="image/png" sizes="32x32" href="icon-round-32.png">'
    '<link rel="icon" type="image/png" sizes="192x192" href="icon-round-192.png">'
    '<meta name="apple-mobile-web-app-capable" content="yes">'
    '<meta name="mobile-web-app-capable" content="yes">'
    '<meta name="apple-mobile-web-app-title" content="PalmMap">'
    '<meta name="apple-mobile-web-app-status-bar-style" content="default">'
    '<meta name="theme-color" content="#2456A4">'
    "<style>input,textarea{outline:none}</style>"
    '<meta name="referrer" content="strict-origin-when-cross-origin">'
    "<script>if('serviceWorker' in navigator)"
    "addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}))</script>"
)
html = html.replace("</head>", head + "</head>", 1)
# The map fills the screen; no page scroll or zoom on a phone.
html = html.replace('content="width=device-width, initial-scale=1"',
                    'content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover"')
open(path, "w", encoding="utf-8").write(html)
open(f"{out}/404.html", "w", encoding="utf-8").write(html)
PY
# The service worker: the page and its files kept so the app opens offline.
# The page and the timetable list ask the network first (a new version shows
# at once) and fall back to the kept copy; files whose names carry a hash, the
# fonts and icons come from the copy. Timetable files are not kept here: the
# app stores the ones it downloads itself.
# The icons and manifest count too: they are served from the kept copy, so a
# change to them alone would otherwise never reach a phone.
version=$(cat "$OUT"/_expo/static/js/web/*.js "$OUT"/icon-*.png "$OUT"/manifest.json | sha256sum | cut -c1-12)
cat > "$OUT/sw.js" <<JS
const CACHE = 'palmmap-$version';
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', 'maplibre-gl-worker.mjs', 'manifest.json'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (/\/horarios\/.+\.json\$/.test(url.pathname) && !url.pathname.endsWith('/horarios.json')) return;
  const fresh = e.request.mode === 'navigate' || url.pathname.endsWith('.json') || url.pathname.endsWith('/');
  const fromNetwork = () => fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return r;
  });
  e.respondWith(fresh
    ? fromNetwork().catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./')))
    : caches.match(e.request).then((r) => r || fromNetwork()));
});
JS
# The published version, for a home-screen app to compare with its own
# (`src/services/webUpdate.ts`).
if [ -n "${EXPO_PUBLIC_WEB_VERSION:-}" ]; then
  printf '{"version":"%s"}\n' "$EXPO_PUBLIC_WEB_VERSION" > "$OUT/version.json"
fi
touch "$OUT/.nojekyll"
echo "Web version in $OUT"

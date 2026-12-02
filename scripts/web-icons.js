#!/usr/bin/env node
// The icons the web version draws as SVG (src/web/iconPaths.json).
//
// On the web the app's icons came from the MaterialCommunityIcons font, and a
// browser that blocks pages' own fonts — Firefox's "Allow pages to choose their
// own fonts" off, uBlock Origin's "Block remote fonts" — drew every icon as a
// box with its code (author's screenshots, 2 December 2026). The same icons
// exist as SVG paths in @mdi/js; only those the code names are kept: every
// quoted string in App.tsx and src/ that is an icon name. Run again after
// using a new icon (build-web.sh runs it before each export).
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const glyphs = require('@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialCommunityIcons.json');
const mdi = require('@mdi/js');

const files = [path.join(root, 'App.tsx')];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (/\.(tsx?|json)$/.test(entry.name) && entry.name !== 'iconPaths.json') {
      files.push(full);
    }
  }
})(path.join(root, 'src'));

const names = new Set();
for (const file of files) {
  const text = fs.readFileSync(file, 'utf8');
  for (const m of text.matchAll(/['"`]([a-z0-9]+(?:-[a-z0-9]+)*)['"`]/g)) {
    if (m[1] in glyphs) {
      names.add(m[1]);
    }
  }
}

const out = {};
const missing = [];
for (const name of [...names].sort()) {
  const key = 'mdi' + name.split('-').map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');
  if (mdi[key]) {
    out[name] = mdi[key];
  } else {
    missing.push(name);
  }
}
fs.writeFileSync(path.join(root, 'src/web/iconPaths.json'), JSON.stringify(out) + '\n');
console.log(`web icons: ${Object.keys(out).length} drawn as SVG${missing.length ? `, from the font: ${missing.join(', ')}` : ''}`);

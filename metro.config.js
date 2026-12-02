// Configuration for Expo's bundler.
//
// The `.pmtiles` file is a whole country's map and the `.pbf` files are the
// map's fonts. Neither extension is recognised out of the box — without this,
// the bundler tried to read them as code and the build failed.
//
// On web, the native map library has no build: `src/web/maplibre.tsx` stands
// in for it, on MapLibre GL JS (the web version, December 2026); and
// `src/web/fileSystem.ts` for expo-file-system, which throws in a browser.

const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

config.resolver.assetExts.push('pmtiles', 'pbf');

const WEB_STAND_INS = {
  '@maplibre/maplibre-react-native': path.join(__dirname, 'src/web/maplibre.tsx'),
  'expo-file-system': path.join(__dirname, 'src/web/fileSystem.ts'),
  'expo-file-system/legacy': path.join(__dirname, 'src/web/fileSystem.ts'),
  // Icons as SVG: a browser blocking pages' fonts drew them as boxes.
  '@expo/vector-icons/MaterialCommunityIcons': path.join(__dirname, 'src/web/MaterialCommunityIcons.tsx'),
};
const resolveDefault = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === 'web' && WEB_STAND_INS[moduleName]) {
    return { type: 'sourceFile', filePath: WEB_STAND_INS[moduleName] };
  }
  return (resolveDefault ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;

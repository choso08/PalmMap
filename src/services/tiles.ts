import { OfflineManager, TransformRequestManager } from '@maplibre/maplibre-react-native';
import { t } from '../i18n';
import type { StyleSpecification } from '@maplibre/maplibre-react-native';

import { ON_WEB, USER_AGENT } from './config';
import { glyphsTemplate, localStyleSource, type OfflineRegion } from './offlineMap';
import type { MapType, SatelliteDetail } from '../settings';
import { buildVectorStyle, regionMinZoom } from './vectorStyle';

/**
 * Configuration of the map tiles (the images that make up the map on screen).
 */

/**
 * Makes tile requests carry our User-Agent, as OpenStreetMap requires. Call
 * once, at app start-up.
 */
export function configureTileRequests(): void {
  TransformRequestManager.addHeader({
    id: 'user-agent',
    name: 'User-Agent',
    value: USER_AGENT,
  });

}

/**
 * Sets how much of the map already seen is kept on the phone.
 *
 * This is ordinary caching: only what the person actually got to see is kept,
 * as they see it. **It is not downloading an area** — OpenStreetMap's rules
 * expressly forbid fetching tiles ahead of time for offline use.
 *
 * There is no way to say "keep it for a month": MapLibre's API only has size.
 * In practice size governs time — when it fills up, it discards what has gone
 * unseen the longest. The bigger it is, the longer the areas one has passed
 * through stay available.
 */
/**
 * How much of the map already seen is kept, in megabytes. It used to be a
 * setting (off to 1 GB); the author removed it — the country maps are what
 * works offline. It is not zero on purpose: OpenStreetMap's tile usage policy
 * asks apps to cache, and without it every pan would ask their volunteers'
 * servers again for what was on screen a minute ago.
 */
export const MAP_CACHE_MB = 250;

export function setMapCacheSize(megabytes: number): void {
  void OfflineManager.setMaximumAmbientCacheSize(megabytes * 1024 * 1024).catch(
    () => undefined,
  );

  // With the size at zero, what was already there would stay stored. Whoever
  // turns this off wants the space back, so it is emptied along the way.
  if (megabytes === 0) {
    void OfflineManager.clearAmbientCache().catch(() => undefined);
  }
}

/**
 * The last zoom level actually fetched from the server.
 *
 * Above this MapLibre enlarges this level's tiles instead of requesting new
 * ones. It gets a little less sharp when zooming in a lot, but there are two
 * big advantages:
 *
 * - **Offline:** the higher levels work from the tiles of this one, which are
 *   already cached. Without this, zooming in without network gave a blank map.
 * - **Fewer requests:** each extra zoom level quadruples the number of tiles.
 *   Cutting two levels removes about sixteen times the load put on the
 *   OpenStreetMap server, which runs on donations.
 *
 * **Why it is at 18 and not lower.** At 17 the tiles' lettering became huge and
 * blurry as soon as one zoomed in a bit further: the names are drawn into the
 * image, so enlarging the map enlarges them too. 18 halves that enlargement and
 * is the compromise that is bearable to look at.
 *
 * This does not happen with downloaded maps: there the text is drawn by us, at
 * the right size, whatever the zoom. One more reason to download the country.
 */
const MAX_TILE_ZOOM = 18;

/**
 * The colour under the tiles, for when they do not arrive.
 *
 * Without this, a missing tile shows the void, which MapLibre draws black.
 * That is what caused the "everything goes black" when zooming out without
 * network. With a colour underneath, a missing tile looks like a map still
 * loading instead of a fault.
 */
const EMPTY_LIGHT = '#F4F4F1';
const EMPTY_DARK = '#111214';

function rasterStyle(
  tiles: string[],
  attribution: string,
  maxzoom = MAX_TILE_ZOOM,
  paint?: Record<string, number>,
  background = EMPTY_LIGHT,
): StyleSpecification {
  return {
    version: 8,
    // The image styles declare the fonts too. Without this, writing a
    // business's name over the map drew nothing — which is what happened the
    // first time it was tried.
    glyphs: glyphsTemplate(),
    sources: {
      base: {
        type: 'raster',
        tiles,
        tileSize: 256,
        maxzoom,
        attribution,
      },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': background } },
      { id: 'base', type: 'raster', source: 'base', ...(paint ? { paint } : {}) },
    ],
  };
}

/** The tile addresses, kept apart: the downloaded map also uses them when zoomed out. */
const OSM_TILES = ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'];
/**
 * The dark map is OpenStreetMap's own tiles, inverted by MapLibre.
 *
 * It used to be CARTO's "dark matter"; in November 2026 their tiles started
 * coming back stamped "API KEY REQUIRED" (the author's photo, on a phone without
 * them in cache). An API key is against the project's rules, so the dark map is
 * now made on the phone: a brightness range given upside down
 * (`raster-brightness-min` above `-max`) inverts the image — the white
 * background goes dark, the black names go light — and turning the hue half a
 * circle puts the colours back (water blue, parks green). No new service, and
 * the same tiles as the light map, so they share the cache.
 *
 * The ends are not 1 and 0: pure black behind pure white names was hard on the
 * eyes at night; these keep a dark grey background and light grey text.
 */
const DARK_PAINT = {
  'raster-brightness-min': 0.92,
  'raster-brightness-max': 0.06,
  'raster-hue-rotate': 180,
  'raster-saturation': -0.35,
  'raster-contrast': 0.08,
};

/**
 * Light map: OpenStreetMap tiles.
 *
 * Note: `tile.openstreetmap.org` is used directly. The old form with
 * subdomains (`a.`, `b.`, `c.`) is discouraged by OpenStreetMap itself.
 */
const LIGHT_STYLE = rasterStyle(OSM_TILES, '© OpenStreetMap');

const DARK_STYLE = rasterStyle(
  OSM_TILES,
  '© OpenStreetMap',
  MAX_TILE_ZOOM,
  DARK_PAINT,
  EMPTY_DARK,
);

/**
 * Satellite imagery: Sentinel-2 cloudless, by EOX.
 *
 * It is a mosaic from the Sentinel-2 satellite, of the European Union's
 * Copernicus programme, with the clouds removed. It is free, with no API keys,
 * under a Creative Commons licence — it fits the project's rules.
 *
 * **The detail has a physical limit.** Sentinel-2 sees the Earth at 10 metres
 * per pixel, which corresponds roughly to zoom 14. The coast, the forest, the
 * plantations and open land can be seen; individual houses cannot. This is not
 * a limitation of the code: it is what the satellite can see, and there is no
 * free, worldwide source that sees better.
 *
 * `maxzoom` stays at 14 on purpose: above that MapLibre enlarges what it
 * already has, instead of requesting tiles that bring no more information.
 *
 * The attribution is required by the licence and has to appear exactly as it
 * is here.
 */
const SATELLITE_STYLE = rasterStyle(
  ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg'],
  'Sentinel-2 cloudless por EOX IT Services GmbH (contém dados Copernicus Sentinel modificados 2025)',
  14,
);

/**
 * Official orthophotos from Portugal's Directorate-General for the Territory
 * (DGT), **Portugal only**.
 *
 * Sentinel-2 sees at 10 metres per pixel. These are high-resolution images
 * published by the State as open data, and they see at under a metre — enough
 * to tell houses, cars and road markings apart. It is the only way to get more
 * detail without paying and without API keys.
 *
 * **It goes on top of Sentinel-2, not instead of it.** That solves two things
 * at once: outside Portugal the whole world is still visible, and if this
 * service is down or changes address, what appears is the usual imagery
 * instead of an empty screen.
 *
 * They are very-high-resolution 2023 images from the Pléiades-Neo satellite,
 * published by the DGT for the whole of mainland Portugal.
 *
 * **Mind the layer name.** This service publishes two, and the difference is
 * not cosmetic:
 *
 * - `ortoSat2023-CorVerdadeira` — true colour, as the eye sees it. **This is
 *   the one.**
 * - `ortoSat2023-FalsaCor` — near infrared in place of red. It is for studying
 *   vegetation, and **turns every field and every tree bright red**. That is
 *   what happened the first time: asking only for `ortoSat2023` gave this one.
 *
 * The name could not be read from here — the development environment cannot
 * reach this server. It came from the DGT's own documentation.
 */
/**
 * **JPEG where there is imagery, transparent PNG where there is none**
 * (`image/vnd.jpeg-png8`, MapServer's; both services take it). Plain JPEG
 * answers outside each country's coverage with an opaque square — **white** from
 * the DGT over Spain and the sea, dark from the PNOA, and the PNOA even sends a
 * blurry low-resolution picture over Portugal — so the two could not be stacked,
 * and the DGT's white squares were already on the map along the border. Plain
 * PNG fixes that at three to ten times the weight (Lisbon 255 KB against 107 KB;
 * Badajoz 752 KB against 66 KB). This one weighs what the JPEG weighs over
 * imagery and 139 bytes over nothing (probed, `sondar: ortho_formats`).
 */
const ORTHO_FORMAT = '&FORMAT=image/vnd.jpeg-png8&TRANSPARENT=true';

const DGT_ORTOS =
  'https://ortos.dgterritorio.gov.pt/wms/ortosat2023' +
  '?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap' +
  '&LAYERS=ortoSat2023-CorVerdadeira&STYLES=' +
  '&CRS=EPSG:3857&BBOX={bbox-epsg-3857}' +
  // 512 pixels for a square drawn at 256: each tile arrives with double the
  // resolution on each side, that is four times as many pixels. On a phone
  // screen, which already has two or three dots per pixel, the difference
  // shows.
  //
  // This beats requesting one more zoom level: the same detail with a quarter
  // of the requests made to a public service.
  '&WIDTH=512&HEIGHT=512' +
  ORTHO_FORMAT;

/**
 * Spain's aerial orthophotos: the IGN's PNOA, "máxima actualidad" — the newest
 * flight of each area, 15–25 cm per pixel, mainland, Balearics, Canaries, Ceuta
 * and Melilla. CC BY 4.0 (`scne.es`), "no conditions apply" in the service's
 * own capabilities (probed 17 November 2026, `sondar: pnoa`). Its WMTS sends
 * only JPEG or PNG; the WMS below takes `ORTHO_FORMAT` too.
 */
const PNOA_ORTOS =
  'https://www.ign.es/wms-inspire/pnoa-ma' +
  '?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap' +
  '&LAYERS=OI.OrthoimageCoverage&STYLES=' +
  '&CRS=EPSG:3857&BBOX={bbox-epsg-3857}' +
  '&WIDTH=512&HEIGHT=512' +
  ORTHO_FORMAT;

/** A WMS GetMap address at the app's tile size, in a given format. */
function wmsTiles(base: string, layer: string, format: string, size = 512): string {
  return (
    `${base}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${encodeURIComponent(layer)}` +
    `&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=${size}&HEIGHT=${size}` +
    `&FORMAT=${format}&TRANSPARENT=true`
  );
}

/**
 * Other EU countries' open orthophotos (author's request, 20 November 2026:
 * "the orthophoto maps of each EU country").
 *
 * **Only services that send nothing outside their own area.** Each was asked
 * for a tile inside and one just across its border (`sondar: eu_orthos2`): a
 * JPEG-only service sends a blank opaque square there, which would paint white
 * over the neighbour's imagery and the sea — the DGT's old white squares. So:
 * France's WMTS answers 404 outside; Bavaria, Hesse, Rhineland-Palatinate,
 * Saarland and Bremen take `image/vnd.jpeg-png(8)` (JPEG over imagery, a
 * 100-byte transparent PNG outside). Wallonia, Flanders, Czechia and seven
 * more German states only in plain PNG (see those entries). Left out for that
 * reason, though they answer: the Netherlands (PDOK), Austria (basemap.at),
 * Luxembourg and Poland. Need a key: Denmark, Finland, Lithuania. Not in Web
 * Mercator: Croatia, Cyprus, Greece, Sweden. Bounds are Geofabrik's outlines'
 * rectangles, so nothing is asked elsewhere.
 */
/** See the PNG entries of `EU_ORTHOS`. */
const PNG_ORTHO_PX = 256;

type OrthoCredit = 'wallonie' | 'vlaanderen' | 'cuzk' | 'nrw' | 'brandenburg' | 'sachsen' | 'thueringen' | 'bw' | 'sachsenAnhalt' | 'sh' | 'mv';

function pngOrtho(
  id: string,
  base: string,
  layer: string,
  bounds: [number, number, number, number],
  credit: OrthoCredit,
): { id: string; tiles: string; bounds: [number, number, number, number]; attribution: () => string } {
  return {
    id,
    tiles: wmsTiles(base, layer, 'image/png', PNG_ORTHO_PX),
    bounds,
    attribution: () => t().attributions[credit],
  };
}

const EU_ORTHOS: { id: string; tiles: string; bounds: [number, number, number, number]; attribution: () => string }[] = [
  {
    // IGN's BD ORTHO, 20 cm, mainland France and Corsica. Licence Ouverte 2.0.
    id: 'ign',
    tiles:
      'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0' +
      '&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM' +
      '&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/jpeg',
    bounds: [-5.3, 41.3, 9.6, 51.2],
    attribution: () => t().attributions.ign,
  },
  {
    // DOP20, CC BY 4.0. Takes jpeg-png, not jpeg-png8.
    id: 'dop-by',
    tiles: wmsTiles('https://geoservices.bayern.de/od/wms/dop/v1/dop20', 'by_dop20c', 'image/vnd.jpeg-png'),
    bounds: [8.975, 47.265, 13.849, 50.566],
    attribution: () => t().attributions.bayern,
  },
  {
    id: 'dop-he',
    tiles: wmsTiles(
      'https://www.gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-images.ows',
      'he_dop20_rgb',
      'image/vnd.jpeg-png8',
    ),
    bounds: [7.768, 49.393, 10.246, 51.659],
    attribution: () => t().attributions.hessen,
  },
  {
    id: 'dop-rp',
    tiles: wmsTiles('https://geo4.service24.rlp.de/wms/rp_dop20.fcgi', 'rp_dop20', 'image/vnd.jpeg-png8'),
    bounds: [6.109, 48.964, 8.511, 50.944],
    attribution: () => t().attributions.rlp,
  },
  {
    id: 'dop-sl',
    tiles: wmsTiles('https://geoportal.saarland.de/freewms/dop2022', 'sl_dop20_rgb', 'image/vnd.jpeg-png8'),
    bounds: [6.354, 49.108, 7.406, 49.641],
    attribution: () => t().attributions.saarland,
  },
  {
    id: 'dop-hb',
    tiles: wmsTiles(
      'https://geodienste.bremen.de/wms_dop_lb',
      'DOP Luftbilder Land Bremen',
      'image/vnd.jpeg-png8',
    ),
    bounds: [8.481, 53.01, 8.991, 53.611],
    attribution: () => t().attributions.bremen,
  },
  // **In PNG** (author's choice, 20 November 2026: "the first, in PNG"): these
  // send only JPEG for jpeg-png, an opaque square outside their area, but
  // their plain PNG is fully transparent there (`sondar: eu_orthos_png`, every
  // pixel clear across the border and far off). A 512 px PNG is ~600 KB, so
  // these are asked at 256 px (`PNG_ORTHO_PX`): ~150 KB, the detail of one
  // zoom level less than the others. Left out: the Netherlands (JPEG whatever
  // is asked), Luxembourg (opaque at the border) and Poland (opaque).
  pngOrtho('dop-wal', 'https://geoservices.wallonie.be/arcgis/services/IMAGERIE/ORTHO_LAST/MapServer/WMSServer', '0', [2.84, 49.49, 6.41, 50.82], 'wallonie'),
  pngOrtho('dop-vla', 'https://geo.api.vlaanderen.be/omw/wms', 'OMWRGB25VL', [2.54, 50.68, 5.92, 51.51], 'vlaanderen'),
  pngOrtho('dop-cz', 'https://ags.cuzk.cz/arcgis1/services/ORTOFOTO/MapServer/WMSServer', '0', [12.09, 48.55, 18.86, 51.06], 'cuzk'),
  pngOrtho('dop-nw', 'https://www.wms.nrw.de/geobasis/wms_nw_dop', 'nw_dop_rgb', [5.86, 50.32, 9.46, 52.53], 'nrw'),
  pngOrtho('dop-bb', 'https://isk.geobasis-bb.de/mapproxy/dop20c/service/wms', 'bebb_dop20c', [11.26, 51.36, 14.77, 53.56], 'brandenburg'),
  pngOrtho('dop-sn', 'https://geodienste.sachsen.de/wms_geosn_dop-rgb/guest', 'sn_dop_020', [11.87, 50.17, 15.04, 51.69], 'sachsen'),
  pngOrtho('dop-th', 'https://www.geoproxy.geoportal-th.de/geoproxy/services/DOP', 'th_dop', [9.87, 50.2, 12.65, 51.65], 'thueringen'),
  pngOrtho('dop-bw', 'https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_ATKIS_DOP_20_C', 'IMAGES_DOP_20_RGB', [7.51, 47.53, 10.5, 49.79], 'bw'),
  pngOrtho('dop-st', 'https://www.geodatenportal.sachsen-anhalt.de/wss/service/ST_LVermGeo_DOP_WMS_OpenData/guest', 'lsa_lvermgeo_dop20_2', [10.56, 50.94, 13.19, 53.04], 'sachsenAnhalt'),
  pngOrtho('dop-sh', 'https://service.gdi-sh.de/WMS_SH_DOP20col_OpenGBD', 'sh_dop20_rgb', [7.86, 53.36, 11.31, 55.06], 'sh'),
  pngOrtho('dop-mv', 'https://www.geodaten-mv.de/dienste/adv_dop', 'mv_dop', [10.59, 53.11, 14.42, 54.69], 'mv'),
];

/** The same fade-in from zoom 12 as the DGT's and the PNOA's (see below). */
const ORTHO_FADE = { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 12, 0, 13, 1] };

/**
 * Satellite with the orthophotos' detail wherever there are any.
 *
 * The zoom ceiling of 18 is out of politeness: each extra level quadruples the
 * requests made to a public service, and at 18 what is needed can already be
 * told apart.
 */
const SATELLITE_DETAILED_STYLE: StyleSpecification = {
  version: 8,
  glyphs: glyphsTemplate(),
  sources: {
    base: {
      type: 'raster',
      tiles: [
        'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg',
      ],
      tileSize: 256,
      maxzoom: 14,
      attribution: t().attributions.sentinel,
    },
    // Spain under Portugal: each is transparent where the other has imagery,
    // so the order only matters where both do — the DGT's, for Portugal.
    pnoa: {
      type: 'raster',
      tiles: [PNOA_ORTOS],
      tileSize: 256,
      maxzoom: 18,
      // Mainland Spain, the Balearics, Ceuta and Melilla.
      bounds: [-9.4, 35.1, 4.4, 43.9],
      attribution: t().attributions.pnoa,
    },
    'pnoa-canarias': {
      type: 'raster',
      tiles: [PNOA_ORTOS],
      tileSize: 256,
      maxzoom: 18,
      bounds: [-18.2, 27.6, -13.4, 29.5],
      attribution: t().attributions.pnoa,
    },
    ...Object.fromEntries(
      EU_ORTHOS.map((o) => [
        o.id,
        {
          type: 'raster',
          tiles: [o.tiles],
          tileSize: 256,
          maxzoom: 18,
          bounds: o.bounds,
          attribution: o.attribution(),
        },
      ]),
    ),
    ortos: {
      type: 'raster',
      tiles: [DGT_ORTOS],
      tileSize: 256,
      maxzoom: 18,
      // **Mainland Portugal only.** Without this MapLibre requested these images
      // all over the world — empty now (`ORTHO_FORMAT`), but each a request.
      bounds: [-9.6, 36.9, -6.1, 42.2],
      attribution: t().attributions.orthophotos,
    },
  },
  layers: [
    // The same colour underneath that `rasterStyle` puts in: a missing tile
    // showed the void, which MapLibre draws black.
    { id: 'background', type: 'background', paint: { 'background-color': EMPTY_LIGHT } },
    { id: 'base', type: 'raster', source: 'base' },
    // Only requested from 12: further out Sentinel-2 is enough, and it is not
    // worth bothering the orthophoto service.
    //
    // **They fade in over a whole zoom level.** They used to appear all at
    // once, at full opacity, the instant zoom 12 was passed — and under them
    // was Sentinel-2, which sees at ten metres per pixel against under a metre
    // for these. The jump in sharpness was huge and looked like a map fault,
    // when it is just the swap between two very different sources.
    //
    // Spreading the swap over a level solves it without costing **a single
    // extra request**: `minzoom` stays at 12, what changes is the opacity with
    // which what was already being requested is drawn.
    {
      id: 'pnoa',
      type: 'raster',
      source: 'pnoa',
      minzoom: 12,
      paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 12, 0, 13, 1] },
    },
    {
      id: 'pnoa-canarias',
      type: 'raster',
      source: 'pnoa-canarias',
      minzoom: 12,
      paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 12, 0, 13, 1] },
    },
    ...EU_ORTHOS.map(
      (o) =>
        ({
          id: o.id,
          type: 'raster',
          source: o.id,
          minzoom: 12,
          paint: ORTHO_FADE,
        }) as StyleSpecification['layers'][number],
    ),
    {
      id: 'ortos',
      type: 'raster',
      source: 'ortos',
      minzoom: 12,
      paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 12, 0, 13, 1] },
    },
  ],
};

/**
 * The public transport network: ÖPNVKarte.
 *
 * It draws the **routes** of buses, trains, metros, trams and ferries, each
 * line in its own colour, plus the stops and stations. It is made from
 * OpenStreetMap data and is one of openstreetmap.org's official layers.
 *
 * It is a complete map, not a layer on top: it brings its own base, faded on
 * purpose, so the routes stand out. That is why it comes in as a map type and
 * not as a toggle.
 *
 * No API keys, open licence — it fits the project's rules. **The attribution
 * is required by the licence** and has to appear exactly as it is here.
 *
 * An honest caveat: it shows where the lines run, not when they run. Real
 * timetables would need GTFS data from each operator, which does not exist in
 * one place nor openly everywhere.
 */
const TRANSIT_STYLE = rasterStyle(
  ['https://tileserver.memomaps.de/tilegen/{z}/{x}/{y}.png'],
  'Mapa memomaps.de CC-BY-SA · dados © OpenStreetMap',
  // ÖPNVKarte does not draw above 18. Asking for more would be asking for what isn't there.
  18,
);

/**
 * Returns the map style for the chosen type and the phone's theme.
 *
 * `offline` is the downloaded map covering the area the person is in, if there
 * is one. When there is, it beats the Internet tiles: it is faster, uses no
 * data and keeps working without network.
 *
 * **Satellite and transport always win**, because they are the only two with
 * no downloaded substitute: one is imagery, the other carries information the
 * vector map does not have. Choosing one of them is choosing to need network.
 */
/** The area the zones cover together; `undefined` if one has no area. */
function unionBbox(zones: OfflineRegion[]): [number, number, number, number] | undefined {
  let out: [number, number, number, number] | undefined;
  for (const z of zones) {
    if (!Array.isArray(z.bbox) || z.bbox.length !== 4) {
      return undefined;
    }
    const [w, s, e, n] = z.bbox;
    out = out
      ? [Math.min(out[0], w), Math.min(out[1], s), Math.max(out[2], e), Math.max(out[3], n)]
      : [w, s, e, n];
  }
  return out;
}

export function mapStyleFor(
  dark: boolean,
  mapType: MapType,
  offline?: OfflineRegion | OfflineRegion[] | null,
  satelliteDetail: SatelliteDetail = 'normal',
): StyleSpecification {
  // Several zones of a country (Norte, Centro…) are drawn together; the first
  // is the one in the middle of the view.
  const zones = offline ? (Array.isArray(offline) ? offline : [offline]) : [];
  // Satellite + bus is the satellite underneath; the buses and stops are the
  // app's own layers on top.
  if (mapType === 'satellite' || mapType === 'satelliteTransit') {
    return satelliteDetail === 'alta' ? SATELLITE_DETAILED_STYLE : SATELLITE_STYLE;
  }
  // The transport map's lines are pictures from the Internet; offline, with a
  // country downloaded, its stored map instead — the stops (from the stored
  // timetables) are our own layers and still draw on top (author's request:
  // transport must work offline). `offline` only comes without a network.
  // In a browser ÖPNVKarte cannot be drawn: its server does not let another
  // site's page read the tiles (probed, `sondar: web_cors`). The plain map
  // then, with our stops and buses on top.
  if (mapType === 'transit' && zones.length === 0 && !ON_WEB) {
    return TRANSIT_STYLE;
  }
  if (zones.length > 0) {
    // When zooming far out, the downloaded country stops filling the screen
    // and the rest was left blank. Below that zoom the Internet tiles are shown
    // over the downloaded map — when there is no network they do not appear,
    // and what remains in view is the country again, which is the best one can
    // do without network.
    return buildVectorStyle(zones.map(localStyleSource), glyphsTemplate(), dark, {
      tiles: OSM_TILES,
      attribution: '© OpenStreetMap',
      maxzoom: regionMinZoom(unionBbox(zones)),
      ...(dark ? { paint: DARK_PAINT } : {}),
    });
  }
  return dark ? DARK_STYLE : LIGHT_STYLE;
}

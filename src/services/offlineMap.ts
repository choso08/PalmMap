import { Platform } from 'react-native';
import axios from 'axios';

import { safeFileName } from '../utils/safeLink';
import { t } from '../i18n';
import { mapName } from '../utils/catalogueName';
import { Asset } from 'expo-asset';
import { Directory, File, Paths } from 'expo-file-system';
import * as Network from 'expo-network';

import { REQUEST_TIMEOUT_MS, USER_AGENT, UA_HEADERS } from './config';
import {
  hasSystemDownloader,
  systemDownload,
  SystemDownloadRefused,
  verifySha256,
} from './systemDownload';
import { MAP_COUNTRY_BY_ID } from '../i18n/catalogueNames';

/**
 * Country maps, downloaded on request and stored on the phone.
 *
 * The person picks the country in the settings and the file stays there until
 * they delete it. From then on that country works without any network, at any
 * zoom and in places they have never been — which is what the map cache cannot
 * give.
 *
 * Each country is a single file. Next to it sits a small identification file
 * with the name and the area it covers: that is what makes it possible to
 * know, without network, whether the current position is inside a downloaded
 * map.
 *
 * **This is not the same as downloading OpenStreetMap tiles.** Each file is a
 * cut-out of Protomaps' world map, which is published precisely to be used this
 * way.
 *
 * The **fonts** are the only thing that comes inside the app. They are 410 KB
 * and could not be otherwise: without them the map is drawn but has no names
 * at all, and fetching them from a server would spoil offline use.
 *
 * **Some names here are in Portuguese on purpose**: the Release tag `mapas`,
 * the manifest's fields (`regioes`, `nome`, `ficheiro`, `gerado`) and the
 * on-device folders `mapas` and `glifos`. They are already published or
 * already on installed phones, and renaming them would break every copy of the
 * app out there.
 */

const BASE_URL = 'https://github.com/choso08/PalmMap/releases/download/mapas';

/** Where the maps and the fonts the map writes with are kept. */
const MAPS = new Directory(Paths.document, 'mapas');
const GLYPHS = new Directory(Paths.document, 'glifos');

/** An available region, as it comes from the manifest or from inside the app. */
export interface OfflineRegion {
  id: string;
  /** The region's name. */
  nome: string;
  /** The map file's name. */
  ficheiro: string;
  bytes: number;
  maxzoom: number;
  /** Area covered: west, south, east, north. */
  bbox: [number, number, number, number];
  /**
   * When this file was generated, as `YYYY-MM-DD`.
   *
   * It is what tells that the map stored on the phone is already older than
   * the published one. Optional because maps generated before this existed do
   * not have it — and without it the map is treated as up to date, which is
   * the prudent choice: better to say nothing than to trigger a 325 MB download
   * by mistake.
   */
  gerado?: string;
  /** SHA-256 of the map file (hex), checked after download; newer entries only. */
  sha256?: string;
  /**
   * The region's business file (`<id>.pois`), when one was generated — every
   * named business, for pins and category search without network. See
   * `scripts/build-pois.py` and `localPois.ts`.
   */
  negocios?: string;
  negociosBytes?: number;
  /** SHA-256 of the business file (hex), checked after download; newer entries only. */
  negociosSha256?: string;
  /** When the business file was generated, as `YYYY-MM-DD`. */
  negociosGerado?: string;
  /**
   * The country a zone belongs to ("Portugal", "Alemanha"), for the maps list's
   * drop-down per country. Missing on whole-country maps published before zones
   * existed: then the region is its own country.
   */
  pais?: string;
}

interface Manifest {
  /** The regions. */
  regioes: OfflineRegion[];
}

/** Error with a readable message, so the screen can show something useful. */
export class OfflineMapError extends Error {}

// --- The fonts ---------------------------------------------------------------

/**
 * The fonts the map writes names with.
 *
 * Each file covers 256 characters. The first two blocks are enough for
 * Portuguese: the first has the alphabet and the most common accents, the
 * second the rest of the Latin characters. The folder names **have to be
 * exactly** the ones the style asks for in `text-font`.
 */
const FONTS = [
  { stack: 'Noto Sans Regular', range: '0-255', asset: require('../../assets/glyphs/Noto_Sans_Regular_0-255.pbf') },
  { stack: 'Noto Sans Regular', range: '256-511', asset: require('../../assets/glyphs/Noto_Sans_Regular_256-511.pbf') },
  { stack: 'Noto Sans Medium', range: '0-255', asset: require('../../assets/glyphs/Noto_Sans_Medium_0-255.pbf') },
  { stack: 'Noto Sans Medium', range: '256-511', asset: require('../../assets/glyphs/Noto_Sans_Medium_256-511.pbf') },
];

/**
 * Puts the fonts where the map will look for them.
 *
 * Inside the APK the files have no ordinary path MapLibre can open, so they are
 * copied once into the app's folder. It is 410 KB and only happens on the
 * first start-up — afterwards they are already there and the function does
 * nothing.
 *
 * Call at start-up. Failing here must not stop the app from opening: without
 * this the names on the offline map are lost, not the rest.
 */
export async function installBundledAssets(): Promise<void> {
  ensureFolder(MAPS);

  for (const font of FONTS) {
    const folder = new Directory(GLYPHS, font.stack);
    ensureFolder(folder);

    const file = new File(folder, `${font.range}.pbf`);
    if (!file.exists) {
      await copyAsset(font.asset, file);
    }
  }
}

/**
 * The fonts' address, in the format the map style expects.
 *
 * MapLibre replaces `{fontstack}` and `{range}` itself, according to the
 * characters it needs.
 */
export function glyphsTemplate(): string {
  // The web version serves the same fonts next to the page
  // (`scripts/build-web.sh` copies them to `glyphs/`).
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    return `${new URL('glyphs/', document.baseURI).href}{fontstack}/{range}.pbf`;
  }
  return `${withSlash(GLYPHS.uri)}{fontstack}/{range}.pbf`;
}

// --- The downloaded maps -----------------------------------------------------

/** A region's local file, whether it exists or not. */
export function localFile(region: OfflineRegion): File {
  return new File(MAPS, region.ficheiro);
}

/**
 * Whether the region is already on the phone: its map and its identification
 * file. A map without one (a download cut off between the two by an older
 * version) is never used offline nor refreshed, so it does not count.
 */
export function isDownloaded(region: OfflineRegion): boolean {
  return localFile(region).exists && metadataFile(region).exists;
}

/**
 * The address MapLibre uses to read the downloaded map.
 *
 * The `pmtiles://` prefix tells it the file is a whole map in a single file,
 * instead of a tile server.
 *
 * If this ever stops working, the other way to write the same thing is
 * `pmtiles:///absolute/path`, without the `file://` in between — some
 * libraries only accept one of the two.
 */
export function localStyleSource(region: OfflineRegion): string {
  return `pmtiles://${localFile(region).uri}`;
}

/**
 * The regions actually on the phone right now.
 *
 * It reads the folder instead of asking the Internet, so it works without
 * network — which is the whole point of this.
 */
export function installedRegions(): OfflineRegion[] {
  if (!MAPS.exists) {
    return [];
  }

  const regions: OfflineRegion[] = [];
  for (const entry of MAPS.list()) {
    if (!(entry instanceof File) || !entry.uri.endsWith('.json')) {
      continue;
    }
    try {
      const region = JSON.parse(entry.textSync()) as OfflineRegion;
      if (new File(MAPS, region.ficheiro).exists) {
        regions.push(region);
      }
    } catch {
      // Broken identification file: that region is ignored instead of leaving
      // the app with no map at all.
    }
  }
  return regions;
}

/** A region only counts if it knows what area it covers. */
function hasArea(r: OfflineRegion): boolean {
  return Array.isArray(r.bbox) && r.bbox.length === 4;
}

/**
 * The downloaded region that serves what is being viewed.
 *
 * It is chosen in two steps, and the second exists for a practical reason:
 *
 * 1. **The one that covers the centre of the screen.** That is the normal case
 *    — one is inside the country.
 * 2. **Otherwise, any one that appears on screen.** When zooming the map out,
 *    the centre easily leaves a small country and falls into the sea. With only
 *    the first rule, the app dropped the downloaded map and went back to the
 *    Internet tiles — which in flight mode do not exist, and the screen went
 *    black. As long as the downloaded country is in view, it keeps drawing.
 *
 * With several in view, the one nearest the centre of the screen wins, as it is
 * the one the person is looking at.
 */
export function regionForView(
  bounds: { west: number; south: number; east: number; north: number },
  regions = installedRegions(),
): OfflineRegion | null {
  const available = regions.filter(hasArea);
  const centreLon = (bounds.west + bounds.east) / 2;
  const centreLat = (bounds.south + bounds.north) / 2;

  for (const r of available) {
    const [west, south, east, north] = r.bbox;
    if (centreLon >= west && centreLon <= east && centreLat >= south && centreLat <= north) {
      return r;
    }
  }

  let best: OfflineRegion | null = null;
  let nearest = Infinity;

  for (const r of available) {
    const [west, south, east, north] = r.bbox;
    const apart =
      east < bounds.west || west > bounds.east || north < bounds.south || south > bounds.north;
    if (apart) {
      continue;
    }

    // Distance in degrees, which is more than enough to choose between two regions.
    const dLon = (west + east) / 2 - centreLon;
    const dLat = (south + north) / 2 - centreLat;
    const distance = dLon * dLon + dLat * dLat;
    if (distance < nearest) {
      nearest = distance;
      best = r;
    }
  }

  return best;
}

/** At most this many zones drawn at once: each is a source and 25 layers. */
export const MAX_ZONES_IN_VIEW = 6;

/**
 * Every downloaded region worth drawing for this view: the one
 * `regionForView` picks first, then the others touching the view widened by
 * its own size on each side, nearest first. With a country downloaded by
 * zones (Norte, Centro…), only one at a time left the map empty past the
 * zone's border, offline.
 *
 * Widened so that a zone joins a little before it shows: each change of the
 * set rebuilds the style, which reloads the map.
 */
export function regionsForView(
  bounds: { west: number; south: number; east: number; north: number },
  regions = installedRegions(),
): OfflineRegion[] {
  const first = regionForView(bounds, regions);
  if (!first) {
    return [];
  }
  const w = bounds.east - bounds.west;
  const h = bounds.north - bounds.south;
  const wide = {
    west: bounds.west - w,
    east: bounds.east + w,
    south: bounds.south - h,
    north: bounds.north + h,
  };
  const centreLon = (bounds.west + bounds.east) / 2;
  const centreLat = (bounds.south + bounds.north) / 2;
  const others = regions
    .filter(hasArea)
    .filter((r) => r.id !== first.id)
    .filter((r) => {
      const [west, south, east, north] = r.bbox;
      return !(east < wide.west || west > wide.east || north < wide.south || south > wide.north);
    })
    .map((r) => {
      const [west, south, east, north] = r.bbox;
      const dLon = Math.max(west - centreLon, 0, centreLon - east);
      const dLat = Math.max(south - centreLat, 0, centreLat - north);
      return { r, d: dLon * dLon + dLat * dLat };
    })
    .sort((a, b) => a.d - b.d)
    .map(({ r }) => r);
  return [first, ...others].slice(0, MAX_ZONES_IN_VIEW);
}

/**
 * The last manifest that came back whole, kept on the phone.
 *
 * Outside the `mapas` folder on purpose: every `.json` in there is read as an
 * installed region.
 */
const MANIFEST_COPY = new File(Paths.document, 'mapas-manifesto.json');

/** How long one attempt at the manifest may take. */
const MANIFEST_TIMEOUT_MS = 30000;

async function fetchManifest(): Promise<OfflineRegion[]> {
  const response = await axios.get<Manifest>(`${BASE_URL}/mapas.json`, {
    timeout: MANIFEST_TIMEOUT_MS,
    headers: { ...UA_HEADERS },
    // **The manifest's address never changes, but its content does.** Each
    // workflow run replaces the file in the same Release, at the same
    // address; and GitHub serves these files through a content delivery
    // network that caches them. Without this, a freshly generated country
    // could fail to appear for hours — with no error, just an old list
    // looking right.
    params: { t: Date.now() },
  });
  // File names become paths on the phone: one with a folder or `..` in it
  // is left out (`safeFileName`).
  const regions = Array.isArray(response.data?.regioes)
    ? response.data.regioes.filter(
        (r) => safeFileName(r?.id) && safeFileName(r?.ficheiro) && (!r.negocios || safeFileName(r.negocios)),
      )
    : null;
  if (!regions || regions.length === 0) {
    throw new Error('empty manifest');
  }
  return regions;
}

/**
 * Fetches the list of maps available for download.
 *
 * **The list sometimes came back with only some countries**, and this is
 * where: one failed request — GitHub's download redirect is slow on mobile
 * data, and fifteen seconds was not always enough — fell back to the maps
 * already on the phone, silently. The published manifest was complete; the
 * app just showed the short list as if it were the whole one. Now it tries
 * twice with a longer wait, and if both fail it shows the last full list it
 * received, plus whatever is installed.
 */
export async function listRegions(): Promise<OfflineRegion[]> {
  return (await listRegionsAsPublished()).map(withCountry);
}

/**
 * Entries published before `pais` existed (Madeira, the Azores) take it from
 * the bundled catalogue, so they group under their country (author's report,
 * 20 November 2026: "the archipelagos belong to the countries too").
 */
function withCountry(region: OfflineRegion): OfflineRegion {
  const pais = region.pais ?? MAP_COUNTRY_BY_ID[region.id];
  return pais && pais !== region.pais ? { ...region, pais } : region;
}

async function listRegionsAsPublished(): Promise<OfflineRegion[]> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const regions = await fetchManifest();
      try {
        MANIFEST_COPY.write(JSON.stringify(regions));
      } catch {
        // Not being able to keep a copy is no reason to hide the list.
      }
      // A map taken out of the manifest (mainland Portugal, 20 November 2026,
      // now its five zones) stays listed on the phones that have it, so it
      // can still be removed there — off the list, its megabytes were stuck.
      const published = new Set(regions.map((r) => r.id));
      const gone = installedRegions().filter((r) => !published.has(r.id));
      return gone.length > 0 ? [...regions, ...gone] : regions;
    } catch {
      // One more go before falling back.
    }
  }

  // Without network: the last full list, with what is installed on top (an
  // installed map may be newer than the copy).
  const byId = new Map<string, OfflineRegion>();
  try {
    if (MANIFEST_COPY.exists) {
      for (const r of JSON.parse(MANIFEST_COPY.textSync()) as OfflineRegion[]) {
        byId.set(r.id, r);
      }
    }
  } catch {
    // A damaged copy is the same as none.
  }
  for (const r of installedRegions()) {
    byId.set(r.id, r);
  }
  if (byId.size > 0) {
    return [...byId.values()];
  }
  throw new OfflineMapError(t().errors.mapListFailed);
}

/**
 * The downloads under way, whoever started them — a tap in the maps list or
 * the Wi-Fi refresh — and how far along each is, from 0 to 1.
 *
 * One per region (author's report, November 2026: "sometimes I tap to
 * download a map and it does nothing"): the list did not know of the
 * refresh's download, a tap started a second one of the same file, and each
 * deleted the other's partial file. Now a second request joins the first, and
 * the list shows every download, its own or not.
 */
const running = new Map<string, Promise<void>>();
const progress = new Map<string, number>();
const progressListeners = new Set<(all: ReadonlyMap<string, number>) => void>();

function announceProgress(): void {
  const all = new Map(progress);
  progressListeners.forEach((listener) => listener(all));
}

/** Every download under way, now and at each change. Returns the unsubscribe. */
export function watchDownloads(listener: (all: ReadonlyMap<string, number>) => void): () => void {
  progressListeners.add(listener);
  listener(new Map(progress));
  return () => {
    progressListeners.delete(listener);
  };
}

/** Whether this region's map is downloading right now. */
export function isDownloading(region: OfflineRegion): boolean {
  return running.has(region.id);
}

/**
 * Downloads a region's map — or joins its download already under way.
 *
 * It downloads to a temporary name and only gives it its final name at the
 * end: if the connection drops halfway, no incomplete file is left passing for
 * a good one.
 */
export function downloadRegion(
  region: OfflineRegion,
  onProgress?: (fraction: number) => void,
  options: { allowMetered?: boolean } = {},
): Promise<void> {
  const already = running.get(region.id);
  if (already) {
    if (onProgress) {
      const listener = (all: ReadonlyMap<string, number>) => {
        const fraction = all.get(region.id);
        if (fraction !== undefined) {
          onProgress(fraction);
        }
      };
      progressListeners.add(listener);
      void already.catch(() => undefined).finally(() => progressListeners.delete(listener));
    }
    return already;
  }
  progress.set(region.id, 0);
  announceProgress();
  const job = downloadOnce(
    region,
    (fraction) => {
      progress.set(region.id, fraction);
      announceProgress();
      onProgress?.(fraction);
    },
    options.allowMetered ?? true,
  ).finally(() => {
    running.delete(region.id);
    progress.delete(region.id);
    announceProgress();
  });
  running.set(region.id, job);
  return job;
}

async function downloadOnce(
  region: OfflineRegion,
  onProgress?: (fraction: number) => void,
  allowMetered = true,
): Promise<void> {
  ensureFolder(MAPS);

  // The `.parcial` ("partial") suffix stays in Portuguese so leftovers from
  // older versions are still recognised and cleaned up.
  const partial = new File(MAPS, `${region.ficheiro}.parcial`);
  if (partial.exists) {
    partial.delete();
  }

  /**
   * The last whole percentage already reported.
   *
   * **The system reports every chunk it writes to disk**, and for a file of
   * hundreds of megabytes that is thousands of reports a second. Each one
   * reached the screen and redrew the whole list — the bar still moved, but the
   * phone spent its time drawing instead of downloading, and with several
   * downloads at once it was enough for the app to stop responding. It only
   * reports when the number one sees actually changes.
   */
  let lastPercent = -1;

  try {
    // Through Android's DownloadManager when the build has it: it keeps going
    // with the app in the background (`systemDownload.ts`).
    if (hasSystemDownloader()) {
      let taken = true;
      try {
        await systemDownload({
          key: `mapa.${region.id}`,
          url: `${BASE_URL}/${region.ficheiro}`,
          destination: localFile(region),
          title: mapName(region),
          expectedBytes: region.bytes,
          expectedSha256: region.sha256,
          allowMetered,
          onProgress,
        });
      } catch (error) {
        // Refused by the system (Download Manager disabled): the app's own
        // download below. Any other failure is a failure.
        if (!(error instanceof SystemDownloadRefused)) {
          throw error;
        }
        taken = false;
      }
      if (taken) {
        await mapLanded(region, allowMetered);
        return;
      }
    }

    const downloaded = await File.downloadFileAsync(
      `${BASE_URL}/${region.ficheiro}`,
      partial,
      {
        onProgress: ({ bytesWritten, totalBytes }) => {
          // The server does not always say the size up front — then it comes as
          // -1 and the manifest's is used, the real value measured when the
          // file was generated.
          const total = totalBytes > 0 ? totalBytes : region.bytes;
          if (total <= 0) {
            return;
          }

          const fraction = Math.min(1, bytesWritten / total);
          const percent = Math.floor(fraction * 100);
          if (percent === lastPercent) {
            return;
          }
          lastPercent = percent;
          onProgress?.(fraction);
        },
      },
    );

    await verifySha256(downloaded, region.sha256);
    const destination = localFile(region);
    if (destination.exists) {
      destination.delete();
    }
    await downloaded.move(destination);
    await mapLanded(region, allowMetered);
  } catch (error) {
    if (partial.exists) {
      partial.delete();
    }
    // The system's message goes along. Without it there was no telling whether
    // it was the network, the disk space or the server — and for a file of
    // hundreds of megabytes it is almost always the network dropping halfway.
    const detail = error instanceof Error ? error.message : String(error);
    throw new OfflineMapError(
      t().errors.mapDownloadFailed(mapName(region), detail),
    );
  }
}

/**
 * The map is in place: its identification is written **at once**, without
 * the business file, and again with it once that arrives. Written only at the
 * end, a refreshed map sat beside last month's identification while the
 * business file downloaded — and an app closed then had the start-up check
 * (`dropCutShortFiles`) take the new map for a cut-short one and delete it
 * (code review, 19 November 2026). Failing the business file does not undo
 * the map: it is recorded as missing, and the next Wi-Fi refresh fetches it.
 */
async function mapLanded(region: OfflineRegion, allowMetered: boolean): Promise<void> {
  writeMetadata(withoutPois(region));
  if (await downloadPois(region, allowMetered)) {
    writeMetadata(region);
  }
}

/** Where a region's business file lives on the phone. */
export function poisFile(region: OfflineRegion): File {
  return new File(MAPS, `${region.id}.pois`);
}

/** The region as recorded when its business file could not be fetched. */
function withoutPois(region: OfflineRegion): OfflineRegion {
  const { negocios: _a, negociosBytes: _b, negociosGerado: _c, ...rest } = region;
  return rest;
}

/**
 * Downloads a region's business file. Returns whether it is now on the phone.
 *
 * Never throws: a country without its business file still has its map, and
 * the pins fall back to Overpass where there is network.
 */
export async function downloadPois(
  region: OfflineRegion,
  allowMetered = true,
): Promise<boolean> {
  if (!region.negocios) {
    return false;
  }
  ensureFolder(MAPS);
  const partial = new File(MAPS, `${region.id}.pois.parcial`);
  try {
    if (partial.exists) {
      partial.delete();
    }
    if (hasSystemDownloader()) {
      try {
        await systemDownload({
          key: `negocios.${region.id}`,
          url: `${BASE_URL}/${region.negocios}`,
          destination: poisFile(region),
          title: mapName(region),
          expectedBytes: region.negociosBytes,
          expectedSha256: region.negociosSha256,
          allowMetered,
        });
        return true;
      } catch (error) {
        if (!(error instanceof SystemDownloadRefused)) {
          throw error;
        }
        // Refused by the system: the app's own download below.
      }
    }
    const downloaded = await File.downloadFileAsync(`${BASE_URL}/${region.negocios}`, partial);
    await verifySha256(downloaded, region.negociosSha256);
    const destination = poisFile(region);
    if (destination.exists) {
      destination.delete();
    }
    await downloaded.move(destination);
    return true;
  } catch {
    if (partial.exists) {
      partial.delete();
    }
    return false;
  }
}

/**
 * Installed regions whose business file is missing or older than the
 * published one — fetched on their own, without downloading the map again:
 * mainland Portugal's map is 325 MB, its business file a fraction of that.
 */
export function regionsNeedingPois(published: OfflineRegion[]): OfflineRegion[] {
  const stored = new Map(installedRegions().map((r) => [r.id, r]));
  return published.filter((fresh) => {
    const old = stored.get(fresh.id);
    if (!old || !fresh.negocios || !fresh.negociosGerado) {
      return false;
    }
    return !poisFile(old).exists || !old.negociosGerado || fresh.negociosGerado > old.negociosGerado;
  });
}

/**
 * The downloaded regions that already have a newer version published.
 *
 * Compares the date of the file on the phone with the manifest's. Without a
 * date on either side, **nothing is concluded**: a map generated before this
 * existed carries no date, and treating it as old would trigger a 325 MB
 * download by mistake.
 */
export function outdatedRegions(published: OfflineRegion[]): OfflineRegion[] {
  const stored = new Map(installedRegions().map((r) => [r.id, r]));

  return published.filter((fresh) => {
    const old = stored.get(fresh.id);
    return Boolean(old?.gerado && fresh.gerado && fresh.gerado > old.gerado);
  });
}

/**
 * Refreshes on its own the downloaded maps that already have a newer version.
 *
 * **Only over Wi-Fi, and that is a decision, not an oversight.** A country is
 * hundreds of megabytes — mainland Portugal is 325 MB. Downloading that on its
 * own over someone's mobile data would spend their allowance without asking,
 * and nobody thanks an app that does that. Over Wi-Fi it costs nobody anything
 * and it is exactly what is wanted: the map keeps itself up to date without
 * anyone having to think about it.
 *
 * Away from Wi-Fi nothing is downloaded — but the maps screen **marks them as
 * outdated**, so anyone who wants to can do it by hand.
 *
 * Returns how many it refreshed. Failing is no reason to tell anyone anything:
 * whoever did not ask for this does not need to know it went wrong, and next
 * time it tries again.
 */
let refreshing: Promise<number> | null = null;
export function refreshOutdatedOnWifi(allowMobileData = false): Promise<number> {
  // One at a time: the setting arriving from storage runs this again at start.
  if (!refreshing) {
    refreshing = refreshOutdated(allowMobileData).finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

async function refreshOutdated(allowMobileData: boolean): Promise<number> {
  try {
    const state = await Network.getNetworkStateAsync();
    // Mobile data only when the person said so (`mapsOnMobileData`).
    const onWifi = state.type === Network.NetworkStateType.WIFI;
    if ((!onWifi && !allowMobileData) || !state.isInternetReachable) {
      return 0;
    }

    // Kept to Wi-Fi unless the person said otherwise: a download the system
    // carries on with must not move to mobile data when the phone leaves the
    // Wi-Fi it started on.
    const allowMetered = allowMobileData;
    const published = await listRegions();
    // Outdated ones, and those whose map the start-up check dropped.
    const dropped = new Set(droppedMaps());
    const toRefresh = [
      ...outdatedRegions(published),
      ...published.filter((r) => dropped.has(r.id)),
    ];
    let done = 0;
    const refreshing = new Set(toRefresh.map((r) => r.id));
    for (const region of regionsNeedingPois(published)) {
      if (refreshing.has(region.id)) {
        continue; // comes with the map below
      }
      const stored = installedRegions().find((r) => r.id === region.id);
      if (stored && (await downloadPois(region, allowMetered))) {
        writeMetadata({
          ...stored,
          negocios: region.negocios,
          negociosBytes: region.negociosBytes,
          negociosGerado: region.negociosGerado,
        });
      }
    }
    for (const region of toRefresh) {
      try {
        await downloadRegion(region, undefined, { allowMetered });
        done += 1;
      } catch {
        // One country failing cannot stop the others from being refreshed.
      }
    }
    return done;
  } catch {
    return 0;
  }
}

/**
 * Drops country maps and business files whose size is not the published one.
 *
 * 7.0.61 moved a finished system download without waiting for it and then had
 * the system delete the original (`systemDownload`): across filesystems the
 * move is a copy, and it could be cut short — a map that fails to open (and
 * falls back to the Internet tiles in silence) or a business file read wrong.
 * Run once at start-up, before any download of this run. A cut-short map goes
 * but its identification stays, so the Wi-Fi refresh fetches it again
 * (`droppedMaps`); a business file goes and is recorded as missing, which the
 * refresh fetches too. Also cleared: maps with no identification at all (a
 * download cut off by an older version — never used, only taking space) and
 * files left half way to their final name.
 */
export function dropCutShortFiles(): void {
  if (!MAPS.exists) {
    return;
  }
  const named = new Set<string>();
  for (const entry of MAPS.list()) {
    if (!(entry instanceof File) || !entry.uri.endsWith('.json')) {
      continue;
    }
    try {
      const region = JSON.parse(entry.textSync()) as OfflineRegion;
      named.add(region.ficheiro);
      const map = localFile(region);
      if (region.bytes > 0 && map.exists && map.size !== region.bytes) {
        map.delete();
        const pois = poisFile(region);
        if (pois.exists) {
          pois.delete();
        }
        writeMetadata(withoutPois(region));
        continue;
      }
      const pois = poisFile(region);
      if (region.negociosBytes && pois.exists && pois.size !== region.negociosBytes) {
        pois.delete();
        writeMetadata(withoutPois(region));
      }
    } catch {
      // Unreadable: left as it is.
    }
  }
  for (const entry of MAPS.list()) {
    if (!(entry instanceof File)) {
      continue;
    }
    try {
      const name = decodeURIComponent(entry.uri.split('/').pop() ?? '');
      const orphanMap = name.endsWith('.pmtiles') && !named.has(name);
      if (orphanMap || name.endsWith('.recebido')) {
        entry.delete();
      }
    } catch {
      // Left as it is.
    }
  }
}

/**
 * Regions whose identification is on the phone but whose map is not — dropped
 * by `dropCutShortFiles` — to be fetched again by the Wi-Fi refresh.
 */
export function droppedMaps(): string[] {
  if (!MAPS.exists) {
    return [];
  }
  const ids: string[] = [];
  for (const entry of MAPS.list()) {
    if (!(entry instanceof File) || !entry.uri.endsWith('.json')) {
      continue;
    }
    try {
      const region = JSON.parse(entry.textSync()) as OfflineRegion;
      if (!localFile(region).exists) {
        ids.push(region.id);
      }
    } catch {
      // Ignored.
    }
  }
  return ids;
}

/** Deletes a region's downloaded map. */
export function removeRegion(region: OfflineRegion): void {
  const file = localFile(region);
  if (file.exists) {
    file.delete();
  }

  const identification = metadataFile(region);
  if (identification.exists) {
    identification.delete();
  }

  const pois = poisFile(region);
  if (pois.exists) {
    pois.delete();
  }
}

/** How much the downloaded maps take up, in total. */
export function usedBytes(): number {
  if (!MAPS.exists) {
    return 0;
  }

  return MAPS.list().reduce((total, entry) => {
    return entry instanceof File ? total + (entry.size ?? 0) : total;
  }, 0);
}

// --- Helpers -----------------------------------------------------------------

function ensureFolder(folder: Directory): void {
  if (!folder.exists) {
    folder.create({ intermediates: true });
  }
}

function withSlash(uri: string): string {
  return uri.endsWith('/') ? uri : `${uri}/`;
}

function metadataFile(region: OfflineRegion): File {
  return new File(MAPS, `${region.id}.json`);
}

function writeMetadata(region: OfflineRegion): void {
  metadataFile(region).write(JSON.stringify(region));
}

/** Copies a file that came inside the app to a usable place. */
async function copyAsset(module: number, destination: File): Promise<void> {
  const [asset] = await Asset.loadAsync(module);
  if (!asset?.localUri) {
    throw new OfflineMapError(t().errors.bundledAssetFailed);
  }
  await new File(asset.localUri).copy(destination);
}

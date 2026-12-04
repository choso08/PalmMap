import { File } from 'expo-file-system';

import { installedRegions, poisFile, type OfflineRegion } from './offlineMap';
import { distanceMeters } from '../utils/geometry';
import { timed } from './perfLog';
import type { Bounds, Place } from '../types/geo';
import { categoryLabel } from '../utils/categories';
import { isTrailMarkName } from '../utils/poiStyle';

/**
 * Businesses read from the country's business file, on the phone.
 *
 * ## Why
 *
 * The pins used to come only from Overpass: a request per area, a 1.2 s wait
 * after the map stopped, two seconds between requests, and a volunteer server
 * that refuses now and then ("Couldn't search for places"). With the country
 * downloaded, every named business is already on the phone — with hours, phone
 * and website — and the pins appear as fast as the map moves, with or without
 * network.
 *
 * ## How it reads
 *
 * The file is tens of megabytes for a country like Portugal, so it is never
 * read whole. It is split into grid cells (`scripts/build-pois.py` explains
 * the format); the header with the cell index is read once per region, and
 * then only the cells in view, each kept in memory for the next time.
 */

/** Tags to match: a key and its values, or any value with `null`. */
export type TagFilter = { key: string; values: string[] | null }[];

/**
 * Every business in the file. The automatic pins from the phone show all of
 * them — the author asked for as many as possible — where the Overpass pins
 * keep to a short list to keep each request light. A local read costs nothing.
 */
export const ALL_BUSINESSES: TagFilter = [
  'amenity',
  'shop',
  'tourism',
  'leisure',
  'office',
  'craft',
  'healthcare',
].map((key) => ({ key, values: null }));

interface Header {
  v: number;
  grid: number;
  gerado: string;
  count: number;
  cells: Record<string, [number, number]>;
  /** The doors' cells, in files from November 2026 on — see `localDoorsNear`. */
  doors?: Record<string, [number, number]>;
}

/** One record: [lon, lat, name, key, value, hours?, phone?, website?, osm?, address?] */
type PoiRecord = [number, number, string, string, string, string?, string?, string?, string?, string?];

interface OpenFile {
  file: File;
  header: Header;
  /** Where the cell blocks start: after the 10-digit length and the header. */
  base: number;
}

const files = new Map<string, OpenFile | null>();
const cellCache = new Map<string, PoiRecord[]>();
const CELL_CACHE_MAX = 600;

/** Decodes UTF-8 without depending on `TextDecoder`, which Hermes may not have. */
function utf8(bytes: Uint8Array): string {
  const Decoder = (globalThis as { TextDecoder?: new () => { decode(b: Uint8Array): string } })
    .TextDecoder;
  if (Decoder) {
    return new Decoder().decode(bytes);
  }
  // Fast path: bytes to a Latin-1 string in big slices, then the engine's own
  // `escape`/`decodeURIComponent` turn the UTF-8 sequences into characters.
  // Measured on Lisbon's cells (1 MB) in an interpreter without JIT: 79 ms
  // with the byte loop below, 17 ms this way — same text.
  try {
    let latin = '';
    for (let i = 0; i < bytes.length; i += 8192) {
      latin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192) as unknown as number[]);
    }
    return decodeURIComponent(escape(latin));
  } catch {
    // Malformed UTF-8, or no `escape`: the slow loop below.
  }
  let out = '';
  let i = 0;
  const chunk: number[] = [];
  const flush = () => {
    out += String.fromCharCode(...chunk);
    chunk.length = 0;
  };
  while (i < bytes.length) {
    const b = bytes[i++];
    let cp: number;
    if (b < 0x80) {
      cp = b;
    } else if (b < 0xe0) {
      cp = ((b & 0x1f) << 6) | (bytes[i++] & 0x3f);
    } else if (b < 0xf0) {
      cp = ((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
    } else {
      cp =
        ((b & 0x07) << 18) |
        ((bytes[i++] & 0x3f) << 12) |
        ((bytes[i++] & 0x3f) << 6) |
        (bytes[i++] & 0x3f);
    }
    if (cp > 0xffff) {
      cp -= 0x10000;
      chunk.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    } else {
      chunk.push(cp);
    }
    if (chunk.length > 4096) {
      flush();
    }
  }
  flush();
  return out;
}

function readRange(file: File, offset: number, length: number): Uint8Array {
  const handle = file.open();
  try {
    handle.offset = offset;
    return handle.readBytes(length);
  } finally {
    handle.close();
  }
}

/**
 * A business file's own name in the caches: the region and when its file was
 * made. Keyed by the region alone, cells read from last month's file kept
 * answering after the new one landed (code review, 19 November 2026).
 */
function fileKey(region: OfflineRegion): string {
  return `${region.id}|${region.negociosGerado ?? ''}`;
}

/** Least recently used out: a hit goes to the back of the line. */
function lruGet<T>(cache: Map<string, T>, key: string): T | undefined {
  const hit = cache.get(key);
  if (hit !== undefined) {
    cache.delete(key);
    cache.set(key, hit);
  }
  return hit;
}
function lruSet<T>(cache: Map<string, T>, key: string, value: T): void {
  if (cache.size >= CELL_CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) {
      cache.delete(oldest);
    }
  }
  cache.set(key, value);
}

function openRegion(region: OfflineRegion): OpenFile | null {
  const key = fileKey(region);
  if (files.has(key)) {
    return files.get(key) ?? null;
  }
  let opened: OpenFile | null = null;
  try {
    const file = poisFile(region);
    if (file.exists) {
      const length = Number(utf8(readRange(file, 0, 10)));
      const header = JSON.parse(utf8(readRange(file, 10, length))) as Header;
      if (header.v === 1 && header.grid > 0) {
        opened = { file, header, base: 10 + length };
      }
    }
  } catch {
    // A damaged file is the same as none: the pins fall back to the tiles.
    // Not kept: a file being replaced reads again next time.
    return null;
  }
  files.set(key, opened);
  return opened;
}

/** The installed region with a business file that covers the centre of the view. */
export function poisRegionFor(bounds: Bounds): OfflineRegion | null {
  return poisRegionsFor(bounds)[0] ?? null;
}

/** At most this many business files read for one view. */
const MAX_FILES_IN_VIEW = 4;

/**
 * Every installed region with a business file that touches the view, the one
 * covering its centre first. A country downloaded by zones (Norte, Centro…)
 * has one file per zone, and a view across the border needs both.
 */
function poisRegionsFor(bounds: Bounds): OfflineRegion[] {
  const lon = (bounds.west + bounds.east) / 2;
  const lat = (bounds.south + bounds.north) / 2;
  const centre: OfflineRegion[] = [];
  const touching: OfflineRegion[] = [];
  for (const r of installedRegions()) {
    const [west, south, east, north] = r.bbox ?? [0, 0, 0, 0];
    if (east < bounds.west || west > bounds.east || north < bounds.south || south > bounds.north) {
      continue;
    }
    if (!poisFile(r).exists) {
      continue;
    }
    if (lon >= west && lon <= east && lat >= south && lat <= north) {
      centre.push(r);
    } else {
      touching.push(r);
    }
  }
  // Without one under the centre, the view is not in a downloaded area:
  // the caller asks the Internet, as before zones.
  return centre.length ? [...centre, ...touching].slice(0, MAX_FILES_IN_VIEW) : [];
}

function readCell(region: OfflineRegion, opened: OpenFile, cell: string): PoiRecord[] {
  const cacheKey = `${fileKey(region)}|${cell}`;
  const cached = lruGet(cellCache, cacheKey);
  if (cached) {
    return cached;
  }
  const where = opened.header.cells[cell];
  let records: PoiRecord[] = [];
  if (where) {
    try {
      records = JSON.parse(utf8(readRange(opened.file, opened.base + where[0], where[1])));
    } catch {
      // Not kept: an empty cell remembered for a failed read stays empty.
      return [];
    }
  }
  lruSet(cellCache, cacheKey, records);
  return records;
}

function matches(record: PoiRecord, filter: TagFilter): boolean {
  return filter.some((f) => f.key === record[3] && (f.values === null || f.values.includes(record[4])));
}

/** OpenStreetMap ids carry their type (`n`, `w`, `r`); `Place.id` is a number. */
function numericId(osm: string | undefined, fallback: number): number {
  const m = /^([nwr])(\d+)$/.exec(osm ?? '');
  if (!m) {
    return -fallback;
  }
  const n = Number(m[2]);
  return m[1] === 'n' ? n : m[1] === 'w' ? 1e13 + n : 2e13 + n;
}

function toPlace(r: PoiRecord, index: number): Place {
  return {
    id: numericId(r[8], index + 1),
    name: r[2],
    address: r[9] ?? '',
    coordinates: { latitude: r[1], longitude: r[0] },
    category: categoryLabel({ [r[3]]: r[4] }),
    kindKey: r[3],
    kindValue: r[4],
    details: {
      phone: r[6] || undefined,
      website: r[7] || undefined,
      openingHours: r[5] || undefined,
    },
  };
}

/**
 * The businesses in view, from the phone. `null` when no downloaded country
 * with a business file covers the view — then the caller asks Overpass.
 *
 * Synchronous on purpose: it is a few small reads from a local file, and an
 * answer in the same frame is the whole point.
 */
export function localPlacesInBounds(
  bounds: Bounds,
  filter: TagFilter,
  limit = 300,
): Place[] | null {
  const files = poisRegionsFor(bounds)
    .map((region) => ({ region, opened: openRegion(region) }))
    .filter((f): f is { region: OfflineRegion; opened: OpenFile } => f.opened !== null);
  if (files.length === 0) {
    return null;
  }

  const centreLon = (bounds.west + bounds.east) / 2;
  const centreLat = (bounds.south + bounds.north) / 2;
  // Records, not places, until the few that are kept: building a `Place`
  // (with its category label) for every business in a city view was most of
  // the work.
  const found: { record: PoiRecord; index: number; d: number }[] = [];
  let index = 0;
  let ring: (() => void) | null = null;
  for (const { region, opened } of files) {
    const g = opened.header.grid;
    const x0 = Math.floor(bounds.west / g);
    const x1 = Math.floor(bounds.east / g);
    const y0 = Math.floor(bounds.south / g);
    const y1 = Math.floor(bounds.north / g);
    // A view that would touch hundreds of cells is too far out for pins anyway.
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 400) {
      return [];
    }
    for (let x = x0; x <= x1; x += 1) {
      for (let y = y0; y <= y1; y += 1) {
        for (const r of readCell(region, opened, `${x},${y}`)) {
          index += 1;
          const [lon, lat] = r;
          if (lon < bounds.west || lon > bounds.east || lat < bounds.south || lat > bounds.north) {
            continue;
          }
          if (!matches(r, filter) || isTrailMarkName(r[2])) {
            continue;
          }
          const dx = lon - centreLon;
          const dy = lat - centreLat;
          found.push({ record: r, index, d: dx * dx + dy * dy });
        }
      }
    }
    // The ring is warmed for the file under the centre only.
    ring ??= () => prefetchAround(region, opened, x0, x1, y0, y1);
  }
  // The nearest the centre first, when there are more than fit on screen.
  // **The same name and kind a stone's throw apart is one place.** OSM often
  // has a car park twice — the area and a point, or two halves of one lot —
  // and the map showed "Parque da Biblioteca" twice (author's photo). The
  // nearer copy stays.
  const kept: Place[] = [];
  for (const { record, index: n } of found.sort((a, b) => a.d - b.d)) {
    if (kept.length >= limit) {
      break;
    }
    const twin = kept.some(
      (k) =>
        k.kindValue === record[4] &&
        k.name === record[2] &&
        distanceMeters(k.coordinates, { latitude: record[1], longitude: record[0] }) <= SAME_PLACE_M,
    );
    if (!twin) {
      kept.push(toPlace(record, n));
    }
  }
  ring?.();
  return kept;
}

/**
 * The ring of cells around the view, read a few at a time once the map is
 * idle, so a pan lands on cells already in memory. Local reads only — a
 * cache warmed from the phone's own file, nothing asked of anyone.
 */
let prefetchTimer: ReturnType<typeof setTimeout> | null = null;
const PREFETCH_PER_TICK = 2;
/** At most this many cells warmed per view, well under the cache's size. */
const PREFETCH_MAX = 24;
function prefetchAround(
  region: OfflineRegion,
  opened: OpenFile,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
): void {
  if (prefetchTimer) {
    clearTimeout(prefetchTimer);
    prefetchTimer = null;
  }
  const todo: string[] = [];
  for (let x = x0 - 1; x <= x1 + 1; x += 1) {
    for (let y = y0 - 1; y <= y1 + 1; y += 1) {
      const cell = `${x},${y}`;
      if (opened.header.cells[cell] && !cellCache.has(`${fileKey(region)}|${cell}`)) {
        todo.push(cell);
      }
    }
  }
  // A wide view's ring is many cells; a pan needs only a few of them.
  todo.splice(PREFETCH_MAX);
  const tick = () => {
    prefetchTimer = null;
    timed('pins: prefetch', () => {
      for (const cell of todo.splice(0, PREFETCH_PER_TICK)) {
        readCell(region, opened, cell);
      }
    });
    if (todo.length) {
      prefetchTimer = setTimeout(tick, 50);
    }
  };
  if (todo.length) {
    // After the pins of this view are drawn.
    prefetchTimer = setTimeout(tick, 400);
  }
}

/** How close two records with the same name and kind must be to count as one. */
const SAME_PLACE_M = 150;

/** One door: [lon, lat, main (1) or not (0)]. */
type DoorRecord = [number, number, number];

const doorCache = new Map<string, DoorRecord[]>();

/**
 * The doors (`entrance=*`) within `radiusM` of a point, from the downloaded
 * country's business file — so that arriving at a place's door works with no
 * network (author's request). `null` when no downloaded file with doors covers
 * the point; then only Overpass can say.
 */
export function localDoorsNear(
  point: { latitude: number; longitude: number },
  radiusM: number,
): { latitude: number; longitude: number; main: boolean }[] | null {
  const lat = point.latitude;
  const lon = point.longitude;
  const region = poisRegionFor({ west: lon, east: lon, south: lat, north: lat });
  const opened = region ? openRegion(region) : null;
  if (!region || !opened || !opened.header.doors) {
    return null;
  }
  const g = opened.header.grid;
  const dLat = radiusM / 111320;
  const dLon = radiusM / (111320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const out: { latitude: number; longitude: number; main: boolean }[] = [];
  for (let x = Math.floor((lon - dLon) / g); x <= Math.floor((lon + dLon) / g); x += 1) {
    for (let y = Math.floor((lat - dLat) / g); y <= Math.floor((lat + dLat) / g); y += 1) {
      const cell = `${x},${y}`;
      const cacheKey = `${fileKey(region)}|${cell}`;
      let records: DoorRecord[] = lruGet(doorCache, cacheKey) ?? [];
      if (!doorCache.has(cacheKey)) {
        const where = opened.header.doors[cell];
        let ok = true;
        if (where) {
          try {
            records = JSON.parse(utf8(readRange(opened.file, opened.base + where[0], where[1])));
          } catch {
            records = [];
            ok = false;
          }
        }
        if (ok) {
          lruSet(doorCache, cacheKey, records);
        }
      }
      for (const [dlon, dlat, main] of records) {
        const door = { latitude: dlat, longitude: dlon };
        if (distanceMeters(point, door) <= radiusM) {
          out.push({ ...door, main: main === 1 });
        }
      }
    }
  }
  return out;
}

/** How far around the view a business named in the search is looked for. */
const LOCAL_SEARCH_PAD_DEG = 0.05;

/**
 * Businesses named like the text, from a downloaded country's business file,
 * around the view — when the search services found nothing or could not be
 * asked. Every word typed must be in the name, accents and case aside.
 */
export function businessesNamed(term: string, view: Bounds | null): Place[] {
  if (!view) {
    return [];
  }
  const words = plainText(term).split(/\s+/).filter((w) => w.length > 1);
  if (words.length === 0) {
    return [];
  }
  const around: Bounds = {
    south: view.south - LOCAL_SEARCH_PAD_DEG,
    north: view.north + LOCAL_SEARCH_PAD_DEG,
    west: view.west - LOCAL_SEARCH_PAD_DEG,
    east: view.east + LOCAL_SEARCH_PAD_DEG,
  };
  try {
    const places = localPlacesInBounds(around, ALL_BUSINESSES, 5000) ?? [];
    return places.filter((p) => words.every((w) => plainText(p.name).includes(w))).slice(0, 12);
  } catch {
    return [];
  }
}

function plainText(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

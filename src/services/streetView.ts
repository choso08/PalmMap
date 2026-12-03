import axios from 'axios';
import { PANORAMAX_URL, STREET_VIEW_TAP_M, STREET_VIEW_TIMEOUT_MS, USER_AGENT, UA_HEADERS } from './config';
import type { Coordinates } from '../types/geo';
import type { PanoramaxPictureFeature, PanoramaxPicturesResponse } from '../types/photos';
import { distanceMeters } from '../utils/geometry';
import { hasMapillary, mapillaryById, mapillaryCandidates } from './mapillary';

/**
 * Street view from Panoramax, the open street-level photo service (OSM France
 * and IGN; CC BY-SA, no key) — author's request, 19 November 2026.
 *
 * Coverage was measured first (`sondar: streetview`, 250 points in ten towns):
 * Évora has plenty, most of it 360°; Lisbon's Baixa and Porto a few streets;
 * Almada, Seixal, Coimbra, Braga, Faro and Viseu nearly nothing. So the map
 * draws where pictures exist (the coverage layer, in `MapView`) and only
 * there does a tap open one: nothing is promised where there is none.
 */

export interface StreetPicture {
  /** Panoramax's id, or `mly:<id>` for a Mapillary picture. */
  id: string;
  /** Whose picture, for the credit. */
  source: 'panoramax' | 'mapillary';
  collection: string;
  coordinates: Coordinates;
  /** The picture itself, 2048 px wide. */
  uri: string;
  /** A 500 px version, shown while the big one arrives. */
  thumbUri: string | null;
  /** Which way the camera looked, degrees from north, when known. */
  azimuth: number | null;
  /** A 360° picture (equirectangular), to be turned with the finger. */
  spherical: boolean;
  /** When it was taken (ms), or null. */
  takenAt: number | null;
  /** Who took it, for the credit the licence asks for. */
  author: string | null;
  /** The pictures before and after in the same sequence, by id. */
  prev: string | null;
  next: string | null;
}

const client = axios.create({
  timeout: STREET_VIEW_TIMEOUT_MS,
  headers: { ...UA_HEADERS },
});

function fromFeature(f: PanoramaxPictureFeature): StreetPicture | null {
  const [lon, lat] = f.geometry?.coordinates ?? [];
  if (!f.id || typeof lat !== 'number' || typeof lon !== 'number') {
    return null;
  }
  const uri = f.assets?.sd?.href ?? f.assets?.hd?.href ?? f.assets?.thumb?.href;
  if (!uri) {
    return null;
  }
  const link = (rel: string) => f.links?.find((l) => l.rel === rel)?.id ?? null;
  const taken = f.properties?.datetime ? Date.parse(f.properties.datetime) : NaN;
  const azimuth = f.properties?.['view:azimuth'];
  return {
    id: f.id,
    source: 'panoramax',
    collection: f.collection ?? '',
    coordinates: { latitude: lat, longitude: lon },
    uri,
    thumbUri: f.assets?.thumb?.href ?? null,
    azimuth: typeof azimuth === 'number' ? azimuth : null,
    spherical: f.properties?.['pers:interior_orientation']?.field_of_view === 360,
    takenAt: Number.isFinite(taken) ? taken : null,
    author: f.providers?.find((p) => p.roles?.includes('producer'))?.name ?? f.providers?.[0]?.name ?? null,
    prev: link('prev'),
    next: link('next'),
  };
}

/**
 * Pictures near the tap counted as "here": the nearest, and any within this
 * many metres more. Among them the newest is shown, as Google's street view
 * opens on its latest pictures of a street (author, 2 December 2026).
 */
const SAME_SPOT_M = 20;

/**
 * The other dates at the place last tapped, by the id of the picture shown
 * for it: one picture per month, the nearest of that month, newest first.
 */
const datesFor = new Map<string, StreetPicture[]>();

/**
 * At the place last tapped, the picture each service would show (its newest at
 * the spot, else its nearest), by the id of the picture opened: the viewer's
 * Panoramax / Mapillary switch.
 */
const sourcesFor = new Map<string, Partial<Record<StreetPicture['source'], StreetPicture>>>();

/** The pictures of each service at the place a picture was opened for. */
export function picturesBySource(id: string): Partial<Record<StreetPicture['source'], StreetPicture>> {
  return sourcesFor.get(id) ?? {};
}

/** The dates to choose from at the place a picture was opened for (empty: just one). */
export function otherDates(id: string): StreetPicture[] {
  return datesFor.get(id) ?? [];
}

/** "2024-03" of a picture, or "" when its date is unknown. */
export function monthOf(p: StreetPicture): string {
  if (p.takenAt == null) {
    return '';
  }
  const d = new Date(p.takenAt);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * The picture to open for a tap, within `radius` metres, or null:
 * Panoramax's and, with the person's Mapillary key, Mapillary's. Of those at
 * the nearest spot the newest; the older ones stay as dates to choose from
 * (`otherDates`).
 */
export async function pictureNear(
  at: Coordinates,
  radius = STREET_VIEW_TAP_M,
  source: 'both' | 'panoramax' | 'mapillary' = 'both',
): Promise<StreetPicture | null> {
  // Mapillary alone needs the person's key; without it Panoramax is asked.
  const askOpen = source !== 'mapillary' || !hasMapillary();
  const askMapillary = source !== 'panoramax';
  const [open, mapillary] = await Promise.all([
    askOpen ? panoramaxCandidates(at, radius).catch((error) => error as Error) : Promise.resolve([] as StreetPicture[]),
    askMapillary ? mapillaryCandidates(at, radius).catch(() => [] as StreetPicture[]) : Promise.resolve([] as StreetPicture[]),
  ]);
  if (open instanceof Error && mapillary.length === 0) {
    throw open;
  }
  const all = [...(open instanceof Error ? [] : open), ...mapillary]
    .map((p) => ({ p, d: distanceMeters(at, p.coordinates) }))
    .filter((c) => c.d <= radius);
  if (all.length === 0) {
    return null;
  }
  const nearest = Math.min(...all.map((c) => c.d));
  const newest = (x: StreetPicture, y: StreetPicture) => (y.takenAt ?? 0) - (x.takenAt ?? 0);
  const spot = all.filter((c) => c.d <= nearest + SAME_SPOT_M).map((c) => c.p);
  spot.sort(newest);
  const chosen = await complete(spot[0]);
  if (!chosen) {
    return null;
  }
  // One per month, the nearest of each; the chosen one stands for its month.
  const byMonth = new Map<string, { p: StreetPicture; d: number }>();
  byMonth.set(monthOf(chosen), { p: chosen, d: -1 });
  for (const c of all) {
    const month = monthOf(c.p);
    const kept = byMonth.get(month);
    if (month && (!kept || c.d < kept.d)) {
      byMonth.set(month, c);
    }
  }
  const dates = [...byMonth.values()].map((c) => c.p).filter((p) => monthOf(p) !== '');
  dates.sort(newest);
  if (dates.length > 1) {
    datesFor.set(chosen.id, dates);
  }
  // Each service's own picture for this place, for the viewer's switch.
  const bySource: Partial<Record<StreetPicture['source'], StreetPicture>> = { [chosen.source]: chosen };
  for (const kind of ['panoramax', 'mapillary'] as const) {
    if (kind === chosen.source) {
      continue;
    }
    const mine = all.filter((c) => c.p.source === kind);
    if (mine.length === 0) {
      continue;
    }
    const closest = Math.min(...mine.map((c) => c.d));
    const there = mine.filter((c) => c.d <= closest + SAME_SPOT_M).map((c) => c.p);
    there.sort(newest);
    bySource[kind] = there[0];
  }
  if (Object.keys(bySource).length > 1) {
    sourcesFor.set(chosen.id, bySource);
  }
  return chosen;
}

/**
 * A picture from a search, ready to show: Mapillary's asked by id (its
 * sequence comes with it); a Panoramax one without sequence links asks its
 * item for them, or it would never walk (‹ › stay off).
 */
function complete(p: StreetPicture): Promise<StreetPicture | null> {
  if (p.source === 'mapillary') {
    return pictureById(p.id);
  }
  if (!p.prev && !p.next && p.collection) {
    const full = askPicture(p.id, p.collection)
      .then((x) => x ?? p)
      .catch(() => p);
    pictures.set(p.id, full);
    return full;
  }
  pictures.set(p.id, Promise.resolve(p));
  return Promise.resolve(p);
}

async function panoramaxCandidates(at: Coordinates, radius: number): Promise<StreetPicture[]> {
  const dLat = radius / 111320;
  const dLon = dLat / Math.cos((at.latitude * Math.PI) / 180);
  const bbox = [at.longitude - dLon, at.latitude - dLat, at.longitude + dLon, at.latitude + dLat]
    .map((n) => n.toFixed(6))
    .join(',');
  const { data } = await client.get<PanoramaxPicturesResponse>(`${PANORAMAX_URL}/search?bbox=${bbox}&limit=100`);
  return (data.features ?? []).map(fromFeature).filter((p): p is StreetPicture => p !== null);
}

/**
 * Panoramax's nearest picture only: what is shown when a Mapillary picture
 * will not load. Mapillary's pictures come from Facebook's servers, which
 * some browsers' tracking protection and ad blockers refuse (author's
 * screenshot, Firefox on Windows, 2 December 2026).
 */
export function openPictureNear(at: Coordinates, radius = STREET_VIEW_TAP_M): Promise<StreetPicture | null> {
  return panoramaxNear(at, radius);
}

async function panoramaxNear(at: Coordinates, radius: number): Promise<StreetPicture | null> {
  const dLat = radius / 111320;
  const dLon = dLat / Math.cos((at.latitude * Math.PI) / 180);
  const bbox = [at.longitude - dLon, at.latitude - dLat, at.longitude + dLon, at.latitude + dLat]
    .map((n) => n.toFixed(6))
    .join(',');
  const { data } = await client.get<PanoramaxPicturesResponse>(`${PANORAMAX_URL}/search?bbox=${bbox}&limit=50`);
  let best: { p: StreetPicture; d: number } | null = null;
  for (const f of data.features ?? []) {
    const p = fromFeature(f);
    if (!p) {
      continue;
    }
    const d = distanceMeters(at, p.coordinates);
    if (d <= radius && (!best || d < best.d)) {
      best = { p, d };
    }
  }
  if (!best) {
    return null;
  }
  const found = best.p;
  // The search answer may leave out the sequence links, and a picture kept
  // without them never walks (‹ › stay off): ask the item for them then.
  if (!found.prev && !found.next && found.collection) {
    const full = askPicture(found.id, found.collection)
      .then((p) => p ?? found)
      .catch(() => found);
    pictures.set(found.id, full);
    return full;
  }
  pictures.set(found.id, Promise.resolve(found));
  return found;
}

/**
 * One picture by id — the next or previous of a sequence, or a place's
 * `panoramax` tag. The item address when the sequence is known (it carries
 * the prev/next links), the search by id otherwise.
 */
async function askPicture(id: string, collection?: string): Promise<StreetPicture | null> {
  if (id.startsWith('mly:')) {
    return mapillaryById(id);
  }
  if (collection) {
    const { data } = await client.get<PanoramaxPictureFeature>(
      `${PANORAMAX_URL}/collections/${encodeURIComponent(collection)}/items/${encodeURIComponent(id)}`,
    );
    return fromFeature(data);
  }
  const { data } = await client.get<PanoramaxPicturesResponse>(
    `${PANORAMAX_URL}/search?ids=${encodeURIComponent(id)}&limit=1`,
  );
  const first = data.features?.[0];
  if (!first?.id || !first.collection) {
    return first ? fromFeature(first) : null;
  }
  // The search answer may leave out the sequence links: ask the item.
  return first.links?.some((l) => l.rel === 'next' || l.rel === 'prev')
    ? fromFeature(first)
    : askPicture(first.id, first.collection);
}

/**
 * Pictures already asked, by id — the step back is then instant. Kept for
 * the session; a walk along a street is a few hundred small answers at most.
 */
const pictures = new Map<string, Promise<StreetPicture | null>>();

export function pictureById(id: string, collection?: string): Promise<StreetPicture | null> {
  let asked = pictures.get(id);
  if (!asked) {
    asked = askPicture(id, collection);
    pictures.set(id, asked);
    // A failure is not kept: the next tap asks again.
    asked.catch(() => pictures.delete(id));
  }
  return asked;
}

/**
 * Gets the pictures before and after ready — their answer and their image —
 * so a step along the street shows at once instead of waiting for the
 * network (author: "not very fluid", 19 November 2026). Two steps ahead in
 * the direction being walked, one behind.
 *
 * The images are handed to `onImage`, for the sheet to draw out of sight
 * with the app's User-Agent: `Image.prefetch` sends none, and the loaded
 * image stays in the image cache under its address all the same.
 */
export function preloadAround(
  picture: StreetPicture,
  forward: 'next' | 'prev',
  onImage: (uri: string) => void,
): void {
  const warm = (id: string | null, depth: number, dir: 'next' | 'prev') => {
    if (!id || depth <= 0) {
      return;
    }
    void pictureById(id, picture.collection || undefined)
      .then((p) => {
        if (!p) {
          return;
        }
        onImage(p.uri);
        warm(p[dir], depth - 1, dir);
      })
      .catch(() => undefined);
  };
  const back = forward === 'next' ? 'prev' : 'next';
  warm(picture[forward], 2, forward);
  warm(picture[back], 1, back);
}

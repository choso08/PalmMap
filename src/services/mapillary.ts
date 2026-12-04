import axios from 'axios';
import { useEffect, useState } from 'react';

import { accountKey, accountKeyNow } from './accountKeys';
import { STREET_VIEW_TIMEOUT_MS, UA_HEADERS } from './config';
import type { Coordinates } from '../types/geo';
import type { MapillaryImage, MapillaryList } from '../types/mapillary';
import type { StreetPicture } from './streetView';

/**
 * Street-level pictures from Mapillary (CC BY-SA 4.0), with the person's own
 * client token (`accountKeys.ts`): far more coverage than Panoramax in
 * Portugal, but it needs an account, and a token inside the APK is not done.
 * Without a token nothing here is asked.
 */

/**
 * **A browser that will not load Mapillary's pictures** (author's screenshot,
 * Firefox on Windows, 4 December 2026: "could not open the photo", again).
 * Mapillary serves its images from Facebook's servers (`fbcdn.net`), which
 * Firefox's tracking protection — on by default — refuses as a
 * social-media tracker, CORS or not (uBlock Origin lets them through). Once a picture fails that way in a browser, Mapillary
 * is left out there: its green lines would only promise pictures that cannot
 * open. Kept in the browser (`localStorage`), and given another try a week on.
 */
const BLOCKED_KEY = 'palmmap.mapillaryBloqueado';
const BLOCKED_RETRY_MS = 7 * 24 * 3600 * 1000;
let blockedAt: number | null = (() => {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(BLOCKED_KEY) : null;
    const at = raw ? Number(raw) : NaN;
    return Number.isFinite(at) && Date.now() - at < BLOCKED_RETRY_MS ? at : null;
  } catch {
    return null;
  }
})();
const blockedListeners = new Set<() => void>();

/** Mapillary's pictures did not load in this browser (only ever set on the web). */
export function mapillaryImagesBlocked(): boolean {
  return blockedAt !== null;
}

export function markMapillaryImagesBlocked(): void {
  if (blockedAt !== null) {
    return;
  }
  blockedAt = Date.now();
  try {
    localStorage.setItem(BLOCKED_KEY, String(blockedAt));
  } catch {
    // Private window or blocked storage: this session only.
  }
  blockedListeners.forEach((l) => l());
}

export function onMapillaryBlockedChange(listener: () => void): () => void {
  blockedListeners.add(listener);
  return () => {
    blockedListeners.delete(listener);
  };
}

const GRAPH_URL = 'https://graph.mapillary.com';
const FIELDS =
  'id,thumb_2048_url,thumb_256_url,geometry,computed_geometry,captured_at,is_pano,compass_angle,computed_compass_angle,creator,sequence';

/** Mapillary's coverage tiles (lines for sequences, dots for pictures), with the token. */
export function mapillaryTiles(token: string): string {
  return `https://tiles.mapillary.com/maps/vtp/mly1_public/2/{z}/{x}/{y}?access_token=${encodeURIComponent(token)}`;
}
/** Their tiles stop at 14; MapLibre enlarges above it. */
export const MAPILLARY_TILES_MAXZOOM = 14;

const client = axios.create({ timeout: STREET_VIEW_TIMEOUT_MS, headers: { ...UA_HEADERS } });

/** Each sequence's picture ids in order, for ‹ ›; kept for the session. */
const sequences = new Map<string, Promise<string[]>>();

function sequenceIds(sequence: string, token: string): Promise<string[]> {
  let asked = sequences.get(sequence);
  if (!asked) {
    asked = client
      .get<MapillaryList<{ id: string }>>(`${GRAPH_URL}/image_ids`, {
        params: { sequence_id: sequence, access_token: token },
      })
      .then(({ data }) => (data.data ?? []).map((d) => d.id));
    sequences.set(sequence, asked);
    asked.catch(() => sequences.delete(sequence));
  }
  return asked;
}

async function fromImage(m: MapillaryImage, token: string): Promise<StreetPicture | null> {
  const point = m.computed_geometry?.coordinates ?? m.geometry?.coordinates;
  const uri = m.thumb_2048_url;
  if (!point || !uri) {
    return null;
  }
  let prev: string | null = null;
  let next: string | null = null;
  if (m.sequence) {
    try {
      const ids = await sequenceIds(m.sequence, token);
      const i = ids.indexOf(m.id);
      if (i >= 0) {
        prev = i > 0 ? `mly:${ids[i - 1]}` : null;
        next = i < ids.length - 1 ? `mly:${ids[i + 1]}` : null;
      }
    } catch {
      // No walking along: the picture still shows.
    }
  }
  const azimuth = m.computed_compass_angle ?? m.compass_angle;
  return {
    id: `mly:${m.id}`,
    source: 'mapillary',
    collection: m.sequence ?? '',
    coordinates: { latitude: point[1], longitude: point[0] },
    uri,
    thumbUri: m.thumb_256_url ?? null,
    azimuth: typeof azimuth === 'number' ? azimuth : null,
    spherical: m.is_pano === true,
    takenAt: typeof m.captured_at === 'number' ? m.captured_at : null,
    author: m.creator?.username ?? null,
    prev,
    next,
  };
}

/** Whether a Mapillary token is set (for the coverage layer and the "none" text). */
export function hasMapillary(): boolean {
  return accountKeyNow('mapillary') != null && !mapillaryImagesBlocked();
}

/**
 * Mapillary's pictures within `radius` m of a point (none without a token),
 * without their sequence: the one chosen is asked again by id
 * (`mapillaryById`) for that.
 */
export async function mapillaryCandidates(at: Coordinates, radius: number): Promise<StreetPicture[]> {
  const token = await accountKey('mapillary');
  if (!token || mapillaryImagesBlocked()) {
    return [];
  }
  const dLat = radius / 111320;
  const dLon = dLat / Math.cos((at.latitude * Math.PI) / 180);
  const bbox = [at.longitude - dLon, at.latitude - dLat, at.longitude + dLon, at.latitude + dLat]
    .map((n) => n.toFixed(6))
    .join(',');
  const { data } = await client.get<MapillaryList<MapillaryImage>>(`${GRAPH_URL}/images`, {
    params: { fields: FIELDS, bbox, limit: 100, access_token: token },
  });
  const found: StreetPicture[] = [];
  for (const m of data.data ?? []) {
    const point = m.computed_geometry?.coordinates ?? m.geometry?.coordinates;
    if (!point || !m.thumb_2048_url) {
      continue;
    }
    const azimuth = m.computed_compass_angle ?? m.compass_angle;
    found.push({
      id: `mly:${m.id}`,
      source: 'mapillary',
      collection: m.sequence ?? '',
      coordinates: { latitude: point[1], longitude: point[0] },
      uri: m.thumb_2048_url,
      thumbUri: m.thumb_256_url ?? null,
      azimuth: typeof azimuth === 'number' ? azimuth : null,
      spherical: m.is_pano === true,
      takenAt: typeof m.captured_at === 'number' ? m.captured_at : null,
      author: m.creator?.username ?? null,
      prev: null,
      next: null,
    });
  }
  return found;
}

/** One Mapillary picture by its `mly:<id>`. */
export async function mapillaryById(id: string): Promise<StreetPicture | null> {
  const token = await accountKey('mapillary');
  if (!token) {
    return null;
  }
  const { data } = await client.get<MapillaryImage>(`${GRAPH_URL}/${encodeURIComponent(id.replace(/^mly:/, ''))}`, {
    params: { fields: FIELDS, access_token: token },
  });
  return fromImage(data, token);
}

/** Whether this browser refused Mapillary's pictures, kept current. */
export function useMapillaryBlocked(): boolean {
  const [blocked, setBlocked] = useState(mapillaryImagesBlocked);
  useEffect(() => onMapillaryBlockedChange(() => setBlocked(mapillaryImagesBlocked())), []);
  return blocked;
}

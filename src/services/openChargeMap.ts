import axios from 'axios';

import { accountKey } from './accountKeys';
import { REQUEST_TIMEOUT_MS, UA_HEADERS } from './config';
import type { Coordinates } from '../types/geo';
import type { OcmPoi } from '../types/openchargemap';
import { distanceMeters } from '../utils/geometry';

/**
 * Chargers from Open Charge Map (CC BY 4.0 for most of its data), with the
 * person's own key (`accountKeys.ts`; it answers 403 without one, `sondar:
 * ev_prices`). Gives what OpenStreetMap rarely has: each charger's power and
 * the price its operator states (`UsageCost`, free text, as entered there).
 */

const POI_URL = 'https://api.openchargemap.io/v3/poi/';
/** Charger answers kept a quarter of an hour. */
const KEEP_MS = 15 * 60 * 1000;

export interface Charger {
  id: number;
  name: string;
  operator: string | null;
  coordinates: Coordinates;
  /** The price as written on Open Charge Map ("0,39 €/kWh"), or null. */
  cost: string | null;
  /** Highest power, kW. */
  powerKw: number | null;
  /** "CCS (Type 2) 150 kW ×2", one per kind of plug. */
  plugs: { type: string; kw: number | null; count: number }[];
  operational: boolean | null;
}

function fromPoi(p: OcmPoi): Charger {
  const plugs: Charger['plugs'] = [];
  for (const c of p.Connections ?? []) {
    const type = c.ConnectionType?.Title?.trim() || '';
    const kw = typeof c.PowerKW === 'number' && c.PowerKW > 0 ? c.PowerKW : null;
    const same = plugs.find((x) => x.type === type && x.kw === kw);
    if (same) {
      same.count += c.Quantity && c.Quantity > 0 ? c.Quantity : 1;
    } else {
      plugs.push({ type, kw, count: c.Quantity && c.Quantity > 0 ? c.Quantity : 1 });
    }
  }
  const powers = plugs.map((x) => x.kw ?? 0).filter((kw) => kw > 0 && kw <= 400);
  return {
    id: p.ID,
    name: p.AddressInfo.Title?.trim() || '',
    operator: p.OperatorInfo?.Title?.trim() || null,
    coordinates: { latitude: p.AddressInfo.Latitude, longitude: p.AddressInfo.Longitude },
    cost: p.UsageCost?.trim() || null,
    powerKw: powers.length ? Math.max(...powers) : null,
    plugs,
    operational: p.StatusType?.IsOperational ?? null,
  };
}

const kept = new Map<string, { at: number; data: Promise<Charger[]> }>();

function ask(params: Record<string, string | number>, key: string, timeout = REQUEST_TIMEOUT_MS): Promise<Charger[]> {
  const id = JSON.stringify(params);
  const hit = kept.get(id);
  if (hit && Date.now() - hit.at < KEEP_MS) {
    return hit.data;
  }
  const data = axios
    .get<OcmPoi[]>(POI_URL, {
      params: { output: 'json', compact: 'false', verbose: 'false', distanceunit: 'KM', ...params, key },
      timeout,
      headers: { ...UA_HEADERS, Accept: 'application/json', 'X-API-Key': key },
    })
    .then(({ data: answer }) => (Array.isArray(answer) ? answer.map(fromPoi) : []));
  data.catch(() => kept.delete(id));
  kept.set(id, { at: Date.now(), data });
  return data;
}

/** The charger at `at` (within `sameM` metres), or null; null too without a key. */
export async function chargerAt(at: Coordinates, sameM = 120): Promise<Charger | null> {
  const key = await accountKey('openchargemap');
  if (!key) {
    return null;
  }
  const found = await ask(
    { latitude: at.latitude.toFixed(5), longitude: at.longitude.toFixed(5), distance: 0.3, maxresults: 10 },
    key,
  );
  let best: Charger | null = null;
  let bestM = sameM;
  for (const c of found) {
    const m = distanceMeters(at, c.coordinates);
    if (m < bestM) {
      best = c;
      bestM = m;
    }
  }
  return best;
}

/** Encodes a line as Google's polyline, five decimals (Open Charge Map's `polyline`). */
function encodePolyline5(points: Coordinates[]): string {
  let out = '';
  let lastLat = 0;
  let lastLon = 0;
  const put = (value: number) => {
    let v = value < 0 ? ~(value << 1) : value << 1;
    while (v >= 0x20) {
      out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    out += String.fromCharCode(v + 63);
  };
  for (const p of points) {
    const lat = Math.round(p.latitude * 1e5);
    const lon = Math.round(p.longitude * 1e5);
    put(lat - lastLat);
    put(lon - lastLon);
    lastLat = lat;
    lastLon = lon;
  }
  return out;
}

/**
 * Chargers within `detourKm` of a line (thinned by the caller), in one
 * request, or null without a key — the caller then asks OpenStreetMap.
 */
export async function chargersAlong(line: Coordinates[], detourKm: number): Promise<Charger[] | null> {
  const key = await accountKey('openchargemap');
  if (!key) {
    return null;
  }
  return ask({ polyline: encodePolyline5(line), distance: detourKm, maxresults: 2000 }, key, 60_000);
}

import axios from 'axios';

import { accountKey } from './accountKeys';
import { REQUEST_TIMEOUT_MS, UA_HEADERS } from './config';
import type { Coordinates } from '../types/geo';
import type { TankerkoenigList, TankerkoenigStation } from '../types/tankerkoenig';
import { distanceMeters } from '../utils/geometry';

/**
 * Germany's fuel prices from Tankerkönig (CC BY 4.0, data from the
 * Markttransparenzstelle für Kraftstoffe), with the person's own key
 * (`accountKeys.ts`): nothing is asked without one. Probed in December 2026
 * (`sondar: fuel_europe`): the only open source of German station prices, and
 * it wants a free registration.
 */

const LIST_URL = 'https://creativecommons.tankerkoenig.de/json/list.php';
/** Germany, roughly: a station outside is simply not found. */
const GERMANY = { south: 47.2, north: 55.1, west: 5.8, east: 15.1 };
/** The service's own ceiling for the search radius, km. */
const MAX_RADIUS_KM = 25;
/** Their terms ask for few requests: answers are kept a quarter of an hour. */
const KEEP_MS = 15 * 60 * 1000;

export function inGermany(at: Coordinates): boolean {
  return (
    at.latitude >= GERMANY.south &&
    at.latitude <= GERMANY.north &&
    at.longitude >= GERMANY.west &&
    at.longitude <= GERMANY.east
  );
}

const kept = new Map<string, { at: number; data: Promise<TankerkoenigStation[]> }>();

/** Stations within `radiusKm` of a point; `type` is `all` or one fuel. */
function list(at: Coordinates, radiusKm: number, type: 'all' | 'diesel' | 'e5', key: string) {
  const rad = Math.min(MAX_RADIUS_KM, Math.max(0.1, radiusKm));
  const id = `${at.latitude.toFixed(3)},${at.longitude.toFixed(3)},${rad},${type}`;
  const hit = kept.get(id);
  if (hit && Date.now() - hit.at < KEEP_MS) {
    return hit.data;
  }
  const sort = type === 'all' ? 'dist' : 'price';
  const data = axios
    .get<TankerkoenigList>(LIST_URL, {
      params: { lat: at.latitude.toFixed(5), lng: at.longitude.toFixed(5), rad, sort, type, apikey: key },
      timeout: REQUEST_TIMEOUT_MS,
      headers: { ...UA_HEADERS, Accept: 'application/json' },
    })
    .then(({ data: answer }) => {
      if (!answer?.ok) {
        throw new Error(answer?.message ?? 'Tankerkönig');
      }
      return answer.stations ?? [];
    });
  data.catch(() => kept.delete(id));
  kept.set(id, { at: Date.now(), data });
  return data;
}

const price = (v: number | false | null | undefined): number | null =>
  typeof v === 'number' && v > 0 ? v : null;

/** A station's prices, as the card lists them (fuel names as German stations show them). */
export interface TankerkoenigPrices {
  name: string;
  brand: string | null;
  prices: { fuel: string; price: number }[];
}

/** The station at `at` (within `sameM` metres) with its prices, or null. */
export async function tankerkoenigPricesAt(at: Coordinates, sameM: number): Promise<TankerkoenigPrices | null> {
  if (!inGermany(at)) {
    return null;
  }
  const key = await accountKey('tankerkoenig');
  if (!key) {
    return null;
  }
  const stations = await list(at, 1, 'all', key);
  let best: TankerkoenigStation | null = null;
  let bestM = sameM;
  for (const s of stations) {
    const m = distanceMeters(at, { latitude: s.lat, longitude: s.lng });
    if (m < bestM) {
      best = s;
      bestM = m;
    }
  }
  if (!best) {
    return null;
  }
  const prices: { fuel: string; price: number }[] = [];
  for (const [fuel, value] of [
    ['Diesel', best.diesel],
    ['Super E5', best.e5],
    ['Super E10', best.e10],
  ] as const) {
    const p = price(value);
    if (p != null) {
      prices.push({ fuel, price: p });
    }
  }
  return { name: best.name, brand: best.brand, prices };
}

/** A German station selling one fuel, with its price, for planning stops. */
export interface TankerkoenigPriced {
  id: string;
  name: string;
  brand: string | null;
  coordinates: Coordinates;
  price: number;
}

/**
 * Stations with their price for one fuel around each of `points` (a few along
 * a route, at most `MAX_RADIUS_KM` apart), asked one after another. Empty
 * without a key or for a fuel Tankerkönig does not list (98, LPG).
 */
export async function tankerkoenigAlong(
  points: Coordinates[],
  fuel: 'diesel' | 'e5',
): Promise<TankerkoenigPriced[]> {
  const key = await accountKey('tankerkoenig');
  if (!key) {
    return [];
  }
  const out = new Map<string, TankerkoenigPriced>();
  for (const at of points) {
    if (!inGermany(at)) {
      continue;
    }
    try {
      for (const s of await list(at, MAX_RADIUS_KM, fuel, key)) {
        const p = price(s.price);
        if (p != null && !out.has(s.id)) {
          out.set(s.id, {
            id: s.id,
            name: s.name,
            brand: s.brand,
            coordinates: { latitude: s.lat, longitude: s.lng },
            price: p,
          });
        }
      }
    } catch {
      // One point failing leaves the others.
    }
  }
  return [...out.values()];
}

import { mark, timed } from './perfLog';
import axios from 'axios';
import { File, Paths } from 'expo-file-system';

import { DGEG_FUEL_URL, REQUEST_TIMEOUT_MS, UA_HEADERS } from './config';
import type { DgegAnswer, DgegStationDetail, DgegStationRow } from '../types/dgeg';
import type { Coordinates } from '../types/geo';
import { distanceMeters } from '../utils/geometry';
import { europePricesAt, type EuropeSource } from './europeFuel';
import { inGermany, tankerkoenigPricesAt } from './tankerkoenig';

/**
 * Fuel prices from DGEG, the State's portal every Portuguese station must
 * report its prices to (author's request, December 2026). Open, no key, and
 * its terms allow reuse naming DGEG as the source with the date and time of
 * the prices — which the card shows.
 *
 * DGEG has no search by place, so the stations' positions come from one list
 * (`PesquisarPostos` for the two commonest fuels: every station sells at
 * least one; ~6000 rows, a couple of MB), kept on the phone a week —
 * stations do not move. The prices themselves are asked per station, when its
 * card opens (`GetDadosPosto`, under 2 KB), and kept half an hour.
 */

/** A station with one fuel's price, as the card lists them. */
export interface FuelPrice {
  fuel: string;
  /** Euros per unit. */
  price: number;
  /** "litro", "kg", "m3" */
  unit: string;
  /** When the station last reported it (ms). */
  updatedAt: number;
}

export interface StationPrices {
  /**
   * Whose prices: DGEG (Portugal), Tankerkönig (Germany, with the person's
   * key) or France's, Austria's, Slovenia's or Croatia's service (`europeFuel.ts`).
   */
  source: 'dgeg' | 'tankerkoenig' | EuropeSource;
  name: string;
  brand: string | null;
  prices: FuelPrice[];
}

interface StationSpot {
  id: number;
  lat: number;
  lon: number;
}

/** Gasóleo simples (2101) and Gasolina simples 95 (3201). */
const INDEX_FUELS = '2101,3201';
/** The stations' positions: kept a week. */
const INDEX_KEEP_MS = 7 * 24 * 3600 * 1000;
/** A station's prices: kept half an hour. */
const PRICES_KEEP_MS = 30 * 60 * 1000;
/**
 * A station on the map and DGEG's same station: their points can be a car
 * park apart (OSM marks the forecourt, DGEG the address).
 */
const SAME_STATION_M = 150;
/** DGEG covers Portugal (mainland and islands); elsewhere nothing is asked. */
const PORTUGAL = { south: 32.4, north: 42.2, west: -31.5, east: -6.1 };

const INDEX_COPY = new File(Paths.cache, 'dgeg-postos.json');

let index: Promise<StationSpot[]> | null = null;
const pricesKept = new Map<number, { at: number; data: StationPrices }>();

function inPortugal(at: Coordinates): boolean {
  return (
    at.latitude >= PORTUGAL.south &&
    at.latitude <= PORTUGAL.north &&
    at.longitude >= PORTUGAL.west &&
    at.longitude <= PORTUGAL.east
  );
}

async function dgegGet<T>(path: string, timeout = REQUEST_TIMEOUT_MS): Promise<T> {
  const { data } = await axios.get<DgegAnswer<T>>(DGEG_FUEL_URL + path, {
    timeout,
    headers: { ...UA_HEADERS, Accept: 'application/json' },
  });
  if (!data || data.status !== true) {
    throw new Error('DGEG');
  }
  return data.resultado;
}

/** The stations' positions: the kept copy while fresh, else asked again. */
function stationIndex(): Promise<StationSpot[]> {
  if (!index) {
    index = (async () => {
      let copy: { at: number; spots: StationSpot[] } | null = null;
      try {
        if (INDEX_COPY.exists) {
          copy = timed('fuel: station list read', () => JSON.parse(INDEX_COPY.textSync()));
        }
      } catch {
        copy = null;
      }
      if (copy && Date.now() - copy.at < INDEX_KEEP_MS) {
        return copy.spots;
      }
      try {
        const rows = await dgegGet<DgegStationRow[]>(
          `/PesquisarPostos?idsTiposComb=${INDEX_FUELS}&qtdPorPagina=100000&pagina=1`,
          60_000,
        );
        mark('fuel: station list asked');
        const seen = new Set<number>();
        const spots: StationSpot[] = [];
        for (const row of rows) {
          if (seen.has(row.Id) || typeof row.Latitude !== 'number' || typeof row.Longitude !== 'number') {
            continue;
          }
          seen.add(row.Id);
          spots.push({ id: row.Id, lat: row.Latitude, lon: row.Longitude });
        }
        try {
          INDEX_COPY.write(JSON.stringify({ at: Date.now(), spots }));
        } catch {
          // Not kept: asked again next time.
        }
        return spots;
      } catch (error) {
        if (copy) {
          return copy.spots;
        }
        throw error;
      }
    })().catch((error) => {
      // A failure is not remembered: the next card asks again.
      index = null;
      throw error;
    });
  }
  return index;
}

/** "1,898 €/litro" → 1.898 and "litro". */
function parsePrice(text: string): { price: number; unit: string } | null {
  const match = /([\d.,]+)\s*€(?:\s*\/\s*(\S+))?/.exec(text);
  if (!match) {
    return null;
  }
  const price = Number(match[1].replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(price) && price > 0 ? { price, unit: match[2] ?? 'litro' } : null;
}

/**
 * "2026-11-26 09:25", in Portugal's time. Read as the phone's local time:
 * the app is used in Portugal, and the date is only shown back.
 */
function parseWhen(text: string): number {
  const m = /(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(text);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : 0;
}

/**
 * The prices at the fuel station at `at`, or null when DGEG has none there
 * (outside Portugal, or no station within `SAME_STATION_M`).
 */
export async function fuelPricesAt(at: Coordinates): Promise<StationPrices | null> {
  if (!inPortugal(at)) {
    // Germany through Tankerkönig, only with the person's own key. Its list
    // carries no time per price: they are the current ones.
    if (inGermany(at)) {
      const found = await tankerkoenigPricesAt(at, SAME_STATION_M).catch(() => null);
      const german: StationPrices | null = found
        ? {
            source: 'tankerkoenig',
            name: found.name,
            brand: found.brand,
            prices: found.prices.map((p) => ({ ...p, unit: 'litro', updatedAt: Date.now() })),
          }
        : null;
      if (german) {
        return german;
      }
    }
    // France, Austria, Slovenia, Croatia: each State's open service.
    const found = await europePricesAt(at, SAME_STATION_M);
    return found
      ? {
          source: found.source,
          name: found.name,
          brand: found.brand,
          prices: found.prices.map((p) => ({
            ...p,
            unit: p.fuel === 'GNC' || p.fuel === 'GNL' ? 'kg' : 'litro',
          })),
        }
      : null;
  }
  const spots = await stationIndex();
  let best: StationSpot | null = null;
  let bestM = SAME_STATION_M;
  for (const spot of spots) {
    // A cheap box first: 3000 stations, one card.
    if (Math.abs(spot.lat - at.latitude) > 0.003 || Math.abs(spot.lon - at.longitude) > 0.004) {
      continue;
    }
    const m = distanceMeters(at, { latitude: spot.lat, longitude: spot.lon });
    if (m < bestM) {
      best = spot;
      bestM = m;
    }
  }
  if (!best) {
    return null;
  }
  const kept = pricesKept.get(best.id);
  if (kept && Date.now() - kept.at < PRICES_KEEP_MS) {
    return kept.data;
  }
  const detail = await dgegGet<DgegStationDetail>(`/GetDadosPosto?id=${best.id}`);
  const prices: FuelPrice[] = [];
  for (const fuel of detail.Combustiveis ?? []) {
    const parsed = parsePrice(fuel.Preco);
    if (parsed) {
      prices.push({ fuel: fuel.TipoCombustivel, ...parsed, updatedAt: parseWhen(fuel.DataAtualizacao) });
    }
  }
  const data: StationPrices = { source: 'dgeg', name: detail.Nome, brand: detail.Marca, prices };
  pricesKept.set(best.id, { at: Date.now(), data });
  return data;
}

/** A station with its price for one fuel (`stationsWithPrice`). */
export interface PricedStation {
  id: number;
  name: string;
  brand: string | null;
  coordinates: Coordinates;
  /** Euros per litre (or kg for gas). */
  price: number;
  updatedAt: number;
}

/** DGEG's ids for the fuels the car settings offer. */
export const DGEG_FUEL_IDS = { diesel: 2101, petrol95: 3201, petrol98: 3400, lpg: 1120 } as const;

const pricedKept = new Map<number, { at: number; data: Promise<PricedStation[]> }>();

/**
 * Every Portuguese station selling one fuel, with its price: one request
 * (~3000 rows, ~1.2 MB) for planning stops on a long drive, kept half an
 * hour in memory.
 */
export function stationsWithPrice(fuelId: number): Promise<PricedStation[]> {
  const kept = pricedKept.get(fuelId);
  if (kept && Date.now() - kept.at < PRICES_KEEP_MS) {
    return kept.data;
  }
  const data = dgegGet<DgegStationRow[]>(
    `/PesquisarPostos?idsTiposComb=${fuelId}&qtdPorPagina=100000&pagina=1`,
    60_000,
  ).then((rows) => {
    const out: PricedStation[] = [];
    for (const row of rows) {
      const parsed = parsePrice(row.Preco);
      if (!parsed || typeof row.Latitude !== 'number' || typeof row.Longitude !== 'number') {
        continue;
      }
      out.push({
        id: row.Id,
        name: row.Nome,
        brand: row.Marca,
        coordinates: { latitude: row.Latitude, longitude: row.Longitude },
        price: parsed.price,
        updatedAt: parseWhen(row.DataAtualizacao),
      });
    }
    return out;
  });
  data.catch(() => pricedKept.delete(fuelId));
  pricedKept.set(fuelId, { at: Date.now(), data });
  return data;
}

/**
 * Mainland Portugal's outline, roughly (a few km out at most), longitude and
 * latitude: the box above also takes in Badajoz, Cáceres and western Galicia,
 * where DGEG lists nothing — a route there must still ask OpenStreetMap.
 */
const MAINLAND: [number, number][] = [
  [-8.88, 41.87], [-8.66, 42.04], [-8.2, 42.16], [-7.4, 41.86], [-6.6, 41.98],
  [-6.18, 41.6], [-6.2, 41.5], [-6.9, 41.02], [-6.79, 40.6], [-6.8, 40.35],
  [-6.95, 40.05], [-7.0, 39.67], [-7.53, 39.66], [-7.0, 39.0], [-7.33, 38.43],
  [-6.95, 38.2], [-7.5, 37.55], [-7.43, 37.2], [-7.41, 37.1], [-8.0, 36.93],
  [-9.0, 36.9], [-9.6, 38.75], [-9.05, 41.9],
];

function insidePolygon(at: Coordinates, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > at.latitude !== yj > at.latitude && at.longitude < ((xj - xi) * (at.latitude - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/** Whether a point is inside the area DGEG covers: mainland Portugal, Madeira, the Azores. */
export function coveredByDgeg(at: Coordinates): boolean {
  if (!inPortugal(at)) {
    return false;
  }
  if (at.longitude < -15 || at.latitude < 34) {
    // The islands: nothing else in the box out there.
    return true;
  }
  return insidePolygon(at, MAINLAND);
}


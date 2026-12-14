import axios from 'axios';
import { gunzipSync, strFromU8 } from 'fflate';

import { ON_WEB, REQUEST_TIMEOUT_MS, UA_HEADERS } from './config';
import { timed } from './perfLog';
import type { CarFuel } from '../settings';
import type {
  EControlStation,
  FranceRecord,
  FranceRecords,
  GorivaPage,
  MzoeFile,
} from '../types/europeFuel';
import type { Coordinates } from '../types/geo';
import { distanceMeters } from '../utils/geometry';

/**
 * Fuel prices of France, Austria, Slovenia and Croatia, from each State's own
 * open service (author's request, December 2026). No key anywhere. Probed
 * first (`sondar: fuel_shapes`, `fuel_details`, `fuel_eu_check`):
 *
 * - **France**: data.economie.gouv.fr's instant feed (Licence Ouverte: name
 *   the source and the date of the prices, which the card shows). A search
 *   by distance for one station; the whole country for one fuel in one export
 *   for a long drive.
 * - **Austria**: E-Control's Spritpreisrechner, by point and fuel: the ten
 *   nearest stations, prices only on the cheapest few (that is the law's
 *   design), diesel and Super 95 only.
 * - **Slovenia**: goriva.si, by point and radius, 25 a page. It sends no CORS
 *   header, so not on the web version.
 * - **Croatia**: the ministry's whole-country file (mzoe-gor.hr, 330 KB
 *   gzipped, with no Content-Encoding: unpacked here), kept half an hour.
 *
 * Fuel names are given in the app's Portuguese words, as DGEG's are, and
 * `place.fuelName` puts them in English.
 */

export type EuropeSource = 'france' | 'austria' | 'slovenia' | 'croatia';

/** One fuel's price at a station. */
export interface EuropePrice {
  fuel: string;
  price: number;
  /** When the station reported it (ms); 0 when the service does not say. */
  updatedAt: number;
}

export interface EuropeStation {
  source: EuropeSource;
  id: string;
  name: string;
  brand: string | null;
  coordinates: Coordinates;
  prices: EuropePrice[];
}

/** A station selling the car's fuel, with its price, for planning stops. */
export interface EuropePriced {
  id: string;
  name: string;
  brand: string | null;
  coordinates: Coordinates;
  price: number;
}

type Box = { south: number; north: number; west: number; east: number };

/** Each country, roughly (Corsica in France's): a station outside is simply not found. */
const BOXES: Record<EuropeSource, Box> = {
  france: { south: 41.3, north: 51.2, west: -5.3, east: 9.7 },
  austria: { south: 46.3, north: 49.1, west: 9.5, east: 17.2 },
  slovenia: { south: 45.4, north: 46.9, west: 13.3, east: 16.65 },
  croatia: { south: 42.3, north: 46.6, west: 13.4, east: 19.5 },
};

const inBox = (at: Coordinates, box: Box) =>
  at.latitude >= box.south && at.latitude <= box.north && at.longitude >= box.west && at.longitude <= box.east;

/** The sources whose country may hold this point (none of Slovenia's on the web). */
export function europeSourcesAt(at: Coordinates): EuropeSource[] {
  return (Object.keys(BOXES) as EuropeSource[]).filter(
    (s) => inBox(at, BOXES[s]) && !(s === 'slovenia' && ON_WEB),
  );
}

/** Answers kept half an hour, as DGEG's: prices move a few times a day. */
const KEEP_MS = 30 * 60 * 1000;
const kept = new Map<string, { at: number; data: Promise<unknown> }>();

function keptGet<T>(id: string, ask: () => Promise<T>): Promise<T> {
  const hit = kept.get(id);
  if (hit && Date.now() - hit.at < KEEP_MS) {
    return hit.data as Promise<T>;
  }
  const data = ask();
  kept.set(id, { at: Date.now(), data });
  data.catch(() => kept.delete(id));
  return data;
}

async function getJson<T>(url: string, timeout = REQUEST_TIMEOUT_MS): Promise<T> {
  const answer = await axios.get<T>(url, { headers: UA_HEADERS, timeout });
  return answer.data;
}

// ---------------------------------------------------------------- France

const FRANCE_URL =
  'https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-des-carburants-en-france-flux-instantane-v2';

/** The feed's fuels, in the order the card lists them. */
const FRANCE_FUELS: { field: 'gazole' | 'sp95' | 'e10' | 'sp98' | 'gplc' | 'e85'; name: string }[] = [
  { field: 'gazole', name: 'Gasóleo simples' },
  { field: 'sp95', name: 'Gasolina simples 95' },
  { field: 'e10', name: 'Gasolina 95 E10' },
  { field: 'sp98', name: 'Gasolina 98' },
  { field: 'gplc', name: 'GPL Auto' },
  { field: 'e85', name: 'Etanol E85' },
];

/** "2026-12-01T19:31:44+00:00" */
const whenOf = (text: string | null | undefined) => {
  const ms = text ? Date.parse(text) : NaN;
  return Number.isFinite(ms) ? ms : 0;
};

const point = (at: Coordinates) => `geom'POINT(${at.longitude.toFixed(5)} ${at.latitude.toFixed(5)})'`;

function franceStation(rec: FranceRecord): EuropeStation | null {
  if (!rec.geom) {
    return null;
  }
  const prices: EuropePrice[] = [];
  for (const f of FRANCE_FUELS) {
    const price = rec[`${f.field}_prix`];
    if (typeof price === 'number' && price > 0) {
      prices.push({ fuel: f.name, price, updatedAt: whenOf(rec[`${f.field}_maj`]) });
    }
  }
  return {
    source: 'france',
    id: `fr:${rec.id}`,
    // The feed names no station, only its address.
    name: [rec.adresse, rec.ville].filter(Boolean).join(', '),
    brand: null,
    coordinates: { latitude: rec.geom.lat, longitude: rec.geom.lon },
    prices,
  };
}

async function franceNear(at: Coordinates, withinM: number): Promise<EuropeStation[]> {
  const where = `within_distance(geom, ${point(at)}, ${Math.round(withinM)}m)`;
  const url = `${FRANCE_URL}/records?limit=20&where=${encodeURIComponent(where)}`;
  const answer = await getJson<FranceRecords>(url);
  return answer.results.map(franceStation).filter((s): s is EuropeStation => s !== null);
}

/** The car's fuel in the feed: 95 is SP95 or, where only that is sold, E10. */
const FRANCE_FIELD: Partial<Record<CarFuel, ('gazole' | 'sp95' | 'e10' | 'sp98' | 'gplc')[]>> = {
  diesel: ['gazole'],
  petrol95: ['sp95', 'e10'],
  petrol98: ['sp98'],
  lpg: ['gplc'],
};

/** Every French station selling one fuel: one export (~10,000 rows at most). */
function franceAll(fuel: CarFuel): Promise<EuropePriced[]> {
  const fields = FRANCE_FIELD[fuel];
  if (!fields) {
    return Promise.resolve([]);
  }
  return keptGet(`fr-all:${fuel}`, async () => {
    const select = ['id', 'geom', 'adresse', 'ville', ...fields.map((f) => `${f}_prix`)].join(',');
    const where = fields.map((f) => `${f}_prix is not null`).join(' or ');
    const url = `${FRANCE_URL}/exports/json?select=${encodeURIComponent(select)}&where=${encodeURIComponent(where)}`;
    const rows = await getJson<FranceRecord[]>(url, 90_000);
    return timed('fuel: France export', () => {
      const out: EuropePriced[] = [];
      for (const rec of rows) {
        if (!rec.geom) {
          continue;
        }
        const prices = fields
          .map((f) => rec[`${f}_prix`])
          .filter((p): p is number => typeof p === 'number' && p > 0);
        if (prices.length === 0) {
          continue;
        }
        out.push({
          id: `fr:${rec.id}`,
          name: [rec.adresse, rec.ville].filter(Boolean).join(', '),
          brand: null,
          coordinates: { latitude: rec.geom.lat, longitude: rec.geom.lon },
          price: Math.min(...prices),
        });
      }
      return out;
    });
  });
}

// ---------------------------------------------------------------- Austria

const ECONTROL_URL = 'https://api.e-control.at/sprit/1.0/search/gas-stations/by-address';

function econtrolNear(at: Coordinates, type: 'DIE' | 'SUP'): Promise<EControlStation[]> {
  const url =
    `${ECONTROL_URL}?latitude=${at.latitude.toFixed(5)}&longitude=${at.longitude.toFixed(5)}` +
    `&fuelType=${type}&includeClosed=true`;
  return keptGet(`at:${type}:${at.latitude.toFixed(3)},${at.longitude.toFixed(3)}`, () =>
    getJson<EControlStation[]>(url),
  );
}

const ECONTROL_NAMES = { DIE: 'Gasóleo simples', SUP: 'Gasolina simples 95' } as const;

// ---------------------------------------------------------------- Slovenia

const GORIVA_URL = 'https://goriva.si/api/v1/search/';
/** How many pages of 25 a search reads at most. */
const GORIVA_PAGES = 4;

const GORIVA_NAMES: [string, string][] = [
  ['dizel', 'Gasóleo simples'],
  ['dizel-premium', 'Gasóleo especial'],
  ['95', 'Gasolina simples 95'],
  ['98', 'Gasolina 98'],
  ['100', 'Gasolina 100'],
  ['avtoplin-lpg', 'GPL Auto'],
  ['hvo', 'Gasóleo HVO'],
  ['cng', 'GNC'],
  ['lng', 'GNL'],
];

function gorivaNear(at: Coordinates, radiusM: number) {
  return keptGet(`si:${at.latitude.toFixed(3)},${at.longitude.toFixed(3)},${radiusM}`, async () => {
    const out: GorivaPage['results'] = [];
    let url: string | null =
      `${GORIVA_URL}?position=${at.latitude.toFixed(5)},${at.longitude.toFixed(5)}&radius=${Math.round(radiusM)}&franchise=&name=`;
    for (let page = 0; url && page < GORIVA_PAGES; page++) {
      const answer: GorivaPage = await getJson<GorivaPage>(url);
      out.push(...answer.results);
      // Only their own next page, never an address handed over to elsewhere.
      url = answer.next && answer.next.startsWith(GORIVA_URL) ? answer.next : null;
    }
    return out;
  });
}

const GORIVA_KEY: Partial<Record<CarFuel, string>> = {
  diesel: 'dizel',
  petrol95: '95',
  petrol98: '98',
  lpg: 'avtoplin-lpg',
};

// ---------------------------------------------------------------- Croatia

const MZOE_URL = 'https://mzoe-gor.hr/data.gz';

/** The ministry's fuel kinds (`vrsta_goriva`) the app names. */
const MZOE_KINDS: Record<number, string> = {
  7: 'Gasóleo simples',
  8: 'Gasóleo simples',
  1: 'Gasolina simples 95',
  2: 'Gasolina simples 95',
  5: 'Gasolina 100',
  6: 'Gasolina 100',
  9: 'GPL Auto',
  26: 'GNC',
};

/** A car wanting 98 takes 100: Croatia sells no 98. */
const MZOE_FUEL: Partial<Record<CarFuel, string>> = {
  diesel: 'Gasóleo simples',
  petrol95: 'Gasolina simples 95',
  petrol98: 'Gasolina 100',
  lpg: 'GPL Auto',
};

function croatiaAll(): Promise<EuropeStation[]> {
  return keptGet('hr', async () => {
    const answer = await axios.get<ArrayBuffer>(MZOE_URL, {
      headers: UA_HEADERS,
      timeout: 60_000,
      responseType: 'arraybuffer',
    });
    return timed('fuel: Croatia file', () => {
      const bytes = new Uint8Array(answer.data);
      // A gzip file sent as it is; should it ever come unpacked, read it as it comes.
      const text = strFromU8(bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes);
      const file = JSON.parse(text) as MzoeFile;
      const kindOf = new Map(file.gorivos.map((g) => [g.id, g.vrsta_goriva_id ?? -1]));
      const brandOf = new Map(file.obvezniks.map((o) => [o.id, o.naziv]));
      const out: EuropeStation[] = [];
      for (const p of file.postajas) {
        const latitude = Number(p.long);
        const longitude = Number(p.lat);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
          continue;
        }
        // A brand sells several of one kind (premium 95 beside plain): the cheapest is the kind's price.
        const best = new Map<string, number>();
        for (const c of p.cjenici) {
          const name = MZOE_KINDS[kindOf.get(c.gorivo_id) ?? -1];
          if (name && c.cijena > 0 && c.cijena < (best.get(name) ?? Infinity)) {
            best.set(name, c.cijena);
          }
        }
        const brand = brandOf.get(p.obveznik_id);
        out.push({
          source: 'croatia',
          id: `hr:${p.id}`,
          name: p.naziv,
          brand: brand && brand !== '-' ? brand : null,
          coordinates: { latitude, longitude },
          prices: [...best].map(([fuel, price]) => ({ fuel, price, updatedAt: 0 })),
        });
      }
      return out;
    });
  });
}

// ---------------------------------------------------------------- Both uses

function nearest(stations: EuropeStation[], at: Coordinates, withinM: number): EuropeStation | null {
  let best: EuropeStation | null = null;
  let bestM = withinM;
  for (const s of stations) {
    if (s.prices.length === 0) {
      continue;
    }
    const m = distanceMeters(at, s.coordinates);
    if (m < bestM) {
      best = s;
      bestM = m;
    }
  }
  return best;
}

async function stationAt(source: EuropeSource, at: Coordinates, sameM: number): Promise<EuropeStation | null> {
  switch (source) {
    case 'france':
      return nearest(await franceNear(at, sameM), at, sameM);
    case 'austria': {
      // Each fuel is its own search; a station without a price in both is not the cheapest around.
      const [die, sup] = await Promise.all([
        econtrolNear(at, 'DIE').catch(() => [] as EControlStation[]),
        econtrolNear(at, 'SUP').catch(() => [] as EControlStation[]),
      ]);
      const byId = new Map<number, EuropeStation>();
      for (const s of [...die, ...sup]) {
        const station = byId.get(s.id) ?? {
          source: 'austria' as const,
          id: `at:${s.id}`,
          name: s.name,
          brand: null,
          coordinates: { latitude: s.location.latitude, longitude: s.location.longitude },
          prices: [],
        };
        for (const p of s.prices) {
          const fuel = p.fuelType === 'GAS' ? null : ECONTROL_NAMES[p.fuelType];
          if (fuel && p.amount > 0 && !station.prices.some((q) => q.fuel === fuel)) {
            station.prices.push({ fuel, price: p.amount, updatedAt: 0 });
          }
        }
        byId.set(s.id, station);
      }
      return nearest([...byId.values()], at, sameM);
    }
    case 'slovenia': {
      const found = await gorivaNear(at, Math.max(300, sameM * 2));
      return nearest(
        found.map((s) => ({
          source: 'slovenia' as const,
          id: `si:${s.pk}`,
          name: s.name,
          brand: null,
          coordinates: { latitude: s.lat, longitude: s.lng },
          prices: GORIVA_NAMES.flatMap(([key, fuel]) => {
            const price = s.prices[key];
            return typeof price === 'number' && price > 0 ? [{ fuel, price, updatedAt: 0 }] : [];
          }),
        })),
        at,
        sameM,
      );
    }
    case 'croatia':
      return nearest(await croatiaAll(), at, sameM);
  }
}

/**
 * The prices at the fuel station at `at` from whichever of the four services
 * covers it, or null (outside them, no station within `sameM`, or a station
 * whose prices the service does not show).
 */
export async function europePricesAt(at: Coordinates, sameM: number): Promise<EuropeStation | null> {
  for (const source of europeSourcesAt(at)) {
    try {
      const found = await stationAt(source, at, sameM);
      if (found) {
        return found;
      }
    } catch {
      // That service not answering: the next one whose box holds the point.
    }
  }
  return null;
}

/**
 * Stations with their price for the car's fuel along a drive. `pointsEvery`
 * gives the route thinned to a point every so many metres; each service is
 * asked only for its own country's points.
 */
export async function europeAlong(
  pointsEvery: (stepM: number) => Coordinates[],
  fuel: CarFuel,
): Promise<EuropePriced[]> {
  const out = new Map<string, EuropePriced>();
  const add = (s: EuropePriced) => {
    if (!out.has(s.id)) {
      out.set(s.id, s);
    }
  };
  const sample = pointsEvery(10_000);
  const crosses = (source: EuropeSource) => sample.some((p) => europeSourcesAt(p).includes(source));

  if (crosses('france')) {
    try {
      (await franceAll(fuel)).forEach(add);
    } catch {
      // France not answering: OpenStreetMap's stations, without prices.
    }
  }
  if (crosses('croatia') && MZOE_FUEL[fuel]) {
    try {
      for (const s of await croatiaAll()) {
        const p = s.prices.find((q) => q.fuel === MZOE_FUEL[fuel]);
        if (p) {
          add({ id: s.id, name: s.name, brand: s.brand, coordinates: s.coordinates, price: p.price });
        }
      }
    } catch {
      // As above.
    }
  }
  const atType = fuel === 'diesel' ? 'DIE' : fuel === 'petrol95' ? 'SUP' : null;
  if (crosses('austria') && atType) {
    // Ten stations a search, so a point every 15 km.
    const points = pointsEvery(15_000).filter((p) => inBox(p, BOXES.austria)).slice(0, 60);
    for (const p of points) {
      try {
        for (const s of await econtrolNear(p, atType)) {
          const price = s.prices.find((q) => q.fuelType === atType)?.amount;
          if (price && price > 0) {
            add({
              id: `at:${s.id}`,
              name: s.name,
              brand: null,
              coordinates: { latitude: s.location.latitude, longitude: s.location.longitude },
              price,
            });
          }
        }
      } catch {
        // One point failing leaves the others.
      }
    }
  }
  const siKey = GORIVA_KEY[fuel];
  if (crosses('slovenia') && siKey && !ON_WEB) {
    const points = pointsEvery(20_000).filter((p) => inBox(p, BOXES.slovenia)).slice(0, 20);
    for (const p of points) {
      try {
        for (const s of await gorivaNear(p, 12_000)) {
          const price = s.prices[siKey];
          if (typeof price === 'number' && price > 0) {
            add({
              id: `si:${s.pk}`,
              name: s.name,
              brand: null,
              coordinates: { latitude: s.lat, longitude: s.lng },
              price,
            });
          }
        }
      } catch {
        // As above.
      }
    }
  }
  return [...out.values()];
}

import { t } from '../i18n';
import { askOverpass, displayName, overpassSchedule } from './overpass';
import { DGEG_FUEL_IDS, coveredByDgeg, stationsWithPrice } from './fuelPrices';
import { chargersAlong } from './openChargeMap';
import { europeAlong } from './europeFuel';
import { inGermany, tankerkoenigAlong } from './tankerkoenig';
import type { CarFuel } from '../settings';
import type { Coordinates, Place, Route } from '../types/geo';
import type { OverpassElement } from '../types/overpass';
import { alongLine, distanceMeters } from '../utils/geometry';

/**
 * Stops for fuel or charging on a drive longer than the car goes (author's
 * request, December 2026): the car's fuel and range are in Settings, how full
 * it is now in the route panel. Stations come from DGEG in Portugal (with each
 * one's price for the car's fuel) and from OpenStreetMap elsewhere and for
 * charging (no prices: none are open — see CLAUDE.md). The stops become the
 * route's waypoints, so the drive is asked again through them.
 */

/** How the stop is picked among those in reach. */
export type RefuelPreference = 'cheapest' | 'onTheWay';

export interface RefuelPlan {
  /** In the order they come along the route. */
  stops: Place[];
  /** No station in reach somewhere along the way: the plan stops short. */
  short: boolean;
}

interface Candidate {
  place: Place;
  /** Metres along the route. */
  along: number;
  /** Euros per unit, when known (DGEG). */
  price?: number;
  /** Highest charging power, kW, when OSM says. */
  powerKw?: number;
}

/** How far off the route a station may be. */
const MAX_DETOUR_M = 1500;
/** Not planned below this much left: a fifth of the range in reserve. */
const RESERVE = 0.2;
/** A stop is not picked before half the reach is used (no needless early stops). */
const EARLIEST = 0.5;
/** An electric car is charged to 80 %, as fast chargers slow down past it. */
const ELECTRIC_REFILL = 0.8;
/** The route thinned to a point every this many metres for the Overpass corridor. */
const CORRIDOR_STEP_M = 2000;

/**
 * A point at least every `stepM` metres: long straight segments (motorways
 * in OSRM's geometry) get points put in between, so nothing along them is
 * farther than half a step from a point.
 */
function thinned(line: Coordinates[], stepM: number): Coordinates[] {
  const out = [line[0]];
  let since = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const seg = distanceMeters(a, b);
    const pieces = Math.floor(seg / stepM);
    for (let k = 1; k <= pieces; k++) {
      const f = (k * stepM) / seg;
      out.push({
        latitude: a.latitude + (b.latitude - a.latitude) * f,
        longitude: a.longitude + (b.longitude - a.longitude) * f,
      });
    }
    since = pieces > 0 ? seg - pieces * stepM : since + seg;
    if (since >= stepM) {
      out.push(b);
      since = 0;
    }
  }
  if (out[out.length - 1] !== line[line.length - 1]) {
    out.push(line[line.length - 1]);
  }
  return out;
}

/** No charger gives more than this: a bigger number is a tagging slip. */
const MAX_CHARGER_KW = 400;

/** "150 kW" / "22" / "50 kW;11 kW" / "22,5 kW" → the highest number of kW. */
function powerOf(tags: Record<string, string>): number | undefined {
  let best = 0;
  for (const [key, value] of Object.entries(tags)) {
    if (!/^(socket:[^:]+:output|charging_station:output)$/.test(key)) {
      continue;
    }
    for (const raw of value.split(';')) {
      const part = raw.trim().replace(/(\d),(\d)/, '$1.$2');
      const n = parseFloat(part);
      if (!Number.isFinite(n) || n <= 0) {
        continue;
      }
      // Units as written; a bare number is kW, unless it is clearly watts.
      const kw = /mw/i.test(part) ? n * 1000 : /kw/i.test(part) ? n : /w/i.test(part) || n >= 1000 ? n / 1000 : n;
      if (kw <= MAX_CHARGER_KW) {
        best = Math.max(best, kw);
      }
    }
  }
  return best > 0 ? best : undefined;
}

/** Each box covers this much of the route (plus the detour around it). */
const BOX_STEP_M = 40_000;

/**
 * Fuel or charging stations along the route, from OpenStreetMap: a box per
 * ~40 km of route, all in one query. An `around` over the whole polyline took
 * Overpass 100 s and failed on Lisbon to Faro (`sondar: refuel`, December
 * 2026); boxes are an index lookup. The exact distance is checked after.
 */
async function osmStations(line: Coordinates[], electric: boolean): Promise<OverpassElement[]> {
  const pad = MAX_DETOUR_M / 111_000;
  const boxes: string[] = [];
  let box: { s: number; w: number; n: number; e: number } | null = null;
  let covered = 0;
  const flush = () => {
    if (box) {
      const padLon = pad / Math.cos(((box.s + box.n) / 2) * (Math.PI / 180));
      boxes.push(
        `${(box.s - pad).toFixed(4)},${(box.w - padLon).toFixed(4)},${(box.n + pad).toFixed(4)},${(box.e + padLon).toFixed(4)}`,
      );
    }
    box = null;
    covered = 0;
  };
  for (let i = 0; i < line.length; i++) {
    const p = line[i];
    if (i > 0) {
      covered += distanceMeters(line[i - 1], p);
    }
    box = box
      ? {
          s: Math.min(box.s, p.latitude),
          w: Math.min(box.w, p.longitude),
          n: Math.max(box.n, p.latitude),
          e: Math.max(box.e, p.longitude),
        }
      : { s: p.latitude, w: p.longitude, n: p.latitude, e: p.longitude };
    if (covered >= BOX_STEP_M) {
      flush();
      // The next box starts where this one ended, so none is left uncovered.
      box = { s: p.latitude, w: p.longitude, n: p.latitude, e: p.longitude };
    }
  }
  flush();
  const what = electric ? 'amenity=charging_station' : 'amenity=fuel';
  const query =
    `[out:json][timeout:60];\n(` +
    boxes.map((b) => `nwr[${what}](${b});`).join('') +
    `);\nout center tags;`;
  const data = await overpassSchedule(() => askOverpass(query, 70_000));
  return data.elements;
}

/** A stable number from Tankerkönig's text ids, for a place id. */
function hashId(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) {
    h = (h * 31 + text.charCodeAt(i)) >>> 0;
  }
  return h;
}

/** A cheap test before the exact projection: near some thinned point. */
function nearCorridor(thin: Coordinates[], at: Coordinates): boolean {
  const reach = CORRIDOR_STEP_M / 2 + MAX_DETOUR_M;
  return thin.some((p) => distanceMeters(p, at) <= reach);
}

/**
 * The stops a drive needs, or none when the car makes it as it is.
 * `level` is how full it is now (0–1).
 */
export async function planRefuelStops(
  route: Route,
  fuel: Exclude<CarFuel, 'none'>,
  rangeKm: number,
  level: number,
  preference: RefuelPreference,
): Promise<RefuelPlan> {
  const line = route.coordinates;
  const total = route.distanceMeters;
  const range = rangeKm * 1000;
  const usable = (fraction: number) => Math.max(0, fraction - RESERVE) * range;
  if (line.length < 2 || usable(level) >= total) {
    return { stops: [], short: false };
  }
  const electric = fuel === 'electric';
  const thin = thinned(line, CORRIDOR_STEP_M);
  const candidates: Candidate[] = [];

  // Portugal's stations with their price for this fuel (DGEG).
  if (!electric && line.some(coveredByDgeg)) {
    try {
      const priced = await stationsWithPrice(DGEG_FUEL_IDS[fuel]);
      for (const s of priced) {
        if (!nearCorridor(thin, s.coordinates)) {
          continue;
        }
        const on = alongLine(line, s.coordinates);
        if (!on || on.meters > MAX_DETOUR_M) {
          continue;
        }
        candidates.push({
          along: on.along,
          price: s.price,
          place: {
            id: -(2_000_000_000 + s.id),
            name: s.name,
            address: s.brand ?? '',
            coordinates: s.coordinates,
            kindKey: 'amenity',
            kindValue: 'fuel',
          },
        });
      }
    } catch {
      // DGEG not answering: OpenStreetMap's stations below, without prices.
    }
  }
  // Germany's stations with their price (Tankerkönig, with the person's key;
  // it lists diesel, E5 and E10 — no 98 or LPG).
  const tkFuel = fuel === 'diesel' ? 'diesel' : fuel === 'petrol95' ? 'e5' : null;
  if (!electric && tkFuel && line.some(inGermany)) {
    // One search of 25 km around a point every ~40 km of the German part.
    const points = thinned(line, BOX_STEP_M).filter(inGermany).slice(0, 30);
    for (const s of await tankerkoenigAlong(points, tkFuel)) {
      if (!nearCorridor(thin, s.coordinates)) {
        continue;
      }
      const on = alongLine(line, s.coordinates);
      if (!on || on.meters > MAX_DETOUR_M) {
        continue;
      }
      candidates.push({
        along: on.along,
        price: s.price,
        place: {
          id: -(3_000_000_000 + (hashId(s.id) % 1_000_000_000)),
          name: s.name,
          address: s.brand ?? '',
          coordinates: s.coordinates,
          kindKey: 'amenity',
          kindValue: 'fuel',
        },
      });
    }
  }
  // France, Austria, Slovenia and Croatia, each from its State's open service
  // (`europeFuel.ts`); every one of them asked only for its own country's part.
  if (!electric) {
    for (const s of await europeAlong((stepM) => thinned(line, stepM), fuel)) {
      if (!nearCorridor(thin, s.coordinates)) {
        continue;
      }
      const on = alongLine(line, s.coordinates);
      if (!on || on.meters > MAX_DETOUR_M) {
        continue;
      }
      candidates.push({
        along: on.along,
        price: s.price,
        place: {
          id: -(5_000_000_000 + (hashId(s.id) % 1_000_000_000)),
          name: s.name,
          address: s.brand ?? '',
          coordinates: s.coordinates,
          kindKey: 'amenity',
          kindValue: 'fuel',
        },
      });
    }
  }
  // Chargers from Open Charge Map when the person gave a key: power for every
  // charger, which OpenStreetMap often lacks.
  let fromOcm = false;
  if (electric) {
    try {
      const chargers = await chargersAlong(thin, MAX_DETOUR_M / 1000);
      if (chargers) {
        for (const c of chargers) {
          if (c.operational === false) {
            continue;
          }
          const on = alongLine(line, c.coordinates);
          if (!on || on.meters > MAX_DETOUR_M) {
            continue;
          }
          candidates.push({
            along: on.along,
            powerKw: c.powerKw ?? undefined,
            place: {
              id: -(4_000_000_000 + (c.id % 1_000_000_000)),
              name: c.name || c.operator || '',
              address: c.operator && c.operator !== c.name ? c.operator : '',
              coordinates: c.coordinates,
              kindKey: 'amenity',
              kindValue: 'charging_station',
            },
          });
          // Only a useful answer replaces OpenStreetMap: where Open Charge Map
          // has nothing along the way, OSM's chargers are still asked.
          fromOcm = true;
        }
      }
    } catch {
      // Open Charge Map refused: OpenStreetMap's chargers below.
      fromOcm = false;
    }
  }
  // Charging everywhere (without Open Charge Map), and fuel where DGEG does
  // not reach (or did not answer).
  if ((electric && !fromOcm) || (!electric && (candidates.length === 0 || !line.every(coveredByDgeg)))) {
    try {
      for (const e of await osmStations(line, electric)) {
        const lat = e.lat ?? e.center?.lat;
        const lon = e.lon ?? e.center?.lon;
        if (lat == null || lon == null) {
          continue;
        }
        const at = { latitude: lat, longitude: lon };
        // A priced station already there is the same one. France's feed names
        // no station (only its address, kept as the name): OSM's name goes in.
        const same = candidates.find((c) => distanceMeters(c.place.coordinates, at) < 150);
        if (same) {
          const name = displayName(e.tags ?? {});
          if (name && !same.place.address) {
            same.place = { ...same.place, name, address: e.tags?.brand && e.tags.brand !== name ? e.tags.brand : same.place.name };
          }
          continue;
        }
        const on = alongLine(line, at);
        if (!on || on.meters > MAX_DETOUR_M) {
          continue;
        }
        const tags = e.tags ?? {};
        candidates.push({
          along: on.along,
          powerKw: electric ? powerOf(tags) : undefined,
          place: {
            id: -(1_000_000_000 + (e.id % 1_000_000_000)),
            name: displayName(tags) ?? '',
            address: tags.brand && displayName(tags) !== tags.brand ? tags.brand : tags.operator ?? '',
            coordinates: at,
            kindKey: 'amenity',
            kindValue: electric ? 'charging_station' : 'fuel',
          },
        });
      }
    } catch {
      // Overpass refused: plan with what there is.
    }
  }
  candidates.sort((a, b) => a.along - b.along);

  // Greedy along the route: each stop in the window from half the reach to
  // the reserve, the cheapest (or most powerful charger) there, or the last
  // one in the window "on the way".
  const stops: Place[] = [];
  let at = 0;
  let reach = usable(level);
  const refill = electric ? usable(ELECTRIC_REFILL) : usable(1);
  while (at + reach < total) {
    const from = at + reach * EARLIEST;
    const to = at + reach;
    let window = candidates.filter((c) => c.along > at + 1000 && c.along >= from && c.along <= to);
    if (window.length === 0) {
      // Nothing in the comfortable window: any station before running dry.
      window = candidates.filter((c) => c.along > at + 1000 && c.along <= to);
    }
    if (window.length === 0) {
      return { stops, short: true };
    }
    // A stop that barely moves on (the stations ran out, at a border, say) is
    // no plan: say the way is short of stations instead of stopping again and
    // again at the last one.
    if (stops.length > 0 && window[window.length - 1].along - at < Math.min(20_000, reach / 4)) {
      return { stops, short: true };
    }
    let pick: Candidate;
    if (preference === 'cheapest' && !electric && window.some((c) => c.price != null)) {
      pick = window
        .filter((c) => c.price != null)
        .reduce((a, b) => ((b.price as number) < (a.price as number) ? b : a));
    } else if (preference === 'cheapest' && electric && window.some((c) => c.powerKw != null)) {
      // No open charging prices: the most powerful charger is the quickest stop.
      pick = window
        .filter((c) => c.powerKw != null)
        .reduce((a, b) => ((b.powerKw as number) > (a.powerKw as number) ? b : a));
    } else {
      pick = window[window.length - 1];
    }
    stops.push({
      ...pick.place,
      refuelStop: true,
      // What the route panel's stop list shows under the name.
      details: undefined,
      category:
        pick.price != null
          ? t().place.fuelPrice(pick.price, 'litro')
          : pick.powerKw
            ? `${Math.round(pick.powerKw)} kW`
            : undefined,
    });
    at = pick.along;
    reach = refill;
    if (stops.length > 20) {
      break;
    }
  }
  return { stops, short: false };
}

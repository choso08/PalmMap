import axios from 'axios';
import { t } from '../i18n';

import {
  ALTERNATIVES_MAX_KM,
  OSRM_ENDPOINTS,
  OSRM_MIN_INTERVAL_MS,
  OSRM_PROFILE_PATH,
  REQUEST_TIMEOUT_MS,
  ROUTE_MAX_KM,
  USER_AGENT, UA_HEADERS,
} from './config';
import { createRateLimiter } from './rateLimit';
import type { Coordinates, Route, RouteStep } from '../types/geo';
import type { OsrmRouteResponse, OsrmStep } from '../types/osrm';
import { distanceMeters } from '../utils/geometry';
import { describeManeuver, maneuverIcon } from '../utils/maneuvers';
import { type BikeType, valhallaBikeDuration, valhallaBikeRoutes, valhallaHeights } from './valhalla';
import { type ElevationProfile, summariseHeights } from '../utils/elevation';

const client = axios.create({
  timeout: REQUEST_TIMEOUT_MS,
  headers: { ...UA_HEADERS },
});

/**
 * FOSSGIS's terms of use ask for at most one request per second. Without this,
 * choosing the destination and immediately switching travel mode sent two
 * requests almost at once.
 */
const schedule = createRateLimiter(OSRM_MIN_INTERVAL_MS);

/** Error with a readable message, so the screen can show something useful. */
export class RouteError extends Error {}

/** The straight-line length through every point, in km. */
function straightKm(points: Coordinates[]): number {
  let meters = 0;
  for (let i = 1; i < points.length; i++) {
    meters += distanceMeters(points[i - 1], points[i]);
  }
  return meters / 1000;
}

/** Refuses, before asking anything, a route too long for the mode — see `ROUTE_MAX_KM`. */
function checkDistance(points: Coordinates[], profile: 'driving' | 'walking' | 'cycling'): number {
  const km = straightKm(points);
  if (km > ROUTE_MAX_KM[profile]) {
    throw new RouteError(t().errors.tooFar[profile]);
  }
  return km;
}

/**
 * Whether a manoeuvre deserves to be said out loud.
 *
 * Everything that requires no decision is left out:
 *
 * - `continue` — the same road carries on, even if it bends. It is why the
 *   voice was heard at every curve of a motorway.
 * - `new name` — the road changes name and one carries straight on anyway.
 * - `depart` — one is already setting off; saying so adds nothing.
 * - `notification` — OSRM uses this for notices, not manoeuvres.
 */
function worthAnnouncing(step: OsrmStep): boolean {
  const { type } = step.maneuver;
  return type !== 'continue' && type !== 'new name' && type !== 'depart' && type !== 'notification';
}

/** Turns an OSRM manoeuvre into an instruction ready to show. */
function toRouteStep(step: OsrmStep): RouteStep {
  const [longitude, latitude] = step.maneuver.location;

  return {
    instruction: describeManeuver(step.maneuver, step.name),
    icon: maneuverIcon(step.maneuver.type, step.maneuver.modifier),
    streetName: step.name || undefined,
    distanceMeters: step.distance,
    location: { latitude, longitude },
    announce: worthAnnouncing(step),
    // Confirmed against the real server: the A2 exit to Lisbon comes with four
    // lanes, the two on the right valid.
    lanes: step.intersections?.[0]?.lanes?.map((lane) => {
      const indications = Array.isArray(lane.indications) ? lane.indications : [];
      // A lane painted "straight;right" shows the arrow the route uses.
      const modifier = step.maneuver.modifier;
      const shown =
        lane.valid && modifier && indications.includes(modifier)
          ? modifier
          : (indications[0] ?? 'straight');
      return { indications, valid: Boolean(lane.valid), shown };
    }),
  };
}

/** Durations already asked for, by mode and end points: the chips ask often. */
const durationCache = new Map<string, { distanceMeters: number; durationSeconds: number }>();

/**
 * Only how long a route takes, for the time on each travel-mode chip.
 *
 * The lightest request OSRM has: no geometry, no steps, no alternatives. It
 * goes through the same queue as the full route (one request a second, the
 * servers' rule), and each answer is kept for the session — tapping between
 * modes or reopening the same destination asks for nothing again.
 */
export async function getDuration(
  from: Coordinates,
  via: Coordinates[],
  to: Coordinates,
  profile: 'driving' | 'walking' | 'cycling',
  isWanted?: () => boolean,
  bike: BikeType = 'normal',
): Promise<{ distanceMeters: number; durationSeconds: number }> {
  const points = [from, ...via, to];
  checkDistance(points, profile);
  const path = points.map((p) => `${p.longitude.toFixed(5)},${p.latitude.toFixed(5)}`).join(';');
  const key = `${profile}${profile === 'cycling' ? `:${bike}` : ''}|${path}`;
  const cached = durationCache.get(key);
  if (cached) {
    return cached;
  }
  if (profile === 'cycling') {
    try {
      const result = await valhallaBikeDuration(points, bike, schedule, isWanted);
      durationCache.set(key, result);
      return result;
    } catch {
      // Falls back to OSRM's bicycle server below.
    }
  }
  let response;
  try {
    response = await schedule(
      () =>
        client.get<OsrmRouteResponse>(
          `${OSRM_ENDPOINTS[profile]}/route/v1/${OSRM_PROFILE_PATH[profile]}/${path}`,
          { params: { overview: 'false', steps: 'false' }, validateStatus: (s) => s < 500 },
        ),
      isWanted,
    );
  } catch (error) {
    throw error instanceof Error ? error : new RouteError(t().errors.routeFailed);
  }
  const route = response.data.routes?.[0];
  if (response.data.code !== 'Ok' || !route) {
    throw new RouteError(response.data.message ?? t().errors.noRoute);
  }
  const result = { distanceMeters: route.distance, durationSeconds: route.duration };
  durationCache.set(key, result);
  return result;
}

/**
 * Calculates the route, with stops along the way and alternative routes.
 *
 * Each travel mode has its own server — see `OSRM_ENDPOINTS`. That is what
 * makes a walking route ignore one-way streets and count the time at a
 * person's pace, instead of returning the car route under another name.
 *
 * They are community servers and may be down — whoever calls this should handle
 * the error and show a decent message.
 *
 * Always returns at least one route. When there is more than one, the first is
 * the one OSRM considers best — but the choice belongs to the driver.
 *
 * **Alternatives and stops do not go together.** OSRM can only look for
 * alternative routes between two points; with stops in between it answers that
 * it is not implemented. So alternatives are only requested when there are no
 * stops.
 */
export async function getRoutes(
  from: Coordinates,
  via: Coordinates[],
  to: Coordinates,
  profile: 'driving' | 'walking' | 'cycling' = 'driving',
  avoidTolls = false,
  bike: BikeType = 'normal',
): Promise<Route[]> {
  // OSRM expects the coordinates in this order: longitude,latitude.
  const points = [from, ...via, to];
  const km = checkDistance(points, profile);

  // Bicycles go to Valhalla first, which knows the type of bike (road, normal,
  // mountain). Any failure there and OSRM's bicycle server answers instead:
  // one kind of bike is better than no route.
  if (profile === 'cycling') {
    try {
      return await valhallaBikeRoutes(points, bike, schedule);
    } catch {
      // Carry on with OSRM.
    }
  }
  const path = points.map((p) => `${p.longitude},${p.latitude}`).join(';');

  // `steps=true` is what brings the manoeuvres one by one.
  const params: Record<string, string> = {
    overview: 'full',
    geometries: 'geojson',
    steps: 'true',
  };

  if (via.length === 0 && km <= ALTERNATIVES_MAX_KM) {
    // Three is enough: more than that are variations of a few metres that only confuse.
    params.alternatives = '3';
  }

  if (avoidTolls && profile === 'driving') {
    // OSRM's car profile marks toll roads as a class that can be excluded.
    // **Not every server has it enabled** — if this one does not, it answers
    // with an error and the request is repeated without it, which beats having
    // no route at all.
    params.exclude = 'toll';
  }

  let response;
  try {
    const base = OSRM_ENDPOINTS[profile];
    const profilePath = OSRM_PROFILE_PATH[profile];
    response = await schedule(() =>
      client.get<OsrmRouteResponse>(`${base}/route/v1/${profilePath}/${path}`, {
        params,
        // **Accept the errors too.** OSRM answers an invalid request with 400
        // and a JSON body explaining what happened. With axios's normal
        // validation, that 400 became an exception and the body was lost — and
        // with it the toll fallback below, which then never got to run. Anyone
        // with "avoid tolls" on was left with no route at all and a message
        // saying the service was unreachable.
        validateStatus: (status) => status < 500,
      }),
    );
  } catch {
    throw new RouteError(t().errors.routeFailed);
  }

  if (params.exclude && response.data.code !== 'Ok') {
    // This server cannot exclude tolls. Ask again without it: a route with
    // tolls beats no route at all, and the caller finds out through
    // `avoidedTolls`.
    return getRoutes(from, via, to, profile, false);
  }

  const { code, routes, message, waypoints } = response.data;
  if (code !== 'Ok' || !routes || routes.length === 0) {
    throw new RouteError(message ?? t().errors.noRoute);
  }

  const origin = waypoints?.[0];

  return routes.map((route) => ({
    // GeoJSON comes as [longitude, latitude] — flipped here to the app's format.
    coordinates: route.geometry.coordinates.map(([longitude, latitude]) => ({
      latitude,
      longitude,
    })),
    distanceMeters: route.distance,
    durationSeconds: route.duration,
    // One "leg" per stretch between stops. They are all joined: navigation
    // follows them one after the other, as if it were a single route.
    steps: route.legs.flatMap((leg) => leg.steps.map(toRouteStep)),
    startAwayMeters: origin?.distance ?? 0,
    via: route.legs
      .map((leg) => leg.summary ?? '')
      .filter(Boolean)
      .join(', '),
    startsAt: origin
      ? { longitude: origin.location[0], latitude: origin.location[1] }
      : null,
    // True only when the server really accepted avoiding tolls. It lets the
    // panel tell the truth instead of promising what it did not do.
    avoidedTolls: Boolean(params.exclude),
  }));
}

/** Profiles already asked for, per route object: switching back asks nothing. */
const elevationCache = new WeakMap<
  Route,
  { asked: Promise<ElevationProfile | null>; interested: (() => boolean)[] }
>();

/**
 * The height profile of a route (walking and cycling), from FOSSGIS's
 * Valhalla `/height`, through the same one-a-second queue as the routes —
 * same organisation, same terms. About a hundred samples whatever the length.
 * `null` when it fails: the panel just shows no profile.
 *
 * A request still queued is shared, and goes out while **anyone** still wants
 * it: keeping only the first caller's interest, a re-run that cancelled it got
 * a request that would never leave, and the profile never came (review,
 * November 2026).
 */
export function routeElevation(route: Route, isWanted?: () => boolean): Promise<ElevationProfile | null> {
  const known = elevationCache.get(route);
  if (known) {
    known.interested.push(isWanted ?? (() => true));
    return known.asked;
  }
  const interested: (() => boolean)[] = [isWanted ?? (() => true)];
  const step = Math.min(500, Math.max(20, route.distanceMeters / 100));
  // At most ~400 points, so the address stays a few kilobytes: a long route
  // has thousands, and the line is resampled on their side anyway.
  const every = Math.max(1, Math.ceil(route.coordinates.length / 400));
  const line = route.coordinates.filter(
    (_, i) => i % every === 0 || i === route.coordinates.length - 1,
  );
  const asked = valhallaHeights(line, step, schedule, () => interested.some((wanted) => wanted()))
    .then(summariseHeights)
    .catch(() => {
      elevationCache.delete(route);
      return null;
    });
  elevationCache.set(route, { asked, interested });
  return asked;
}

/** Road lines already asked for, by their stops (`roadLine`). */
const roadLines = new Map<string, Promise<Coordinates[] | null>>();

/** At most this many stops in one request; a longer trip keeps its straight line. */
const ROAD_LINE_MAX_POINTS = 80;

/** A road line longer than this many times the stops joined is a detour, not the bus's way. */
const ROAD_LINE_MAX_DETOUR = 1.6;

/**
 * A bus's way through its stops along the streets, for a stored timetable that
 * carries no shape (author's photo, 20 November 2026: Carris de Lisboa's 729
 * drawn as straight lines across Belém's blocks). One car route through the
 * stops, through OSRM's one-a-second queue, kept for the session. A car's
 * way is not always a bus's (bus lanes, turns only buses may make): if it
 * comes out much longer than the stops joined, `null`, and the straight line
 * stays. Never throws.
 */
export function roadLine(stops: Coordinates[]): Promise<Coordinates[] | null> {
  if (stops.length < 2 || stops.length > ROAD_LINE_MAX_POINTS) {
    return Promise.resolve(null);
  }
  const path = stops.map((p) => `${p.longitude.toFixed(5)},${p.latitude.toFixed(5)}`).join(';');
  const kept = roadLines.get(path);
  if (kept) {
    return kept;
  }
  const asked = (async () => {
    try {
      const response = await schedule(() =>
        client.get<OsrmRouteResponse>(`${OSRM_ENDPOINTS.driving}/route/v1/${OSRM_PROFILE_PATH.driving}/${path}`, {
          params: { overview: 'full', geometries: 'geojson', steps: 'false', continue_straight: 'true' },
          validateStatus: (s) => s < 500,
        }),
      );
      const route = response.data.routes?.[0];
      if (response.data.code !== 'Ok' || !route) {
        return null;
      }
      let joined = 0;
      for (let i = 1; i < stops.length; i += 1) {
        joined += distanceMeters(stops[i - 1], stops[i]);
      }
      if (route.distance > joined * ROAD_LINE_MAX_DETOUR) {
        return null;
      }
      const line = route.geometry.coordinates.map(([longitude, latitude]) => ({ latitude, longitude }));
      return line.length >= 2 ? line : null;
    } catch {
      // A failure is not kept: the next panel opened may ask again.
      roadLines.delete(path);
      return null;
    }
  })();
  roadLines.set(path, asked);
  return asked;
}

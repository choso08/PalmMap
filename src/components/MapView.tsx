import type { ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec';
import { resolveLanguage, t } from '../i18n';
import { note } from '../services/perfLog';
import {
  Camera,
  type CameraRef,
  GeoJSONSource,
  Images,
  Layer,
  VectorSource,
  Map,
  type MapRef,
  Marker,
  RasterSource,
  type PressEvent,
  type TrackUserLocationChangeEvent,
  UserLocation,
  type ViewStateChangeEvent,
} from '@maplibre/maplibre-react-native';
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Animated, AppState, Easing, type NativeSyntheticEvent, Platform, Pressable, StyleSheet, View } from 'react-native';

import { useInternetReachable } from '../services/network';
import { ScaleBar, type ScaleBarRef } from './ScaleBar';
import { type SpeedCamera } from '../services/cameras';
import { lineColours, stationLabel, type TransitStation, type TransitStop } from '../services/transit';
import { regionsForView, type OfflineRegion } from '../services/offlineMap';
import type { LiveVehicle } from '../services/vehicles';
import { mapStyleFor } from '../services/tiles';
import { watchCompass } from '../services/location';
import { useSettings, useTheme, type TrailsLayer } from '../settings';
import type { Bounds, Coordinates, Place, Route } from '../types/geo';
import { formatDistance } from '../utils/format';
import { categoryLabel } from '../utils/categories';
import { MAP_PINS_MIN_ZOOM, PANORAMAX_TILES, PANORAMAX_TILES_MAXZOOM } from '../services/config';
import { useServiceKey } from '../services/accountKeys';
import { MAPILLARY_TILES_MAXZOOM, mapillaryTiles, useMapillaryBlocked } from '../services/mapillary';
import type { FilterSpecification } from '@maplibre/maplibre-gl-style-spec';
import { boundsOf, distanceMeters } from '../utils/geometry';
import {
  TILE_POI_COLOUR,
  TILE_POI_ICON,
  TILE_POI_PRIORITY,
  TRAIL_MARK_NAMES,
  isTrailMarkName,
  poiLook,
  type PoiFamily,
} from '../utils/poiStyle';
import { POI_IMAGE_SOURCES } from '../../assets/poi';

/** The MaterialCommunityIcons glyph inside the red pin, per family. */
/** The pin's icon pops in this long after it starts falling, as it lands. */
const PIN_GLYPH_DELAY_MS = 220;

/** The glyph inside the red pin: the kind's own, else its family's, else a dot. */
function pinGlyphFor(place: Place | null | undefined): string {
  if (!place) {
    return 'circle';
  }
  const look = poiLook(place.kindKey, place.kindValue);
  if (place.kindKey || place.kindValue) {
    const own = look.glyph;
    if (own && own in MaterialCommunityIcons.glyphMap) {
      return own;
    }
  }
  return PIN_GLYPH[look.family];
}

const PIN_GLYPH: Record<PoiFamily, string> = {
  food: 'silverware-fork-knife',
  shop: 'shopping',
  health: 'plus-thick',
  lodging: 'bed',
  service: 'office-building',
  leisure: 'camera',
  other: 'circle',
};

/** OpenFreeMap's TileJSON: free, no key, OpenStreetMap data. See `tilePois`. */
const OPENFREEMAP_TILEJSON = 'https://tiles.openfreemap.org/planet';
/** Below this zoom only the open stop is drawn: the rest are a heap over the town. */
const STOPS_SHOWN_MIN_ZOOM = 12;
/** Street view's coverage colour: Panoramax's own orange, which people who use it know. */
const STREET_VIEW_COLOUR = '#FF6F00';
/** Mapillary's own green, as in its viewer. */
const MAPILLARY_COLOUR = '#05CB63';
/** The empty layer under which late overlays go (see where it is drawn). */
const OVERLAY_FLOOR = 'ancora-camadas';
/**
 * Street view's coverage, drawn to look deliberate (author's screenshots, 4
 * December 2026: Mapillary over Almada "still looks very sloppy"). The
 * sequences are raw GPS tracks: a busy square has a dozen side by side, and
 * close in they zigzag across roofs. So:
 * - every line is opaque over a dark edge: see-through, each overlap darkened
 *   the next and a square was a scribble; opaque, overlaps merge into one band;
 * - close in (from `STREET_VIEW_DOTS_ZOOM`) the lines give way to a dot where
 *   each picture was taken: the zigzag between two pictures is the GPS's
 *   wander, the dot is where a tap opens something.
 */
const STREET_VIEW_CASING = 'rgba(0,0,0,0.45)';
const STREET_VIEW_DOTS_ZOOM = 16.5;
const STREET_VIEW_WIDTH = ['interpolate', ['linear'], ['zoom'], 6, 0.6, 12, 1.6, 16, 3] as unknown as ExpressionSpecification;
const STREET_VIEW_CASING_WIDTH = ['interpolate', ['linear'], ['zoom'], 6, 1.2, 12, 2.8, 16, 5] as unknown as ExpressionSpecification;
/** The lines fade out as the dots come in, over half a zoom level. */
const STREET_VIEW_LINE_OPACITY = ['interpolate', ['linear'], ['zoom'], STREET_VIEW_DOTS_ZOOM - 0.5, 1, STREET_VIEW_DOTS_ZOOM, 0] as unknown as ExpressionSpecification;
const STREET_VIEW_DOT_OPACITY = ['interpolate', ['linear'], ['zoom'], STREET_VIEW_DOTS_ZOOM - 0.5, 0, STREET_VIEW_DOTS_ZOOM, 1] as unknown as ExpressionSpecification;
const STREET_VIEW_DOT_RADIUS = ['interpolate', ['linear'], ['zoom'], STREET_VIEW_DOTS_ZOOM, 3, 20, 5] as unknown as ExpressionSpecification;
/** As text: a source given an object turns it into text on every render. */
const EMPTY_COLLECTION = JSON.stringify({ type: 'FeatureCollection', features: [] });
const OPENFREEMAP_ATTRIBUTION = 'OpenFreeMap © OpenMapTiles, data © OpenStreetMap contributors';

/**
 * Trail mode: Waymarked Trails' overlay tiles — transparent PNGs with the
 * marked routes of OpenStreetMap's route relations, each in its network's
 * colour and with its ref. No key; probed from GitHub Actions (November
 * 2026, `sondar: trails`). Only what is on screen is asked, like any tile,
 * and the map's cache keeps it. Their tiles stop at zoom 17; above it they
 * are enlarged instead of asked.
 */
const TRAILS_TILES: Record<Exclude<TrailsLayer, 'off'>, string> = {
  hiking: 'https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png',
  cycling: 'https://tile.waymarkedtrails.org/cycling/{z}/{x}/{y}.png',
  mtb: 'https://tile.waymarkedtrails.org/mtb/{z}/{x}/{y}.png',
};
const TRAILS_ATTRIBUTION = '© waymarkedtrails.org, data © OpenStreetMap contributors (CC-BY-SA)';

/**
 * The bus, stop and station layers, asked at the point of a tap on a business
 * (`transitAt`). See `transitAt` for why.
 */
const VEHICLE_LAYERS = ['autocarros-base', 'autocarros-icon', 'autocarros-label'];
const STOP_LAYERS = ['paragens-aberta', 'paragens-icon', 'paragens-icon-aberta', 'paragens-label', 'paragens-label-aberta'];
const STATION_LAYERS = ['estacoes-aberta', 'estacoes-icon', 'estacoes-icon-aberta', 'estacoes-label'];
/** Half the touch box MapLibre gives a press (44 × 44 pixels). */
/**
 * Live buses grow with the zoom: at full size from 15, three fifths at 12 —
 * at a city's zoom, full-size drops were a carpet over the map (author's
 * photo, 20 November 2026). The bus whose panel is open, a third bigger.
 */
const VEHICLE_SIZE = [
  'interpolate',
  ['linear'],
  ['zoom'],
  12,
  ['case', ['==', ['get', 'aberto'], 1], 0.8, 0.6],
  15,
  ['case', ['==', ['get', 'aberto'], 1], 1.3, 1],
] as unknown as ExpressionSpecification;
const VEHICLE_TEXT_SIZE = ['interpolate', ['linear'], ['zoom'], 13, 8, 15, 10] as unknown as ExpressionSpecification;
/** No line numbers further out than this: they cannot be read there. */
const VEHICLE_PILLS_MIN_ZOOM = 13;
/** From here every number shows, overlapping; below, colliding ones hide. */
const VEHICLE_PILLS_OVERLAP_ZOOM = 15.5;

const TAP_HALF_BOX = 22;

/**
 * Named places, minus transport stops and entrances — those are not
 * businesses, and the transport map has its own stops.
 */
const TILE_POI_FILTER = [
  'all',
  ['has', 'name'],
  [
    '!',
    [
      'in',
      ['get', 'class'],
      ['literal', ['bus', 'railway', 'aerialway', 'ferry_terminal', 'entrance', 'tram']],
    ],
  ],
  // Trail signposts and boards ("TB.442") — spam on the map, as the author saw.
  ['!=', ['coalesce', ['get', 'subclass'], ''], 'information'],
  ['!=', ['coalesce', ['get', 'class'], ''], 'information'],
  // Stations of a Way of the Cross, trail marks too (`isTrailMarkName`).
  ...TRAIL_MARK_NAMES.map((n) => ['!', ['in', n, ['coalesce', ['get', 'name'], '']]]),
] as unknown as FilterSpecification;

/**
 * Trail mode's own marks, from the same OpenFreeMap tiles: the signposts and
 * boards ("TB.442") and the stations of a Way of the Cross, left out of the
 * normal pins and shown only here (author, 4 December 2026, Cristo Rei's Via
 * Sacra: "they should be part of the trail signs").
 */
const TRAIL_MARK_FILTER = [
  'any',
  ['==', ['coalesce', ['get', 'subclass'], ''], 'information'],
  ['==', ['coalesce', ['get', 'class'], ''], 'information'],
  ...TRAIL_MARK_NAMES.map((n) => ['in', n, ['coalesce', ['get', 'name'], '']]),
] as unknown as FilterSpecification;
/** A signpost's brown, as wooden trail signs (and `trail-*` in generate-poi-icons.py). */
const TRAIL_MARK_COLOUR = '#7A4E2D';
/** A Way of the Cross station gets the cross; a signpost or board, the sign. */
const TRAIL_MARK_ICON = [
  'case',
  ['any', ...TRAIL_MARK_NAMES.map((n) => ['in', n, ['coalesce', ['get', 'name'], '']])],
  'trail-cross',
  'trail-sign',
] as unknown as ExpressionSpecification;

interface MapViewProps {
  userLocation: Coordinates | null;
  destination: Coordinates | null;
  /**
   * The place that gets the big red pin: the one whose card is open, or the
   * destination. Its kind picks the glyph inside the pin.
   */
  pinned?: Place | null;
  route: Route | null;
  /** Businesses to mark on the map. */
  places: Place[];
  /** Called when the map stops moving, with the visible area and the zoom. */
  onViewportChange: (bounds: Bounds, zoom: number) => void;
  /** Called on a tap on a business pin. */
  onPlacePress: (placeId: number) => void;
  /**
   * Draw the businesses that come inside OpenFreeMap's vector tiles. They
   * arrive with the map — no request of our own, no wait — so they replace the
   * Overpass pins wherever no downloaded country has a business file.
   */
  tilePois?: boolean;
  /** A tap on one of those pins, with what the tile knows about it. */
  onTilePoiPress?: (place: Place) => void;
  /** Pin dropped with a long press, waiting to become the destination. */
  droppedPin: Coordinates | null;
  /**
   * Where the map was last left (`App`, stored), to open there instead of
   * Lisbon while the GPS has not answered — or ever, with location off.
   */
  lastView?: { center: Coordinates; zoom: number } | null;
  /** Where the car is parked (`services/parkedCar.ts`), drawn as a car. */
  parkedCar?: Coordinates | null;
  onParkedCarPress?: () => void;
  /**
   * Street view on: Panoramax's coverage drawn in orange, and a tap on it
   * hands back where (`services/streetView.ts` finds the nearest picture).
   */
  streetView?: boolean;
  onStreetViewPress?: (at: Coordinates) => void;
  /** Called on a long press anywhere on the map. */
  onDropPin: (coordinates: Coordinates) => void;
  /**
   * Web only: a right click, with where on the map and on the screen. Given,
   * it replaces the long press a right click otherwise is.
   */
  onContextMenu?: (at: Coordinates, x: number, y: number) => void;
  /**
   * Called on a single tap on the map, away from any pin.
   *
   * It carries the coordinates because the measuring tape needs them — for the
   * other uses, knowing there was a tap is enough.
   */
  onTapEmpty: (coordinates: Coordinates) => void;
  /** The measuring tape's points, in the order they were placed. */
  measurePoints?: Coordinates[];
  /** Whether the tape is measuring a closed shape instead of a line. */
  measureClosed?: boolean;
  /** The routes not chosen, drawn faded underneath. */
  alternativeRoutes?: Route[];
  /** An alternative route tapped on the map: switch to it (author's request). */
  onAlternativePress?: (route: Route) => void;
  /** Stops along the way, marked on the route. */
  waypoints?: Coordinates[];
  /** While navigating the map follows the position and turns with the heading. */
  following?: boolean;
  /**
   * Outside navigation: the camera moves with the person, without turning the map.
   *
   * It is what a double tap on the GPS button turns on. It does not turn on
   * purpose — when driving, turning the map with the heading helps; on foot,
   * looking at the phone, a map that turns by itself only disorients.
   */
  followUser?: boolean;
  /**
   * The height covered by the bottom panel, in points. The camera's centre is
   * the middle of what is left above it, as in Maps: centring on the person or
   * following them puts the blue dot in the visible part, not behind the panel
   * (author's photo, on a transport trip).
   */
  bottomInset?: number;
  /**
   * Called when following drops by itself.
   *
   * MapLibre lets go as soon as the person drags the map — and without this the
   * button stayed lit saying it followed when it no longer did.
   */
  onFollowUserChange?: (following: boolean) => void;
  /**
   * How far along the route the person is, while navigating.
   *
   * What is behind is drawn faded, so what is left stands out at a glance —
   * when driving there is no time to look for where the line was.
   */
  progressIndex?: number;
  /**
   * Speed cameras on the route, to be seen before getting there.
   *
   * Only the route's: marking every one in the area filled the map with points
   * that do not matter to someone going another way.
   */
  cameras?: SpeedCamera[];
  /** Transport stops to mark on the map, while the panel is open. */
  transitStops?: TransitStop[];
  /**
   * The stops are a line's, a trip's or a bus's own, not those in view: shown
   * at any zoom — a long line framed whole sits below the zoom the stops in
   * view wait for.
   */
  transitStopsFocused?: boolean;
  /** The stop open in the panel, drawn highlighted. */
  selectedStopId?: string | null;
  /**
   * A line tapped in the stop panel: its way from the boarding stop, through
   * its stops, in the line's colour (the theme's accent without one).
   */
  journeyLine?: { coordinates: Coordinates[]; colour: string | null } | null;
  /**
   * A public transport trip under way: its walks (dotted) and rides (solid,
   * stop to stop). Null when no trip is being followed.
   */
  guidePaths?: readonly { coordinates: Coordinates[]; walk: boolean }[] | null;
  /**
   * Where to draw the blue dot instead of the GPS's own point: on the road or
   * line being travelled, when the GPS is a few metres beside it (App's
   * `snappedLocation`), as Maps does. Null: the GPS point as it comes.
   */
  snappedLocation?: Coordinates | null;
  /** Called on a tap on a stop pin. */
  onStopPress?: (stopId: string) => void;
  /** Tapping a train, metro, light-rail or boat station opens its departures. */
  onStationPress?: (stationId: string) => void;
  /** The station whose departures are open, drawn bigger. */
  selectedStationId?: string | null;
  /**
   * Train, metro, light-rail and ferry stations.
   *
   * For some of these only the location is known — not every operator has open
   * timetables. They show anyway: knowing there is a station there is half the
   * question.
   */
  transitStations?: TransitStation[];
  /**
   * The buses moving right now, with the line number.
   *
   * Only those that reported recently get here — the service returns the whole
   * fleet, parked ones included. See `src/services/vehicles.ts`.
   */
  vehicles?: LiveVehicle[];
  /** A tap on a moving bus opens its way and next stops. */
  onVehiclePress?: (vehicleId: string) => void;
  /** The bus whose panel is open, drawn bigger. */
  selectedVehicleId?: string | null;
  /**
   * The open bus stands at a stop, as its panel places it — a feed that names
   * the stop last passed (Carris de Lisboa) never says "stopped" itself.
   */
  selectedVehicleStanding?: boolean;
  /**
   * How high the compass sits, in points from the bottom edge of the screen.
   *
   * The bottom-left corner is shared with other buttons and covered by the
   * bottom panels — see `compassBottom`, in `App.tsx`.
   */
  compassBottom: number;
  /** Where the scale shows while zooming, from the top; null hides it (navigating). */
  scaleTop: number | null;
  /** Country maps stored on the phone, for use without a network. */
  offlineRegions: OfflineRegion[];
  /**
   * Whether the fonts are installed yet.
   *
   * Without them a text layer draws nothing and gives no error — that is how an
   * earlier attempt at writing the names failed without anyone knowing why.
   */
  labelsReady: boolean;
  ref?: Ref<MapViewRef>;
}

export interface MapViewRef {
  /** Takes the camera back to the current position. */
  recenter: (coordinates: Coordinates) => void;
  /** Ties the camera to the car again, while navigating. */
  followAgain: () => void;
  /** During navigation: let go of the car and frame what is left of the route. */
  overview: () => void;
  /** Frames these points above the bottom panel (a searched line's way). */
  frame: (points: Coordinates[]) => void;
  /** Zooms in (+1) or out (-1) around the middle: the keyboard on a computer. */
  zoomBy: (delta: number) => void;
}

/**
 * The compass cone in front of the blue dot (as in Google Maps): which way the
 * phone points, standing still too.
 *
 * Its own component on purpose. The compass reads many times a second while
 * the phone moves in the hand; held in `App`, each reading redrew the whole
 * app — panels, map and every source. Here it redraws one layer.
 *
 * Mounted only outside navigation (there the map itself turns with the
 * heading), and the sensor is only read while the app is on screen: nobody
 * looks at the cone in a pocket.
 */
function HeadingCone({
  source = 'mlrn-user-location',
  id = 'user-heading-cone',
}: {
  source?: string;
  id?: string;
}) {
  const [heading, setHeading] = useState<number | null>(null);

  useEffect(() => {
    let stop: (() => void) | null = null;
    // Each start gets a number; a subscription that arrives after a newer start
    // or a stop is dropped at once, so none is left running.
    let generation = 0;
    const start = () => {
      const mine = ++generation;
      void watchCompass(setHeading).then((unsubscribe) => {
        if (mine === generation) {
          stop = unsubscribe;
        } else {
          unsubscribe();
        }
      });
    };
    const halt = () => {
      generation += 1;
      stop?.();
      stop = null;
    };
    start();
    const subscription = AppState.addEventListener('change', (estado) => {
      halt();
      if (estado === 'active') {
        start();
      }
    });
    return () => {
      halt();
      subscription.remove();
    };
  }, []);

  if (heading === null) {
    return null;
  }
  return (
    <Layer
      type="symbol"
      id={id}
      source={source}
      layout={{
        'icon-image': 'heading-cone',
        'icon-rotate': heading,
        'icon-rotation-alignment': 'map',
        // 'viewport', not 'map': a map-aligned icon is drawn at the size of its
        // tile, so it grew and shrank against the blue dot with every zoom
        // (author's report). Facing the screen it keeps one size, like the dot.
        // The rotation stays tied to the map, so it still points north-relative.
        'icon-pitch-alignment': 'viewport',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      }}
    />
  );
}

/*
  One shared empty list for every list prop left out. A `= []` default is a
  new array on each render, which would rebuild the memoized sources every
  time.
*/
const NONE: never[] = [];
/** No stored map in use: one shared empty list, so a state update to it changes nothing. */
const NO_ZONES: OfflineRegion[] = [];

/** Where the camera starts while the person's position is not yet known. */
const DEFAULT_CENTER: [number, number] = [-9.1393, 38.7223]; // Lisboa
const DEFAULT_ZOOM = 11;
/** From this zoom the station pins show (the open one always does). */
const STATIONS_MIN_ZOOM = 13;

/**
 * Below this zoom the stored country no longer changes.
 *
 * 5 is the level at which half of Europe is in view: further out, no country
 * fills the screen, so choosing between them changes nothing that is seen — it
 * only makes the map reload, and that is what caused the jumps.
 */
const OFFLINE_SWITCH_MIN_ZOOM = 5;

/**
 * Draws the map with the OpenStreetMap tiles, the current position, the
 * businesses, the destination and the route line.
 */
export function MapView({
  userLocation,
  destination,
  pinned = null,
  route,
  places,
  onViewportChange,
  onPlacePress,
  tilePois = false,
  onTilePoiPress,
  droppedPin,
  parkedCar = null,
  onParkedCarPress,
  lastView = null,
  onDropPin,
  onContextMenu,
  onTapEmpty,
  streetView = false,
  onStreetViewPress,
  following,
  followUser,
  bottomInset = 0,
  onFollowUserChange,
  progressIndex = 0,
  cameras = NONE,
  measurePoints = NONE,
  measureClosed = false,
  alternativeRoutes = NONE,
  onAlternativePress,
  waypoints = NONE,
  transitStops = NONE,
  transitStopsFocused = false,
  selectedStopId = null,
  journeyLine = null,
  guidePaths = null,
  snappedLocation = null,
  transitStations = NONE,
  vehicles = NONE,
  onVehiclePress,
  selectedVehicleId = null,
  selectedVehicleStanding = false,
  onStopPress,
  onStationPress,
  selectedStationId = null,
  compassBottom,
  scaleTop,
  offlineRegions,
  labelsReady,
  ref,
}: MapViewProps) {
  // Mapillary's coverage under street view, only with the person's token.
  const mapillaryKey = useServiceKey('mapillary');
  const mapillaryBlocked = useMapillaryBlocked();
  const mapillaryToken = mapillaryBlocked ? null : mapillaryKey;
  const renderStart = Date.now();
  useLayoutEffect(() => {
    note('Map render', Date.now() - renderStart);
  });
  const cameraRef = useRef<CameraRef>(null);
  const mapRef = useRef<MapRef>(null);
  /**
   * A tap on a business that has a bus, stop or station under the finger goes
   * to the transit one (author's report, 17 November 2026: tapping a bus or a
   * stop planned a route by itself). MapLibre hands a tap only to the source
   * whose layer is on top, and the business pins, mounted later, are drawn
   * above the transit layers — so a bus over a business went to the business,
   * and two taps made it the destination (`pinDoubleTap`). Asked at the tap's
   * point, in MapLibre's own touch box: true when a transit feature took it.
   */
  const transitAt = useCallback(
    async (point: [number, number]): Promise<boolean> => {
      const map = mapRef.current;
      if (!map) {
        return false;
      }
      const box: [[number, number], [number, number]] = [
        [point[0] - TAP_HALF_BOX, point[1] - TAP_HALF_BOX],
        [point[0] + TAP_HALF_BOX, point[1] + TAP_HALF_BOX],
      ];
      const groups: [string[], ((id: string) => void) | undefined][] = [
        [VEHICLE_LAYERS, onVehiclePress],
        [STOP_LAYERS, onStopPress],
        [STATION_LAYERS, onStationPress],
      ];
      for (const [layers, press] of groups) {
        if (!press) {
          continue;
        }
        try {
          const found = await map.queryRenderedFeatures(box, { layers });
          const id = found[0]?.properties?.id;
          if (typeof id === 'string') {
            press(id);
            return true;
          }
        } catch {
          // A layer not on the map now (no buses shown): nothing there.
        }
      }
      return false;
    },
    [onVehiclePress, onStopPress, onStationPress],
  );
  const theme = useTheme();
  const { settings } = useSettings();
  // Borders and names over the satellite imagery (Google's hybrid view).
  const satelliteLabels = settings.mapType === 'satellite' || settings.mapType === 'satelliteTransit';
  const placeLanguage = resolveLanguage(settings.language);

  /**
   * The stored maps drawn for the area in view: the one in the middle first,
   * then the zones beside it (a country downloaded by zones).
   */
  const [offlineZones, setOfflineZones] = useState<OfflineRegion[]>(NO_ZONES);
  /**
   * The stored maps that failed to open.
   *
   * Kept **per country**, not as one yes-or-no for everything. It used to be a
   * latch that, once closed, turned offline off for the rest of the session: one
   * passing failure in one country was enough for another country's map —
   * downloaded and perfect — never to be used again, which in airplane mode is
   * an empty screen with no explanation at all.
   */
  const [failedRegions, setFailedRegions] = useState<string[]>([]);
  /** The same, for the view handler, which must not change with it. */
  const failedRef = useRef<string[]>([]);
  /**
   * Changes every time going back to the car is asked for while navigating.
   *
   * It is the camera's `key`. As soon as the person drags the map, MapLibre
   * drops following — and asking again does nothing, because the prop did not
   * change. Recreating the camera ties it to the position again.
   */
  const [followNonce, setFollowNonce] = useState(0);
  /** Navigation overview: the camera stops following so the route can be framed. */
  const [overviewing, setOverviewing] = useState(false);
  useEffect(() => {
    if (!following) {
      setOverviewing(false);
    }
  }, [following]);

  /**
   * Whether the Internet really reaches the phone.
   *
   * **`isInternetReachable`, not `isConnected`**: being on a Wi-Fi does not
   * mean getting out — a hotel with a login portal, or a network with no way
   * out, is connected and without Internet. What matters here is whether the
   * tiles will actually arrive.
   *
   * It starts `null` — "not known yet" — and while it is, **the stored map is
   * not used**: at start-up there is nearly always a network, and switching
   * style twice in a row makes the map reload in front of whoever is looking.
   */
  // From the app's one network watcher (`services/network.ts`), which asks
  // again on coming back from the background — this used to keep its own
  // listener, which stayed "offline" after switching apps.
  const internetReachable = useInternetReachable();

  /** How many route points are already behind. */
  const andado = following ? progressIndex : 0;

  /**
   * The tape's points, with the return to the start when measuring an area.
   * Without this the shape showed shaded with one side not drawn — and the
   * perimeter the panel shows did not match what was seen.
   */
  const measureLine = useMemo(() => {
    const par = (p: Coordinates): [number, number] => [p.longitude, p.latitude];
    const linha = measurePoints.map(par);
    if (measureClosed && measurePoints.length >= 3) {
      linha.push(par(measurePoints[0]));
    }
    return linha;
  }, [measurePoints, measureClosed]);

  /** The segments being measured, including the one that closes the shape. */
  const measureSegments = useMemo(() => {
    const pontos =
      measureClosed && measurePoints.length >= 3
        ? [...measurePoints, measurePoints[0]]
        : measurePoints;

    return pontos.slice(1).map((p, i) => ({ de: pontos[i], ate: p }));
  }, [measurePoints, measureClosed]);

  /**
   * The two halves of the route, as [longitude, latitude] — the order GeoJSON
   * wants. They overlap by one point, otherwise there was a gap between them.
   */
  // Converted once per route; each step forward only cuts the list.
  const routePairs = useMemo(() => (route?.coordinates ?? []).map(lonLat), [route]);
  const { andadoLine, faltaLine } = useMemo(
    () => ({
      andadoLine: routePairs.slice(0, Math.max(0, andado)),
      faltaLine: routePairs.slice(Math.max(0, andado - 1)),
    }),
    [routePairs, andado],
  );

  /*
    The sources' data, already as text.

    `GeoJSONSource` runs `JSON.stringify` on an object `data` on **every
    render** — and this component renders on every GPS reading, every pin
    batch and every camera change. Handing it a string skips that: the text is
    only rebuilt when what it describes changes. On a long route it was tens of
    thousands of points turned into text once a second while navigating. The
    small sources (measuring tape, route gap, waypoints) stay inline.
  */
  const doneJson = useMemo(() => lineJson(andadoLine), [andadoLine]);
  const leftJson = useMemo(() => lineJson(faltaLine), [faltaLine]);

  const alternativesJson = useMemo(
    () => alternativeRoutes.map((alt) => lineJson(alt.coordinates.map(lonLat))),
    [alternativeRoutes],
  );

  const placesJson = useMemo(
    () =>
      pointsJson(places, (place) => {
        const look = poiLook(place.kindKey, place.kindValue);
        return {
          id: place.id,
          at: place.coordinates,
          properties: {
            placeId: place.id,
            name: place.name,
            icon: look.icon,
            cor: look.colour,
            prio: look.priority,
          },
        };
      }),
    [places],
  );

  const stationsJson = useMemo(
    () =>
      pointsJson(transitStations, (estacao) => ({
        at: estacao.coordinates,
        properties: {
          id: estacao.id,
          nome: estacao.name,
          genero: stationLabel(estacao.kind),
          // Picks the pin: `station-train`, `station-subway`… (generate-poi-icons.py).
          tipo: estacao.kind,
          aberta: estacao.id === selectedStationId ? 1 : 0,
        },
      })),
    // The kind's name depends on the language.
    [transitStations, settings.language, selectedStationId],
  );

  const journeyJson = useMemo(
    () => (journeyLine ? lineJson(journeyLine.coordinates.map(lonLat)) : null),
    [journeyLine],
  );

  const guideJson = useMemo(
    () =>
      guidePaths && guidePaths.length > 0
        ? JSON.stringify({
            type: 'FeatureCollection',
            features: guidePaths
              .filter((p) => p.coordinates.length >= 2)
              .map((p) => ({
                type: 'Feature',
                properties: { ape: p.walk ? 1 : 0 },
                geometry: { type: 'LineString', coordinates: p.coordinates.map(lonLat) },
              })),
          })
        : null,
    [guidePaths],
  );

  const stopsJson = useMemo(
    () =>
      pointsJson(transitStops, (stop) => ({
        at: stop.coordinates,
        properties: {
          id: stop.id,
          nome: stop.name,
          aberta: stop.id === selectedStopId ? 1 : 0,
        },
      })),
    [transitStops, selectedStopId],
  );

  // Each bus slides from where it was to where it is (`useGlidingVehicles`).
  /** The area on screen, for what only matters there (the buses' glide). */
  const viewBoundsRef = useRef<Bounds | null>(null);
  // Drawn where they reported: carrying them on in a straight line between
  // reports took them off the road on bends and across blocks (author's
  // screenshots, 2 December 2026), and was removed.
  const glidingVehicles = useGlidingVehicles(vehicles, viewBoundsRef);
  // Each Carris Metropolitana line's own colour for its number pill, asked
  // once the first of its buses shows (the list of lines, kept a day).
  const hasMetropolitana = vehicles.some((v) => v.operator === 'cm');
  const [colourOf, setColourOf] = useState<Record<string, { colour: string; text: string }>>({});
  useEffect(() => {
    if (!hasMetropolitana || Object.keys(colourOf).length > 0) {
      return;
    }
    let cancelled = false;
    lineColours()
      .then((found) => {
        if (!cancelled) {
          setColourOf(found);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [hasMetropolitana, colourOf]);
  const vehiclesJson = useMemo(
    () =>
      pointsJson(glidingVehicles, (v) => ({
        at: v.coordinates,
        // A bus standing at a stop is drawn fainter: the difference between
        // "moving" and "standing there" is what makes this useful to someone
        // waiting.
        // `rumo` is -1 when the bus sends no bearing: then no nose is drawn,
        // rather than one pointing north by default.
        properties: {
          id: v.id,
          linha: v.line,
          // Each operator its own colour (`-cm` yellow, `-cl` deep blue);
          // every other operator one neutral drawing (`-gen`).
          op: v.operator === 'cm' || v.operator === 'cl' ? v.operator : 'gen',
          parado: v.atStop || (v.id === selectedVehicleId && selectedVehicleStanding) ? 1 : 0,
          rumo: v.bearing ?? -1,
          aberto: v.id === selectedVehicleId ? 1 : 0,
          // The line's own colour, where known (`''`: the operator's pill).
          cor: v.operator === 'cm' ? colourOf[v.line]?.colour ?? '' : '',
          corTexto: v.operator === 'cm' ? colourOf[v.line]?.text ?? '' : '',
        },
      })),
    [glidingVehicles, selectedVehicleId, selectedVehicleStanding, colourOf],
  );

  const camerasJson = useMemo(
    () =>
      pointsJson(cameras, (camera) => ({
        at: camera.coordinates,
        properties: { limite: camera.maxspeed ? String(camera.maxspeed) : '' },
      })),
    [cameras],
  );

  // Read by the camera moves without making them depend on the panel's height.
  const bottomInsetRef = useRef(bottomInset);
  bottomInsetRef.current = bottomInset;
  const viewPadding = useMemo(
    () => ({ top: 0, right: 0, bottom: bottomInset, left: 0 }),
    [bottomInset],
  );

  useImperativeHandle(ref, () => ({
    recenter: (coordinates: Coordinates) => {
      cameraRef.current?.flyTo({
        center: [coordinates.longitude, coordinates.latitude],
        zoom: 16,
        duration: 700,
        padding: { top: 0, right: 0, bottom: bottomInsetRef.current, left: 0 },
      });
    },
    followAgain: () => {
      setOverviewing(false);
      setFollowNonce((n) => n + 1);
    },
    overview: () => {
      if (!route || route.coordinates.length < 2) {
        return;
      }
      setOverviewing(true);
      const area = boundsOf(route.coordinates.slice(Math.max(0, progressIndex ?? 0)));
      cameraRef.current?.fitBounds([area.west, area.south, area.east, area.north], {
        padding: { top: 200, right: 50, bottom: 200, left: 50 },
        duration: 600,
      });
    },
    frame: (points: Coordinates[]) => {
      if (points.length < 2) {
        return;
      }
      const area = boundsOf(points);
      cameraRef.current?.fitBounds([area.west, area.south, area.east, area.north], {
        padding: { top: 160, right: 40, bottom: bottomInsetRef.current + 40, left: 40 },
        duration: 700,
      });
    },
    zoomBy: (delta: number) => {
      void mapRef.current
        ?.getZoom()
        .then((zoom) => cameraRef.current?.zoomTo(Math.max(1, Math.min(20, zoom + delta)), { duration: 250 }))
        .catch(() => undefined);
    },
  }));

  /**
   * Opens the map where the person is.
   *
   * **The camera's `initialViewState` is only read when it is born**, and by
   * then the GPS has not answered — so the app opened in Lisbon and stayed
   * there, even after the position arrived, until someone pressed the centre
   * button. It was not the camera ignoring the position: it was the position
   * arriving too late for a start-up prop that is never read again.
   *
   * **Wait for the map to load, then move the camera.** A move given to a map
   * that is not ready is lost without an error, and the position nearly always
   * arrives before the map finishes loading — so it waits in `openAt` until
   * there is someone to give it to.
   *
   * This was once done by rebuilding the camera with a `key`, like
   * `followNonce`. It gave the right result at the wrong price: unmounting and
   * mounting the camera is native work, and it landed **moments after start-up**
   * — exactly when the person is tapping the search bar and the keyboard has to
   * come up. Moving is much cheaper than rebuilding.
   *
   * No animation on purpose: the camera is in Lisbon and the person may be in
   * São Tomé — watching it cross the Atlantic is not an opening, it is a show.
   *
   * It handles the **first** position that arrives, and only that one. After
   * that the camera belongs to whoever is moving the map.
   */
  const openedOnUser = useRef(false);
  /** Has the map finished loading? Before that, telling it to move is pointless. */
  const mapReady = useRef(false);
  /** Where to open, while waiting for the map to be ready. */
  const openAt = useRef<Coordinates | null>(null);

  const openOn = useCallback((posicao: Coordinates) => {
    cameraRef.current?.flyTo({
      center: [posicao.longitude, posicao.latitude],
      zoom: 15,
      duration: 0,
    });
  }, []);

  useEffect(() => {
    if (openedOnUser.current || !userLocation) {
      return;
    }

    // From here on the opening moment has passed, whether it centred or not.
    // Without this, a search made before the GPS answered had the camera taken
    // out of its hands as soon as the GPS did answer.
    openedOnUser.current = true;
    if (destination || route || following) {
      return;
    }

    if (mapReady.current) {
      openOn(userLocation);
    } else {
      openAt.current = userLocation;
    }
  }, [userLocation, destination, route, following, openOn]);

  /**
   * The map finished loading.
   *
   * It also fires on every style change — entering a stored country, for
   * example. That is why the opening position is used up and cleared: it is
   * only for the first time.
   */
  const handleMapReady = useCallback(() => {
    mapReady.current = true;
    const pendente = openAt.current;
    openAt.current = null;
    if (pendente) {
      openOn(pendente);
    } else if (pendingView.current) {
      const v = pendingView.current;
      cameraRef.current?.flyTo({
        center: [v.center.longitude, v.center.latitude],
        zoom: v.zoom,
        duration: 0,
      });
    }
    pendingView.current = null;
  }, [openOn]);

  // The last view, until the GPS answers: only at opening, only once, and
  // never over a position, a destination or a route.
  const pendingView = useRef<{ center: Coordinates; zoom: number } | null>(null);
  const usedLastView = useRef(false);
  useEffect(() => {
    if (!lastView || usedLastView.current) {
      return;
    }
    usedLastView.current = true;
    if (openedOnUser.current || userLocation || destination || route) {
      return;
    }
    if (mapReady.current) {
      cameraRef.current?.flyTo({
        center: [lastView.center.longitude, lastView.center.latitude],
        zoom: lastView.zoom,
        duration: 0,
      });
    } else {
      pendingView.current = lastView;
    }
  }, [lastView, userLocation, destination, route]);

  // Whenever there is a new route, fit all of it on screen.
  useEffect(() => {
    if (!route || route.coordinates.length === 0 || following) {
      return;
    }

    // In one pass: `Math.min(...points)` passes them all as function arguments,
    // and with `overview=full` a long route has tens of thousands of points —
    // enough to blow the stack.
    const area = boundsOf(route.coordinates);

    cameraRef.current?.fitBounds(
      // Ordem exigida pelo MapLibre: oeste, sul, este, norte.
      [area.west, area.south, area.east, area.north],
      {
        // Padding in pixels, so the line is not stuck to the edges or hidden
        // under the search bar and the route panel.
        padding: {
          top: 160,
          right: 40,
          bottom: Math.max(260, bottomInsetRef.current + 40),
          left: 40,
        },
        duration: 600,
      },
    );
  }, [route, following]);

  // No route, but a destination: centre on the destination.
  useEffect(() => {
    if (route || !destination) {
      return;
    }

    cameraRef.current?.flyTo({
      center: [destination.longitude, destination.latitude],
      zoom: 16,
      duration: 600,
    });
  }, [destination, route]);

  const handleLongPress = useCallback(
    (event: NativeSyntheticEvent<PressEvent>) => {
      const [longitude, latitude] = event.nativeEvent.lngLat;
      onDropPin({ latitude, longitude });
    },
    [onDropPin],
  );

  const scaleRef = useRef<ScaleBarRef>(null);
  const handleRegionIsChanging = useCallback(
    (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
      const { zoom, center } = event.nativeEvent;
      scaleRef.current?.update(zoom, center[1]);
    },
    [],
  );

  const handleRegionDidChange = useCallback(
    (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
      const { bounds, zoom } = event.nativeEvent;
      const [west, south, east, north] = bounds;
      viewBoundsRef.current = { south, west, north, east };
      onViewportChange({ south, west, north, east }, zoom);

      // Zoomed far out, the screen touches several countries at once and the
      // chosen region changed with every drag. Since switching style reloads the
      // whole map, that gave one jump after another. Hence this floor: far out,
      // keep what is there, and the style itself shows the Internet tiles on top.
      if (zoom < OFFLINE_SWITCH_MIN_ZOOM) {
        return;
      }

      // Entering a country whose map is stored, use it. Compared by id so the
      // style only switches when the region really changes — switching style
      // reloads the map, and on every drag that would be unbearable.
      // The set is kept while it still holds every zone wanted and the same one
      // in the middle: dropping a zone that left the view would reload the map
      // for nothing.
      const usable = offlineRegions.filter((r) => !failedRef.current.includes(r.id));
      const seguinte = regionsForView({ west, south, east, north }, usable);
      setOfflineZones((atuais) => {
        if (seguinte.length === 0) {
          return atuais.length === 0 ? atuais : NO_ZONES;
        }
        const ids = new Set(atuais.map((r) => r.id));
        // Another one in the middle of the same set changes nothing drawn.
        return seguinte.every((r) => ids.has(r.id)) ? atuais : seguinte;
      });
    },
    [onViewportChange, offlineRegions],
  );

  /**
   * MapLibre reports here when the tracking mode changes — including when it is
   * the one dropping it, which happens as soon as the person drags the map.
   *
   * **Only the drop is passed on.** Turning it on is always the decision of
   * whoever presses the button; what is used from here is "I stopped
   * following", so the button does not stay lit and lie. Without this, the only
   * way to turn it off was to press it — which turned it on again.
   *
   * Notice the drop through this, not through `onRegionDidChange`'s
   * `userInteraction`: pinching to zoom is also the person's interaction and
   * does **not** drop following. The library is the one that knows the
   * difference.
   */
  // The snapped dot as memoized text (see the note on `GeoJSONSource` above).
  const snappedJson = useMemo(
    () =>
      snappedLocation
        ? JSON.stringify({
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'Point',
              coordinates: [snappedLocation.longitude, snappedLocation.latitude],
            },
          })
        : '',
    [snappedLocation],
  );

  const handleTrackChange = useCallback(
    (event: NativeSyntheticEvent<TrackUserLocationChangeEvent>) => {
      if (!event.nativeEvent.trackUserLocation) {
        onFollowUserChange?.(false);
      }
    },
    [onFollowUserChange],
  );

  /**
   * If the stored map does not open, fall back to the Internet tiles.
   *
   * Worth having: the stored map is the newest part and the one with fewest
   * guarantees. Without this fallback a failure gave a blank screen instead of a
   * normal map — and nobody would know why.
   */
  const handleFailure = useCallback(() => {
    // Mark this country as failed and fall back to the Internet tiles. The
    // `setState` updater cannot have side effects: React may run it twice, and
    // then the failure would be recorded twice.
    // With several zones, the ones beside the middle go first: which file
    // failed is not said, and the middle one is the one being looked at. If it
    // was the middle one, the next failure takes it too.
    const falhados =
      offlineZones.length > 1 ? offlineZones.slice(1).map((r) => r.id) : offlineZones.map((r) => r.id);
    if (falhados.length > 0) {
      failedRef.current = [...new Set([...failedRef.current, ...falhados])];
      setFailedRegions(failedRef.current);
    }
    setOfflineZones(offlineZones.length > 1 ? [offlineZones[0]] : NO_ZONES);
  }, [offlineZones]);

  /**
   * **With a network, the stored map is not used.**
   *
   * Country maps exist for when there is no network — that is why they are
   * downloaded. Using them with a network too swapped the map for one that
   * looks completely different as soon as the country filled the screen, with a
   * big jump in sharpness in the middle of a simple zoom. Not a fault: they are
   * two maps, one drawn from geometry and one made of images, and they will
   * never look alike.
   *
   * So whoever has a network sees the same map from start to end, and the
   * stored file comes in exactly when needed: in airplane mode, in the
   * mountains or without data.
   *
   * **The trade-off, said plainly:** with a network, tiles are requested from
   * OpenStreetMap in areas already stored, which uses data and loads a volunteer
   * service. If that ever matters, the middle ground is to use the stored file
   * on mobile data too and the Internet only on Wi-Fi.
   */
  const semRede = internetReachable === false;

  // The style is only rebuilt when something that defines it changes. Created
  // on every render, the map would reload by itself each time.
  const mapStyle = useMemo(
    () =>
      mapStyleFor(
        theme.dark,
        settings.mapType,
        semRede ? offlineZones.filter((r) => !failedRegions.includes(r.id)) : null,
        settings.satelliteDetail,
      ),
    [theme.dark, settings.mapType, settings.satelliteDetail, offlineZones, failedRegions, semRede],
  );

  /**
   * The business pins, the same for every source (the country's business file,
   * the OpenFreeMap tiles, the category buttons).
   *
   * Two layers, as in the maps apps people know. Underneath, a **small dot** in
   * the family colour for every place. On top, the **icon** — a disc in the
   * family colour with a white glyph — with the name under it in that colour.
   * Icons do not overlap: when two collide the map keeps the one that matters
   * more (food and health first, `symbol-sort-key`) and the other stays a dot.
   * Zooming in makes room, and the dots turn into icons by themselves. The name
   * is optional — the icon stays even when its name does not fit.
   */
  const poiLayers = (
    id: string,
    o: {
      icon: unknown;
      colour: unknown;
      priority: unknown;
      labelMinZoom: number;
      sourceLayer?: string;
      minzoom?: number;
      filter?: FilterSpecification;
    },
  ) => {
    const common = {
      ...(o.sourceLayer ? { 'source-layer': o.sourceLayer } : {}),
      ...(o.minzoom !== undefined ? { minzoom: o.minzoom } : {}),
      ...(o.filter ? { filter: o.filter } : {}),
    };
    return [
      <Layer
        key={`${id}-dot`}
        id={`${id}-dot`}
        type="circle"
        {...common}
        paint={{
          'circle-radius': 4,
          'circle-color': o.colour as never,
          'circle-stroke-width': 1.5,
          'circle-stroke-color': theme.poiOutline,
        }}
      />,
      <Layer
        key={`${id}-icon`}
        id={`${id}-icon`}
        type="symbol"
        {...common}
        layout={{
          'icon-image': o.icon as never,
          'icon-size': ['interpolate', ['linear'], ['zoom'], 14, 0.8, 17, 1] as never,
          'icon-allow-overlap': false,
          'symbol-sort-key': o.priority as never,
          ...(labelsReady
            ? {
                // Charging points in the tiles are named by their Mobi.E code
                // ("ALM-00112"); the icon says enough, and the card shows the brand.
                'text-field': [
                  'step',
                  ['zoom'],
                  '',
                  o.labelMinZoom,
                  ['case', ['==', ['get', 'subclass'], 'charging_station'], '', ['get', 'name']],
                ] as never,
                'text-font': ['Noto Sans Medium'],
                'text-size': 11.5,
                'text-anchor': 'top',
                'text-offset': [0, 1.1],
                'text-max-width': 8,
                'text-optional': true,
              }
            : {}),
        }}
        paint={{
          'text-color': o.colour as never,
          'text-halo-color': theme.surface,
          'text-halo-width': 1.6,
        }}
      />,
    ];
  };

  const pinGlyphName = pinGlyphFor(pinned);
  return (
    <>
    <Map
      ref={mapRef}
      style={styles.map}
      mapStyle={mapStyle}
      attribution
      logo={false}
      // MapLibre's compass shows by itself as soon as the map is not facing
      // north — and its default place is the top-right corner, right behind the
      // search bar, where only a sliver peeked out.
      //
      // **The bottom-left corner is not free.** It was written here that it
      // was, and it was not — the compass sat under the measuring-tape button,
      // half covered, and since it only shows with the map rotated the overlap
      // went unnoticed by anyone who never rotated the map.
      //
      // The height comes from outside (`compassBottom`): `App.tsx` decides it,
      // where the other floating buttons' measurements live. Spreading that
      // arithmetic over two files was a guarantee that one day they would stop
      // matching — and since the compass only shows with the map rotated, the
      // misalignment would go unnoticed.
      compassPosition={{ bottom: compassBottom, left: 16 }}
      // A small scale, as in Maps (author's request). Android only places it
      // top-left; `App.tsx` gives the height under the search and category
      // bars, and none while navigating (the manoeuvre banner is there).
      // MapLibre's own scale only goes top-left on Android: ours is `ScaleBar`.
      scaleBar={false}
      onDidFinishLoadingMap={handleMapReady}
      onDidFailLoadingMap={handleFailure}
      onRegionDidChange={handleRegionDidChange}
      onRegionIsChanging={handleRegionIsChanging}
      onPress={(event) => {
        const [longitude, latitude] = event.nativeEvent.lngLat;
        onTapEmpty({ latitude, longitude });
      }}
      onLongPress={handleLongPress}
      {...(Platform.OS === 'web' && onContextMenu
        ? {
            onContextMenu: (event: NativeSyntheticEvent<PressEvent>) => {
              const [longitude, latitude] = event.nativeEvent.lngLat;
              const [x, y] = (event.nativeEvent as unknown as { point: [number, number] }).point;
              onContextMenu({ latitude, longitude }, x, y);
            },
          }
        : {})}
    >
      <Camera
        // Recreating the camera is what ties it to the position again after the
        // person dragged the map. See `followNonce`.
        key={`camera-${followNonce}`}
        ref={cameraRef}
        // 'course' points the map the way one is going, as in Maps navigation.
        // 'default' follows the person without turning the map — what a double
        // tap on the GPS button turns on. With neither, the camera is free.
        trackUserLocation={
          following && !overviewing ? 'course' : followUser && !following ? 'default' : undefined
        }
        onTrackUserLocationChange={handleTrackChange}
        padding={viewPadding}
        initialViewState={{
          center: userLocation ? [userLocation.longitude, userLocation.latitude] : DEFAULT_CENTER,
          zoom: userLocation ? 15 : DEFAULT_ZOOM,
        }}
      />

      {/*
        The floor of our layers: an empty layer added first, when the map
        loads. Overlays switched on later (trails, street view) go under it;
        without a place given, MapLibre adds a late layer on top of
        everything — the street-view lines covered the route and pins and took
        their taps (code review, 19 November 2026).
      */}
      <GeoJSONSource id="ancora" data={EMPTY_COLLECTION}>
        <Layer key={OVERLAY_FLOOR} id={OVERLAY_FLOOR} type="circle" paint={{ 'circle-radius': 0 }} />
      </GeoJSONSource>

      {/*
        Trail mode, over whatever map type is shown and under everything of
        ours. The `key` makes switching kind a new source instead of a changed
        one (a source's tiles cannot change in place).
      */}
      {settings.trails !== 'off' ? (
        <RasterSource
          key={`trilhos-${settings.trails}`}
          id={`trilhos-${settings.trails}`}
          tiles={[TRAILS_TILES[settings.trails]]}
          tileSize={256}
          maxzoom={17}
          attribution={TRAILS_ATTRIBUTION}
        >
          <Layer
            key={`trilhos-${settings.trails}-layer`}
            id={`trilhos-${settings.trails}-layer`}
            type="raster"
            beforeId={OVERLAY_FLOOR}
            paint={{ 'raster-opacity': 0.9 }}
          />
        </RasterSource>
      ) : null}
      {settings.trails !== 'off' ? (
        <VectorSource
          id="ofm-trail-marks"
          url={OPENFREEMAP_TILEJSON}
          attribution={OPENFREEMAP_ATTRIBUTION}
          onPress={(event) => {
            // A sign opens its own card (author, December 2026: "as pins in
            // trail mode"): its name when it has one, else what it is, and
            // OpenStreetMap's details (`placeDetails`) where it has more.
            event.stopPropagation?.();
            const feature = event.nativeEvent.features[0];
            const geometry = feature?.geometry;
            if (!geometry || geometry.type !== 'Point') {
              return;
            }
            const props = (feature?.properties ?? {}) as Record<string, unknown>;
            const [longitude, latitude] = geometry.coordinates as number[];
            const name = typeof props.name === 'string' ? props.name : '';
            const kind = isTrailMarkName(name) ? t().place.trailCross : t().place.trailSign;
            onTilePoiPress?.({
              id: -Math.abs(Math.round(latitude * 1e5) * 100000 + Math.round(longitude * 1e5)),
              name: name || kind,
              address: '',
              coordinates: { latitude, longitude },
              category: kind,
              kindKey: 'tourism',
              kindValue: 'information',
            });
          }}
        >
          <Layer
            key="trail-marks-icon"
            id="trail-marks-icon"
            type="symbol"
            beforeId={OVERLAY_FLOOR}
            source-layer="poi"
            minzoom={14}
            filter={TRAIL_MARK_FILTER}
            layout={{
              'icon-image': TRAIL_MARK_ICON,
              'icon-size': ['interpolate', ['linear'], ['zoom'], 14, 0.6, 17, 1],
              'icon-allow-overlap': true,
            }}
          />
          {labelsReady ? (
            <Layer
              key="trail-marks-name"
              id="trail-marks-name"
              type="symbol"
              beforeId={OVERLAY_FLOOR}
              source-layer="poi"
              minzoom={16}
              filter={TRAIL_MARK_FILTER}
              layout={{
                'text-field': ['get', 'name'],
                'text-font': ['Noto Sans Regular'],
                'text-size': 11,
                'text-offset': [0, 1.1],
                'text-anchor': 'top',
                'text-optional': true,
              }}
              paint={{ 'text-color': TRAIL_MARK_COLOUR, 'text-halo-color': '#FFFFFF', 'text-halo-width': 1.5 }}
            />
          ) : null}
        </VectorSource>
      ) : null}

      {/*
        Street view's coverage (Panoramax): where street-level pictures exist,
        in orange as in its own viewer — thin lines for the sequences only, as
        Google's blue streets: a dot per picture made a busy street a solid
        band (author's screenshot, 2 December 2026). A tap opens the newest
        picture there, older dates in the viewer. Over the map, under our pins
        and route. Only what is on screen is asked, like any tile.
      */}
      {streetView && (settings.streetViewSource !== 'mapillary' || !mapillaryToken) ? (
        <VectorSource
          id="panoramax"
          tiles={[PANORAMAX_TILES]}
          maxzoom={PANORAMAX_TILES_MAXZOOM}
          attribution="Panoramax (CC BY-SA 4.0)"
          onPress={(event) => {
            event.stopPropagation?.();
            const [longitude, latitude] = event.nativeEvent.lngLat;
            onStreetViewPress?.({ latitude, longitude });
          }}
        >
          <Layer
            key="panoramax-sequences-edge"
            id="panoramax-sequences-edge"
            type="line"
            beforeId={OVERLAY_FLOOR}
            source-layer="sequences"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{
              'line-color': STREET_VIEW_CASING,
              'line-width': STREET_VIEW_CASING_WIDTH,
              'line-opacity': STREET_VIEW_LINE_OPACITY,
            }}
          />
          <Layer
            key="panoramax-sequences"
            id="panoramax-sequences"
            type="line"
            beforeId={OVERLAY_FLOOR}
            source-layer="sequences"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': STREET_VIEW_COLOUR, 'line-width': STREET_VIEW_WIDTH, 'line-opacity': STREET_VIEW_LINE_OPACITY }}
          />
          <Layer
            key="panoramax-dots"
            id="panoramax-dots"
            type="circle"
            beforeId={OVERLAY_FLOOR}
            source-layer="pictures"
            minzoom={STREET_VIEW_DOTS_ZOOM - 0.5}
            paint={{
              'circle-color': STREET_VIEW_COLOUR,
              'circle-radius': STREET_VIEW_DOT_RADIUS,
              'circle-stroke-color': STREET_VIEW_CASING,
              'circle-stroke-width': 1.5,
              'circle-opacity': STREET_VIEW_DOT_OPACITY,
              'circle-stroke-opacity': STREET_VIEW_DOT_OPACITY,
            }}
          />
        </VectorSource>
      ) : null}

      {/*
        Mapillary's coverage too, in its green, when the person gave a token
        (Settings, services with an account). The same tap opens the nearest
        picture of either.
      */}
      {streetView && mapillaryToken && settings.streetViewSource !== 'panoramax' ? (
        <VectorSource
          // A new token is a new source: the native one keeps its first URL.
          key={mapillaryToken}
          id="mapillary"
          tiles={[mapillaryTiles(mapillaryToken)]}
          maxzoom={MAPILLARY_TILES_MAXZOOM}
          attribution="Mapillary (CC BY-SA 4.0)"
          onPress={(event) => {
            event.stopPropagation?.();
            const [longitude, latitude] = event.nativeEvent.lngLat;
            onStreetViewPress?.({ latitude, longitude });
          }}
        >
          <Layer
            key="mapillary-sequences-edge"
            id="mapillary-sequences-edge"
            type="line"
            beforeId={OVERLAY_FLOOR}
            source-layer="sequence"
            minzoom={6}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{
              'line-color': STREET_VIEW_CASING,
              'line-width': STREET_VIEW_CASING_WIDTH,
              'line-opacity': STREET_VIEW_LINE_OPACITY,
            }}
          />
          <Layer
            key="mapillary-sequences"
            id="mapillary-sequences"
            type="line"
            beforeId={OVERLAY_FLOOR}
            source-layer="sequence"
            minzoom={6}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': MAPILLARY_COLOUR, 'line-width': STREET_VIEW_WIDTH, 'line-opacity': STREET_VIEW_LINE_OPACITY }}
          />
          <Layer
            key="mapillary-dots"
            id="mapillary-dots"
            type="circle"
            beforeId={OVERLAY_FLOOR}
            source-layer="image"
            minzoom={STREET_VIEW_DOTS_ZOOM - 0.5}
            paint={{
              'circle-color': MAPILLARY_COLOUR,
              'circle-radius': STREET_VIEW_DOT_RADIUS,
              'circle-stroke-color': STREET_VIEW_CASING,
              'circle-stroke-width': 1.5,
              'circle-opacity': STREET_VIEW_DOT_OPACITY,
              'circle-stroke-opacity': STREET_VIEW_DOT_OPACITY,
            }}
          />
        </VectorSource>
      ) : null}

      {/*
        Borders and place names over the satellite, as Google's hybrid view
        (author's request, 17 November 2026): the imagery alone had no country
        lines, capitals or towns. From the OpenFreeMap tiles already used for
        the business pins (OpenMapTiles schema: `boundary`, `place`), so no
        new service. Under every layer of ours.
      */}
      {satelliteLabels ? (
        <VectorSource id="ofm-satellite-labels" url={OPENFREEMAP_TILEJSON} attribution={OPENFREEMAP_ATTRIBUTION}>
          {/* Regions (districts, Spanish communities): faint and dashed. */}
          <Layer
            key="sat-boundary-region"
            id="sat-boundary-region"
            type="line"
            source-layer="boundary"
            minzoom={5}
            filter={['all', ['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]]}
            paint={{
              'line-color': 'rgba(255,255,255,0.55)',
              'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.6, 12, 1.4],
              'line-dasharray': [3, 2],
            }}
          />
          {/* Countries: a dark casing under a light line, readable on sea and desert. */}
          <Layer
            key="sat-boundary-country-casing"
            id="sat-boundary-country-casing"
            type="line"
            source-layer="boundary"
            filter={['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]]}
            paint={{
              'line-color': 'rgba(0,0,0,0.45)',
              'line-width': ['interpolate', ['linear'], ['zoom'], 2, 1.6, 10, 4],
            }}
          />
          <Layer
            key="sat-boundary-country"
            id="sat-boundary-country"
            type="line"
            source-layer="boundary"
            filter={['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]]}
            paint={{
              'line-color': '#F4F1EA',
              'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.7, 10, 1.8],
            }}
          />
          {labelsReady ? (
            <Layer
              key="sat-capital-dot"
              id="sat-capital-dot"
              type="circle"
              source-layer="place"
              minzoom={3}
              maxzoom={10}
              filter={['all', ['==', ['get', 'class'], 'city'], ['==', ['get', 'capital'], 2]]}
              paint={{
                'circle-radius': 3.5,
                'circle-color': '#FFFFFF',
                'circle-stroke-color': 'rgba(0,0,0,0.7)',
                'circle-stroke-width': 1.5,
              }}
            />
          ) : null}
          {labelsReady ? (
            <Layer
              key="sat-place-labels"
              id="sat-place-labels"
              type="symbol"
              source-layer="place"
              filter={[
                'any',
                ['all', ['==', ['get', 'class'], 'country'], ['<', ['zoom'], 7]],
                ['all', ['==', ['get', 'class'], 'city'], ['==', ['get', 'capital'], 2]],
                ['all', ['==', ['get', 'class'], 'city'], ['>=', ['zoom'], 5]],
                ['all', ['==', ['get', 'class'], 'town'], ['>=', ['zoom'], 9]],
                ['all', ['==', ['get', 'class'], 'village'], ['>=', ['zoom'], 12]],
                ['all', ['in', ['get', 'class'], ['literal', ['suburb', 'quarter', 'neighbourhood']]], ['>=', ['zoom'], 13]],
              ]}
              layout={{
                // Place names never push a business icon off the map. This
                // source mounts when the map type changes, so it often lands
                // above the pins — and the layer above is placed first. Without
                // this a neighbourhood's name hid the shops around it.
                'text-ignore-placement': true,
                // The language's name first, then the Latin one: the bundled
                // glyphs only cover Latin-1, so Arabic or Greek names would
                // come out blank.
                'text-field': [
                  'coalesce',
                  ['get', `name:${placeLanguage}`],
                  ['get', 'name:latin'],
                  ['get', 'name'],
                ],
                'text-font': ['Noto Sans Medium'],
                'text-size': [
                  'match',
                  ['get', 'class'],
                  'country', 15,
                  'city', ['case', ['==', ['get', 'capital'], 2], 14, 13],
                  'town', 12,
                  11,
                ],
                'text-transform': ['case', ['==', ['get', 'class'], 'country'], 'uppercase', 'none'],
                'text-letter-spacing': ['case', ['==', ['get', 'class'], 'country'], 0.08, 0],
                'text-max-width': 8,
                // A capital's name sits beside its dot; the rest on the place.
                'text-anchor': ['step', ['zoom'], ['case', ['==', ['get', 'capital'], 2], 'left', 'center'], 10, 'center'],
                'text-offset': [
                  'step',
                  ['zoom'],
                  ['case', ['==', ['get', 'capital'], 2], ['literal', [0.6, 0]], ['literal', [0, 0]]],
                  10,
                  ['literal', [0, 0]],
                ],
                // Countries and capitals win a collision; then by OpenMapTiles' rank.
                'symbol-sort-key': [
                  '+',
                  ['match', ['get', 'class'], 'country', 0, 'city', ['case', ['==', ['get', 'capital'], 2], 0, 10], 20],
                  ['coalesce', ['get', 'rank'], 10],
                ],
              }}
              paint={{
                'text-color': ['case', ['==', ['get', 'class'], 'country'], '#FDE7B0', '#FFFFFF'],
                'text-halo-color': 'rgba(0,0,0,0.75)',
                'text-halo-width': 1.4,
              }}
            />
          ) : null}
        </VectorSource>
      ) : null}

      {/* The blue dot only shows with location permission actually granted. */}
      {/*
        The blue dot, drawn by us so the compass cone can go under it, as in
        Google Maps: the cone shows which way the phone points, standing still
        too. While navigating the map itself turns with the heading, so no cone.
      */}
      {userLocation ? (
        <UserLocation>
          {!following && !snappedLocation ? <HeadingCone key="user-heading-cone" /> : null}
          {/*
            Kept, see-through, while the dot is drawn on the line instead
            (`snappedLocation`): the native location layer stays as it is, so
            nothing about following or the camera changes.
          */}
          <Layer
            type="circle"
            key="user-dot-white"
            id="user-dot-white"
            source="mlrn-user-location"
            paint={{
              'circle-radius': 9,
              'circle-color': '#FFFFFF',
              'circle-pitch-alignment': 'map',
              'circle-opacity': snappedLocation ? 0 : 1,
            }}
          />
          <Layer
            type="circle"
            key="user-dot-blue"
            id="user-dot-blue"
            source="mlrn-user-location"
            paint={{
              'circle-radius': 6.5,
              'circle-color': '#1A73E8',
              'circle-pitch-alignment': 'map',
              'circle-opacity': snappedLocation ? 0 : 1,
            }}
          />
        </UserLocation>
      ) : null}
      {userLocation && snappedLocation ? (
        <GeoJSONSource id="user-snapped" data={snappedJson}>
          {!following ? (
            <HeadingCone key="user-snapped-cone" id="user-snapped-cone" source="user-snapped" />
          ) : null}
          <Layer
            type="circle"
            key="user-snapped-white"
            id="user-snapped-white"
            paint={{
              'circle-radius': 9,
              'circle-color': '#FFFFFF',
              'circle-pitch-alignment': 'map',
            }}
          />
          <Layer
            type="circle"
            key="user-snapped-blue"
            id="user-snapped-blue"
            paint={{
              'circle-radius': 6.5,
              'circle-color': '#1A73E8',
              'circle-pitch-alignment': 'map',
            }}
          />
        </GeoJSONSource>
      ) : null}

      {/*
        The stretch between where the person is and where the route really
        starts.

        The routing service only follows roads: at an airport or in the middle of
        a field, it snaps the start to the nearest road, which can be hundreds of
        metres away. Without this, the line seemed to start somewhere else with
        no explanation. Dashed, because that bit is up to whoever walks it — it
        is not a path anyone calculated.
      */}
      {/* Also the walk to the parked car, on a car trip that starts there. */}
      {userLocation && route?.startsAt && (route.startAwayMeters > 40 || route.walkToCar) ? (
        <GeoJSONSource
          id="route-gap"
          data={{
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'LineString',
              coordinates: [
                [userLocation.longitude, userLocation.latitude],
                [route.startsAt.longitude, route.startsAt.latitude],
              ],
            },
          }}
        >
          <Layer
            key="route-gap-line"
            id="route-gap-line"
            type="line"
            layout={{ 'line-cap': 'round' }}
            paint={{
              'line-color': theme.textMuted,
              'line-width': 3,
              'line-dasharray': [1, 2],
            }}
          />
        </GeoJSONSource>
      ) : null}

      {/*
        The businesses all go in a single layer, instead of one component per
        pin. With dozens of pins, the difference in smoothness is large.
      */}
      {/*
        The measuring tape.

        The closed shape is only drawn from three points, which is when there is
        an area. The line needs two — and with fewer nothing is drawn, because a
        line without enough points is not valid GeoJSON and takes the whole
        source with it. It already happened with the route.
      */}
      {measureClosed && measurePoints.length >= 3 ? (
        <GeoJSONSource
          id="medida-area"
          data={{
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  ...measurePoints.map((p) => [p.longitude, p.latitude]),
                  // GeoJSON requires a polygon to close on its starting point.
                  [measurePoints[0].longitude, measurePoints[0].latitude],
                ],
              ],
            },
          }}
        >
          <Layer
            key="medida-area-fill"
            id="medida-area-fill"
            type="fill"
            paint={{ 'fill-color': theme.accent, 'fill-opacity': 0.15 }}
          />
        </GeoJSONSource>
      ) : null}

      {measureLine.length >= 2 ? (
        <GeoJSONSource
          id="medida-linha"
          data={{
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: measureLine },
          }}
        >
          <Layer
            key="medida-linha-line"
            id="medida-linha-line"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{
              'line-color': theme.accent,
              'line-width': 3,
              'line-dasharray': [2, 1.4],
            }}
          />
        </GeoJSONSource>
      ) : null}

      {/*
        Each segment's length, written halfway along it — as in Google Earth.

        Without this the panel showed the total but not what each piece was
        worth, which is half the point of measuring in parts.
      */}
      {measureSegments.length > 0 && labelsReady ? (
        <GeoJSONSource
          id="medida-troços"
          data={{
            type: 'FeatureCollection',
            features: measureSegments.map(({ de, ate }) => ({
              type: 'Feature',
              properties: { medida: formatDistance(distanceMeters(de, ate)) },
              geometry: {
                type: 'Point',
                coordinates: [(de.longitude + ate.longitude) / 2, (de.latitude + ate.latitude) / 2],
              },
            })),
          }}
        >
          <Layer
            key="medida-troços-label"
            id="medida-troços-label"
            type="symbol"
            layout={{
              'text-field': ['get', 'medida'],
              'text-font': ['Noto Sans Medium'],
              'text-size': 12,
              'text-allow-overlap': true,
            }}
            paint={{
              'text-color': theme.accent,
              'text-halo-color': theme.surface,
              'text-halo-width': 2,
            }}
          />
        </GeoJSONSource>
      ) : null}

      {measurePoints.length > 0 ? (
        <GeoJSONSource
          id="medida-pontos"
          data={{
            type: 'FeatureCollection',
            features: measurePoints.map((p, i) => ({
              type: 'Feature',
              properties: { ordem: String(i + 1) },
              geometry: { type: 'Point', coordinates: [p.longitude, p.latitude] },
            })),
          }}
        >
          <Layer
            key="medida-pontos-circle"
            id="medida-pontos-circle"
            type="circle"
            paint={{
              'circle-radius': 6,
              'circle-color': theme.surface,
              'circle-stroke-width': 3,
              'circle-stroke-color': theme.accent,
            }}
          />
        </GeoJSONSource>
      ) : null}

      {/*
        Train, metro, light-rail and ferry stations.

        They go before the bus stops so they sit under them: the stops are what
        gets tapped, these are only for reference.
      */}
      {transitStations.length > 0 ? (
        <GeoJSONSource
          id="estacoes"
          data={stationsJson}
          onPress={(event) => {
            // As with the stops: the tap must not reach the map.
            event.stopPropagation?.();
            const id = event.nativeEvent.features[0]?.properties?.id;
            if (typeof id === 'string') {
              onStationPress?.(id);
            }
          }}
        >
          {/*
            A pin per station in its mode's colour — train, metro, light rail,
            boat — bigger than a bus stop, and tappable (author's request: the
            plain dots could not be told apart nor opened).
          */}
          <Layer
            key="estacoes-aberta"
            id="estacoes-aberta"
            type="circle"
            filter={['==', ['get', 'aberta'], 1]}
            paint={{
              'circle-radius': 18,
              'circle-color': theme.accent,
              'circle-opacity': 0.25,
              'circle-stroke-width': 2,
              'circle-stroke-color': theme.accent,
            }}
          />
          {/*
            Only from zoom {STATIONS_MIN_ZOOM}: zoomed out over a whole city, a
            handful of pins in the middle of it looked like a fault (author's
            photo). The open station shows at any zoom.
          */}
          <Layer
            key="estacoes-icon"
            id="estacoes-icon"
            type="symbol"
            minzoom={STATIONS_MIN_ZOOM}
            filter={['!=', ['get', 'aberta'], 1]}
            layout={{
              'icon-image': ['concat', 'station-', ['get', 'tipo']],
              'icon-size': [
                'interpolate',
                ['linear'],
                ['zoom'],
                11,
                ['case', ['==', ['get', 'aberta'], 1], 1.1, 0.7],
                16,
                ['case', ['==', ['get', 'aberta'], 1], 1.4, 1.05],
              ],
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
            }}
          />
          <Layer
            key="estacoes-icon-aberta"
            id="estacoes-icon-aberta"
            type="symbol"
            filter={['==', ['get', 'aberta'], 1]}
            layout={{
              'icon-image': ['concat', 'station-', ['get', 'tipo']],
              'icon-size': [
                'interpolate',
                ['linear'],
                ['zoom'],
                11,
                ['case', ['==', ['get', 'aberta'], 1], 1.1, 0.7],
                16,
                ['case', ['==', ['get', 'aberta'], 1], 1.4, 1.05],
              ],
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
            }}
          />
          {labelsReady ? (
            <Layer
              key="estacoes-label"
              id="estacoes-label"
              type="symbol"
              minzoom={STATIONS_MIN_ZOOM + 1}
              layout={{
                'text-field': ['get', 'nome'],
                'text-font': ['Noto Sans Medium'],
                'text-size': 11,
                'text-offset': [0, 1.5],
                'text-anchor': 'top',
                'text-max-width': 9,
                'text-allow-overlap': false,
                'text-optional': true,
              }}
              paint={{
                'text-color': theme.text,
                'text-halo-color': theme.surface,
                'text-halo-width': 1.6,
              }}
            />
          ) : null}
        </GeoJSONSource>
      ) : null}

      {/*
        A tapped line's way, under its stops. Straight from stop to stop: the
        stops are a few hundred metres apart, close enough to read as the road.
      */}
      {journeyJson ? (
        <GeoJSONSource id="percurso-linha" data={journeyJson}>
          <Layer
            key="percurso-linha-line"
            id="percurso-linha-line"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{
              'line-color': journeyLine?.colour ?? theme.accent,
              'line-width': 5,
              'line-opacity': 0.85,
            }}
          />
        </GeoJSONSource>
      ) : null}

      {/*
        A transport trip under way: rides solid in the vehicle colour, walks
        dotted, as Maps draws them. Each line only from two points — see
        `lineJson`.
      */}
      {guideJson ? (
        <GeoJSONSource id="guia-transportes" data={guideJson}>
          <Layer
            key="guia-viagem"
            id="guia-viagem"
            type="line"
            filter={['==', ['get', 'ape'], 0]}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': theme.vehicle, 'line-width': 6 }}
          />
          <Layer
            key="guia-ape"
            id="guia-ape"
            type="line"
            filter={['==', ['get', 'ape'], 1]}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{
              'line-color': theme.accent,
              'line-width': 4,
              'line-dasharray': [0.1, 2],
            }}
          />
        </GeoJSONSource>
      ) : null}

      {/*
        The transport stops, while their panel is open.

        Each one gets its name next to it, because that is what links the row in
        the list to the point on the map — without a name, six identical points
        say nothing. The open one is bigger and in the highlight colour.
      */}
      {transitStops.length > 0 ? (
        <GeoJSONSource
          id="paragens"
          onPress={(event) => {
            // See the note on the businesses: the tap must not reach the map.
            event.stopPropagation?.();
            // Same as the businesses: the features come in `nativeEvent`.
            const id = event.nativeEvent.features[0]?.properties?.id;
            if (typeof id === 'string') {
              onStopPress?.(id);
            }
          }}
          data={stopsJson}
        >
          {/*
            Small bus symbols, as in the Maps — the big circles covered the
            street. The open stop gets a ring under it and a bigger symbol.
          */}
          <Layer
            key="paragens-aberta"
            id="paragens-aberta"
            type="circle"
            filter={['==', ['get', 'aberta'], 1]}
            paint={{
              'circle-radius': 15,
              'circle-color': theme.accent,
              'circle-opacity': 0.25,
              'circle-stroke-width': 2,
              'circle-stroke-color': theme.accent,
            }}
          />
          <Layer
            key="paragens-icon"
            id="paragens-icon"
            type="symbol"
            // Far out they are a heap over the whole town (author's photo, 19
            // November 2026: stops over Almada at a region-wide zoom): only
            // from STOPS_SHOWN_MIN_ZOOM. The open one shows at any zoom.
            minzoom={transitStopsFocused ? 0 : STOPS_SHOWN_MIN_ZOOM}
            filter={['==', ['get', 'aberta'], 0]}
            layout={{
              'icon-image': 'stop-bus',
              // Zoom on the outside: the spec only allows it at the top.
              'icon-size': [
                'interpolate',
                ['linear'],
                ['zoom'],
                14,
                ['case', ['==', ['get', 'aberta'], 1], 1.3, 0.75],
                17,
                ['case', ['==', ['get', 'aberta'], 1], 1.5, 1.05],
              ],
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
            }}
          />
          <Layer
            key="paragens-icon-aberta"
            id="paragens-icon-aberta"
            type="symbol"
            filter={['==', ['get', 'aberta'], 1]}
            layout={{
              'icon-image': 'stop-bus',
              // Zoom on the outside: the spec only allows it at the top.
              'icon-size': [
                'interpolate',
                ['linear'],
                ['zoom'],
                14,
                ['case', ['==', ['get', 'aberta'], 1], 1.3, 0.75],
                17,
                ['case', ['==', ['get', 'aberta'], 1], 1.5, 1.05],
              ],
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
            }}
          />
          {/* The names only close in (zoom 17), or for the open stop: at street
              level a dozen names on top of each other said nothing. */}
          {labelsReady ? (
            <>
              <Layer
                key="paragens-label"
                id="paragens-label"
                type="symbol"
                minzoom={17}
                filter={['==', ['get', 'aberta'], 0]}
                layout={{
                  'text-field': ['get', 'nome'],
                  'text-font': ['Noto Sans Medium'],
                  'text-size': 10,
                  'text-offset': [0, 1.1],
                  'text-anchor': 'top',
                  'text-max-width': 9,
                  'text-allow-overlap': false,
                  'text-optional': true,
                }}
                paint={{
                  'text-color': theme.text,
                  'text-halo-color': theme.surface,
                  'text-halo-width': 1.6,
                }}
              />
              <Layer
                key="paragens-label-aberta"
                id="paragens-label-aberta"
                type="symbol"
                filter={['==', ['get', 'aberta'], 1]}
                layout={{
                  'text-field': ['get', 'nome'],
                  'text-font': ['Noto Sans Medium'],
                  'text-size': 10,
                  'text-offset': [0, 1.1],
                  'text-anchor': 'top',
                  'text-max-width': 9,
                  'text-allow-overlap': false,
                  'text-optional': true,
                }}
                paint={{
                  'text-color': theme.text,
                  'text-halo-color': theme.surface,
                  'text-halo-width': 1.6,
                }}
              />
            </>
          ) : null}
        </GeoJSONSource>
      ) : null}

      {/*
        The moving buses (author's choice among three drawings, November 2026):
        a drop in the operator's colour (`-cm`, `-cl`) whose point turns to where the bus is
        heading (`vehicle-heading`, by the service's `bearing`; a plain disc,
        `vehicle-disc`, when none comes), a white bus on it that never turns
        (`vehicle-live`), and the line number in a pill underneath
        (`vehicle-pill`). All drawn by `generate-poi-icons.py`.

        **They go over the stops, on purpose:** the stop is always in the same
        place and the bus is the news. Covering a bus with a stop would cover
        what one came to see.
      */}
      {vehicles.length > 0 ? (
        <GeoJSONSource
          id="autocarros"
          data={vehiclesJson}
          onPress={(event) => {
            // As with the stops: the tap must not reach the map.
            event.stopPropagation?.();
            const id = event.nativeEvent.features[0]?.properties?.id;
            if (typeof id === 'string') {
              onVehiclePress?.(id);
            }
          }}
        >
          <Layer
            key="autocarros-base"
            id="autocarros-base"
            type="symbol"
            layout={{
              'icon-image': [
                'case',
                ['>=', ['get', 'rumo'], 0],
                ['concat', 'vehicle-heading-', ['get', 'op']],
                ['concat', 'vehicle-disc-', ['get', 'op']],
              ],
              'icon-rotate': ['max', ['get', 'rumo'], 0],
              'icon-size': VEHICLE_SIZE,
              // Turned with the map, so the point keeps pointing down the
              // street when the map itself is rotated.
              'icon-rotation-alignment': 'map',
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
            }}
            // A bus standing at a stop is fainter.
            paint={{ 'icon-opacity': ['case', ['==', ['get', 'parado'], 1], 0.65, 1] }}
          />
          <Layer
            key="autocarros-icon"
            id="autocarros-icon"
            type="symbol"
            layout={{
              'icon-image': ['concat', 'vehicle-live-', ['get', 'op']],
              'icon-size': VEHICLE_SIZE,
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
            }}
          />
          {labelsReady ? (
            <Layer
              key="autocarros-label"
              id="autocarros-label"
              type="symbol"
              // Carris de Lisboa's number comes from its stored timetable;
              // without it, no empty pill.
              filter={['!=', ['get', 'linha'], '']}
              minzoom={VEHICLE_PILLS_MIN_ZOOM}
              layout={{
                'icon-image': [
                  'case',
                  ['!=', ['get', 'cor'], ''],
                  'vehicle-pill-sdf',
                  ['concat', 'vehicle-pill-', ['get', 'op']],
                ],
                // Under the drop: 16 of its radius, 5 of gap, half the pill —
                // in icon pixels, so it shrinks with the drop.
                'icon-offset': [0, 29],
                'icon-size': VEHICLE_SIZE,
                'text-field': ['get', 'linha'],
                'text-font': ['Noto Sans Medium'],
                // In ems, so the offset follows the size.
                'text-size': VEHICLE_TEXT_SIZE,
                'text-offset': [0, 2.9],
                // Close in, every bus keeps its number, overlapping or not: a
                // bus without its number is one nobody can tell apart. Further
                // out a number that would land on another is left out
                // (author's photo, 20 November 2026: piles of "742 742" and
                // "1715 1714" over Belém); the open bus's goes first.
                'icon-allow-overlap': ['step', ['zoom'], false, VEHICLE_PILLS_OVERLAP_ZOOM, true],
                'icon-ignore-placement': ['step', ['zoom'], false, VEHICLE_PILLS_OVERLAP_ZOOM, true],
                'text-allow-overlap': ['step', ['zoom'], false, VEHICLE_PILLS_OVERLAP_ZOOM, true],
                'text-ignore-placement': ['step', ['zoom'], false, VEHICLE_PILLS_OVERLAP_ZOOM, true],
                'symbol-sort-key': ['case', ['==', ['get', 'aberto'], 1], 0, 1],
              }}
              paint={{
                // The line's own: its colour, a white edge, its text colour.
                'icon-color': ['case', ['!=', ['get', 'cor'], ''], ['get', 'cor'], '#000000'],
                'icon-halo-color': '#FFFFFF',
                'icon-halo-width': 1.5,
                // Otherwise dark on Carris Metropolitana's yellow, white on the rest.
                'text-color': [
                  'case',
                  ['!=', ['get', 'corTexto'], ''],
                  ['get', 'corTexto'],
                  ['==', ['get', 'op'], 'cm'],
                  '#1F1F1F',
                  '#FFFFFF',
                ],
                'icon-opacity': ['case', ['==', ['get', 'parado'], 1], 0.65, 1],
              }}
            />
          ) : null}
        </GeoJSONSource>
      ) : null}

      {/*
        The speed cameras. After the route and before the businesses, so they sit
        over the line and under the pins that get tapped.
      */}
      {cameras.length > 0 ? (
        <GeoJSONSource
          id="cameras"
          data={camerasJson}
        >
          <Layer
            key="cameras-circle"
            id="cameras-circle"
            type="circle"
            paint={{
              'circle-radius': 7,
              'circle-color': theme.danger,
              'circle-stroke-width': 2.5,
              'circle-stroke-color': theme.poiOutline,
            }}
          />
          {labelsReady ? (
            <Layer
              key="cameras-label"
              id="cameras-label"
              type="symbol"
              minzoom={13}
              layout={{
                'text-field': ['get', 'limite'],
                'text-font': ['Noto Sans Medium'],
                'text-size': 11,
                'text-offset': [0, 1.3],
                'text-anchor': 'top',
                'text-allow-overlap': false,
              }}
              paint={{
                'text-color': theme.text,
                'text-halo-color': theme.surface,
                'text-halo-width': 1.5,
              }}
            />
          ) : null}
        </GeoJSONSource>
      ) : null}

      {tilePois ? (
        <VectorSource
          id="ofm-pois"
          url={OPENFREEMAP_TILEJSON}
          attribution={OPENFREEMAP_ATTRIBUTION}
          onPress={(event) => {
            event.stopPropagation?.();
            const feature = event.nativeEvent.features[0];
            const props = (feature?.properties ?? {}) as Record<string, unknown>;
            const geometry = feature?.geometry;
            if (typeof props.name !== 'string' || !geometry || geometry.type !== 'Point') {
              return;
            }
            const [longitude, latitude] = geometry.coordinates as number[];
            const kind =
              typeof props.subclass === 'string' ? props.subclass : String(props.class ?? '');
            const name = props.name;
            const point = event.nativeEvent.point as [number, number];
            void transitAt(point).then((taken) => !taken && onTilePoiPress?.({
              // Tiles carry no OpenStreetMap id; a negative number from the
              // position keeps it apart from real ids and stable between taps.
              id: -Math.abs(Math.round(latitude * 1e5) * 100000 + Math.round(longitude * 1e5)),
              name,
              address: '',
              coordinates: { latitude, longitude },
              category: categoryLabel({ amenity: kind }),
              kindValue: kind,
            }));
          }}
        >
          {poiLayers('ofm-pois', {
            icon: TILE_POI_ICON,
            colour: TILE_POI_COLOUR,
            priority: TILE_POI_PRIORITY,
            labelMinZoom: 16,
            sourceLayer: 'poi',
            minzoom: MAP_PINS_MIN_ZOOM,
            filter: TILE_POI_FILTER,
          })}
        </VectorSource>
      ) : null}

      {places.length > 0 ? (
        <GeoJSONSource
          id="places"
          data={placesJson}
          onPress={(event) => {
            // Without this the tap also reaches the map: with the measuring tape
            // on, tapping a business opened its card **and** left a measuring
            // point on top of the pin.
            event.stopPropagation?.();
            const feature = event.nativeEvent.features[0];
            const placeId = feature?.properties?.placeId;
            if (typeof placeId === 'number') {
              const point = event.nativeEvent.point as [number, number];
              void transitAt(point).then((taken) => !taken && onPlacePress(placeId));
            }
          }}
        >
          {poiLayers('places', {
            icon: ['get', 'icon'],
            colour: ['get', 'cor'],
            priority: ['get', 'prio'],
            labelMinZoom: 15,
          })}
        </GeoJSONSource>
      ) : null}

      {/*
        The routes not chosen, faded and under the chosen one.

        Drawn first on purpose: in MapLibre the order layers are added is the
        order they stack, and the chosen route has to be on top to tell which it
        is.
      */}
      {alternativeRoutes.map((alt, i) =>
        alt.coordinates.length >= 2 ? (
          <GeoJSONSource
            key={`alt-${i}`}
            id={`rota-alternativa-${i}`}
            data={alternativesJson[i]}
            onPress={(event) => {
              // As with the stops: the tap must not reach the map.
              event.stopPropagation?.();
              onAlternativePress?.(alt);
            }}
          >
            {/*
              A wide, nearly invisible line under the faded one: five pixels
              are too thin to hit with a finger.
            */}
            <Layer
              key={`rota-alternativa-${i}-hit`}
              id={`rota-alternativa-${i}-hit`}
              type="line"
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{
                'line-color': theme.textMuted,
                'line-width': 26,
                'line-opacity': 0.01,
              }}
            />
            <Layer
              key={`rota-alternativa-${i}-line`}
              id={`rota-alternativa-${i}-line`}
              type="line"
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{
                'line-color': theme.textMuted,
                'line-width': 5,
                'line-opacity': 0.4,
              }}
            />
          </GeoJSONSource>
        ) : null,
      )}

      {/*
        The route goes in two separate sources — what is behind and what is left
        — not in one with a filter telling them apart.

        **The reason is a fault already caught:** with both lines in the same
        source, at the start of navigation the first had no points yet, and a
        line without points is not valid GeoJSON. MapLibre threw away the whole
        source and the route **vanished entirely** from the map, with no error
        at all. Hence the two length checks below: a line needs two points to
        exist.
      */}
      {andadoLine.length >= 2 ? (
        <GeoJSONSource
          id="route-done"
          data={doneJson}
        >
          <Layer
            key="route-done-line"
            id="route-done-line"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{
              'line-color': theme.textMuted,
              'line-width': 5,
              'line-opacity': 0.35,
              'line-dasharray': [1, 1.6],
            }}
          />
        </GeoJSONSource>
      ) : null}

      {faltaLine.length >= 2 ? (
        <GeoJSONSource
          id="route"
          data={leftJson}
        >
          <Layer
            key="route-line"
            id="route-line"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': theme.accent, 'line-width': 5, 'line-opacity': 0.85 }}
          />
        </GeoJSONSource>
      ) : null}

      {/*
        The route's stops, numbered in the order they are passed.
      */}
      {waypoints.length > 0 ? (
        <GeoJSONSource
          id="paragens-percurso"
          data={{
            type: 'FeatureCollection',
            features: waypoints.map((w, i) => ({
              type: 'Feature',
              properties: { ordem: String(i + 1) },
              geometry: { type: 'Point', coordinates: [w.longitude, w.latitude] },
            })),
          }}
        >
          <Layer
            key="paragens-percurso-circle"
            id="paragens-percurso-circle"
            type="circle"
            paint={{
              'circle-radius': 10,
              'circle-color': theme.poi,
              'circle-stroke-width': 2.5,
              'circle-stroke-color': theme.poiOutline,
            }}
          />
          {labelsReady ? (
            <Layer
              key="paragens-percurso-label"
              id="paragens-percurso-label"
              type="symbol"
              layout={{
                'text-field': ['get', 'ordem'],
                'text-font': ['Noto Sans Medium'],
                'text-size': 12,
                'text-allow-overlap': true,
              }}
              paint={{ 'text-color': theme.poiOutline }}
            />
          ) : null}
        </GeoJSONSource>
      ) : null}

      <Images images={POI_IMAGE_SOURCES} />

      {/*
        The pin dropped with a finger. It looks different from the destination,
        to show there is no route drawn yet.
      */}
      {droppedPin ? (
        <Marker id="dropped-pin" lngLat={[droppedPin.longitude, droppedPin.latitude]}>
          <PopIn key={`${droppedPin.latitude},${droppedPin.longitude}`}>
            <View style={[styles.droppedPin, { borderColor: theme.accent }]}>
              <View style={[styles.droppedPinCore, { backgroundColor: theme.accent }]} />
            </View>
          </PopIn>
        </Marker>
      ) : null}

      {/* The parked car; a tap opens its card. */}
      {parkedCar ? (
        <Marker id="parked-car" lngLat={[parkedCar.longitude, parkedCar.latitude]}>
          <Pressable onPress={onParkedCarPress} hitSlop={10}>
            <View style={[styles.parkedCar, { backgroundColor: theme.accent }]}>
              <MaterialCommunityIcons name="car" size={16} color="#ffffff" />
            </View>
          </Pressable>
        </Marker>
      ) : null}

      {/*
        The red teardrop pin, as in the maps everyone knows: the place whose
        card is open, or the destination. It carries the business-kind icon
        inside. The tip of the drop marks the spot — hence the `anchor` at the
        bottom.
      */}
      {pinned || destination ? (
        <Marker
          id="destination"
          lngLat={
            pinned
              ? [pinned.coordinates.longitude, pinned.coordinates.latitude]
              : [destination!.longitude, destination!.latitude]
          }
          anchor="bottom"
        >
          <DroppingPin
            key={
              pinned
                ? `${pinned.coordinates.latitude},${pinned.coordinates.longitude}`
                : `${destination!.latitude},${destination!.longitude}`
            }
            shadowColor={theme.pinOutline}
          >
            <View style={styles.pin}>
              <View
                style={[
                  styles.pinDrop,
                  { backgroundColor: theme.pin, borderColor: theme.pinOutline },
                ]}
              />
              <View style={styles.pinGlyph}>
                {/* The place's own icon (a pump, a fork, a pill), not its
                    family's: a fuel station showed an office block (author's
                    photo, 2 December 2026). It pops in once the pin has landed. */}
                <PopIn delay={PIN_GLYPH_DELAY_MS} key={pinGlyphName}>
                  <MaterialCommunityIcons
                    name={pinGlyphName as never}
                    size={pinned && pinGlyphName !== 'circle' ? 16 : 9}
                    color={theme.pinOutline}
                  />
                </PopIn>
              </View>
            </View>
          </DroppingPin>
        </Marker>
      ) : null}
    </Map>
    {/* Top-left under the category chips, only while zooming (`ScaleBar`). */}
    {scaleTop !== null ? <ScaleBar ref={scaleRef} top={scaleTop} left={18} /> : null}
    </>
  );
}

/** How far above its spot the red pin starts falling from, in points. */
/** A point as GeoJSON wants it: longitude first. */
function lonLat(p: Coordinates): [number, number] {
  return [p.longitude, p.latitude];
}

/** A line as GeoJSON text, for a `GeoJSONSource` (see the sources' note). */
function lineJson(coordinates: [number, number][]): string {
  return JSON.stringify({
    type: 'Feature',
    properties: {},
    geometry: { type: 'LineString', coordinates },
  });
}

/** How long a bus takes to slide to its new position. */
const GLIDE_MS = 1200;
/** Frames per second of the slide: plenty for a dot, light on the JS thread. */
const GLIDE_FRAME_MS = 66;
/** A jump longer than this is not slid (a bus seen again far away, a wrong fix). */
const GLIDE_MAX_M = 800;
/** Above this many buses moving at once, they jump: each frame rewrites the source. */
const GLIDE_MAX_BUSES = 400;

/**
 * The buses as drawn: each new list slides every bus from where it was drawn
 * to its new place over `GLIDE_MS`, as in Maps or Moovit, instead of jumping
 * at each refresh (author, 19 November 2026). The selected bus's panel still
 * reads the real list; only the drawing glides.
 */
function useGlidingVehicles(
  vehicles: LiveVehicle[],
  viewRef: { current: Bounds | null },
): LiveVehicle[] {
  const [drawn, setDrawn] = useState(vehicles);
  const drawnRef = useRef(vehicles);
  drawnRef.current = drawn;

  useEffect(() => {
    const from = new globalThis.Map<string, Coordinates>(drawnRef.current.map((v) => [v.id, v.coordinates]));
    // Only those on screen (with a margin) slide: the list is the whole fleet,
    // ~950 buses by day, and counted whole it was always over the cap — no
    // bus ever slid in the daytime (code review, 19 November 2026).
    const view = viewRef.current;
    const margin = view ? Math.max(view.north - view.south, view.east - view.west) * 0.25 : 0;
    const onScreen = (at: Coordinates) =>
      !view ||
      (at.latitude >= view.south - margin &&
        at.latitude <= view.north + margin &&
        at.longitude >= view.west - margin &&
        at.longitude <= view.east + margin);
    const moves = vehicles.map((v) => {
      const start = from.get(v.id);
      if (!start || !onScreen(v.coordinates)) {
        return null;
      }
      const d = distanceMeters(start, v.coordinates);
      return d > 2 && d < GLIDE_MAX_M ? start : null;
    });
    const moving = moves.filter(Boolean).length;
    if (moving === 0 || moving > GLIDE_MAX_BUSES) {
      setDrawn(vehicles);
      return;
    }
    const began = Date.now();
    const frame = () => {
      const t = Math.min(1, (Date.now() - began) / GLIDE_MS);
      // Ease out: quick to leave, gentle to arrive.
      const k = 1 - (1 - t) * (1 - t);
      setDrawn(
        t >= 1
          ? vehicles
          : vehicles.map((v, i) => {
              const a = moves[i];
              return a
                ? {
                    ...v,
                    coordinates: {
                      latitude: a.latitude + (v.coordinates.latitude - a.latitude) * k,
                      longitude: a.longitude + (v.coordinates.longitude - a.longitude) * k,
                    },
                  }
                : v;
            }),
      );
      return t >= 1;
    };
    frame();
    const timer = setInterval(() => {
      if (frame()) {
        clearInterval(timer);
      }
    }, GLIDE_FRAME_MS);
    return () => clearInterval(timer);
  }, [vehicles]);

  return drawn;
}

/** A list of points as GeoJSON text, each with its properties. */
function pointsJson<T>(
  items: readonly T[],
  describe: (item: T) => {
    at: Coordinates;
    properties: Record<string, string | number>;
    id?: string | number;
  },
): string {
  return JSON.stringify({
    type: 'FeatureCollection',
    features: items.map((item) => {
      const { at, properties, id } = describe(item);
      return {
        type: 'Feature',
        ...(id !== undefined ? { id } : {}),
        properties,
        geometry: { type: 'Point', coordinates: lonLat(at) },
      };
    }),
  });
}

const PIN_FALL = 26;

/**
 * The red pin falls into place with a little bounce, and its shadow on the
 * ground grows as it lands — as in the maps everyone knows (author's request:
 * "animations on the pin appearing, to look better"). It runs again whenever
 * the pin moves to another place (the caller keys it by the coordinates).
 *
 * The box is taller than the pin by `PIN_FALL`, so the falling pin is never
 * outside its own view (Android may clip a marker's children), and the tip
 * still ends at the bottom, where `anchor="bottom"` puts the spot.
 * Native driver: the map's JavaScript can be busy right then.
 */
function DroppingPin({ children, shadowColor }: { children: ReactNode; shadowColor: string }) {
  const fall = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(fall, {
      toValue: 1,
      friction: 5,
      tension: 90,
      useNativeDriver: true,
    }).start();
  }, [fall]);
  return (
    <View style={styles.pinBox}>
      <Animated.View
        style={[
          styles.pinShadow,
          {
            backgroundColor: shadowColor,
            opacity: fall.interpolate({
              inputRange: [0, 1],
              outputRange: [0, 0.25],
              extrapolate: 'clamp',
            }),
            transform: [
              { scaleX: fall.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) },
            ],
          },
        ]}
      />
      <Animated.View
        style={{
          opacity: fall.interpolate({
            inputRange: [0, 0.3],
            outputRange: [0, 1],
            extrapolate: 'clamp',
          }),
          transform: [
            { translateY: fall.interpolate({ inputRange: [0, 1], outputRange: [-PIN_FALL, 0] }) },
          ],
        }}
      >
        {children}
      </Animated.View>
    </View>
  );
}

/** A quick pop for the long-press pin: from small to its size, with a hint of overshoot. */
function PopIn({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  const pop = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(pop, {
      toValue: 1,
      delay,
      duration: 260,
      easing: Easing.out(Easing.back(2)),
      useNativeDriver: true,
    }).start();
  }, [pop]);
  return (
    <Animated.View style={{ opacity: pop, transform: [{ scale: pop }] }}>{children}</Animated.View>
  );
}

const styles = StyleSheet.create({
  map: {
    flex: 1,
  },
  // The rotated drop has its tip 38 points from the top; the box ends right
  // after, so `anchor="bottom"` puts the tip on the spot.
  pin: {
    width: 34,
    height: 39,
    alignItems: 'center',
  },
  pinBox: {
    width: 34,
    height: 39 + PIN_FALL,
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  pinShadow: {
    position: 'absolute',
    bottom: -2,
    width: 14,
    height: 5,
    borderRadius: 7,
  },
  // A square with three rounded corners, rotated 45°: the classic drop.
  pinDrop: {
    position: 'absolute',
    top: 2,
    width: 30,
    height: 30,
    borderTopLeftRadius: 15,
    borderTopRightRadius: 15,
    borderBottomLeftRadius: 15,
    borderBottomRightRadius: 2,
    borderWidth: 2,
    transform: [{ rotate: '45deg' }],
    elevation: 1,
  },
  pinGlyph: {
    position: 'absolute',
    top: 2,
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  parkedCar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    borderColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  droppedPin: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 3,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  droppedPinCore: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
});

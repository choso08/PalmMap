import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Alert,
  AppState,
  BackHandler,
  type LayoutChangeEvent,
  Linking,
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  Platform,
  ToastAndroid,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  SafeAreaProvider,
  useSafeAreaInsets,
  type EdgeInsets,
} from 'react-native-safe-area-context';

import { CategoryBar } from './src/components/CategoryBar';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { SpeedBadge } from './src/components/SpeedBadge';
import { UpdateSplash } from './src/components/UpdateSplash';
import { WebNotice } from './src/components/WebNotice';
import {
  checkForUpdate,
  updateInFlight,
  forgetInstallAttempt,
  unfinishedInstall,
  dropInstalledUpdates,
  type UpdateInfo,
} from './src/services/update';
import { guarded, installCrashHandler } from './src/services/crash';
import { keepBackupUpToDate, offerRestoreOnFirstStart } from './src/services/backup';
import { listenForUpdateNotice } from './src/services/updateNotice';

/** When a new version was last looked for. See the effect that uses it. */
const UPDATE_CHECK_KEY = 'palmmap.ultimaProcuraDeVersao';

/** The gap between the category chips and the scale bar under them (`ScaleBar`). */
const SCALE_BAR_GAP = 10;
/** Where the scale goes before the chips have been measured: under the safe area. */
const SCALE_BAR_TOP_GUESS = 136;

/**
 * The version that was dismissed, so the notice does not come back.
 *
 * The **number** of the postponed build is stored, not a yes-or-no: the notice
 * goes quiet for that version and speaks again when the next one comes out,
 * which is the behaviour wanted. A notice that reappears at every start stops
 * being read after two days — the same lesson as the camera warnings.
 */
const UPDATE_DISMISSED_KEY = 'palmmap.versaoAdiada';
import { MapView, type MapViewRef } from './src/components/MapView';
import { NavigationPanel } from './src/components/NavigationPanel';
import { PlaceSheet } from './src/components/PlaceSheet';
import { StreetViewSheet } from './src/components/StreetViewSheet';
import { MapContextMenu, type MapMenuAction } from './src/components/MapContextMenu';
import { KeyboardHelp } from './src/components/KeyboardHelp';
import { pictureById, pictureNear, type StreetPicture } from './src/services/streetView';
import { hasMapillary } from './src/services/mapillary';
import { keepAccountKeys, readTransfer } from './src/services/accountKeys';
import { RoutePanel } from './src/components/RoutePanel';
import { SearchBar } from './src/components/SearchBar';
import { SettingsSheet } from './src/components/SettingsSheet';
import { DraggableSheet } from './src/components/DraggableSheet';
import { Reveal } from './src/components/Reveal';
import { MeasureSheet, type MeasureMode } from './src/components/MeasureSheet';
import { BottomTabs, TAB_BAR_HEIGHT, type Tab } from './src/components/BottomTabs';
import { DirectionsSheet } from './src/components/DirectionsSheet';
import { LayersSheet } from './src/components/LayersSheet';
import { SavedSheet } from './src/components/SavedSheet';
import { StepsList } from './src/components/StepsList';
import { TransitSheet } from './src/components/TransitSheet';
import { VehicleSheet } from './src/components/VehicleSheet';
import {
  ANNOUNCE_AT_METERS,
  ARRIVAL_METERS,
  BATTERY_SAVER_INTERVAL_MS,
  BATTERY_SAVER_MIN_METERS,
  CAMERA_WARN_METERS,
  CATEGORY_MIN_ZOOM,
  DOUBLE_TAP_MS,
  PIN_DOUBLE_TAP_MS,
  KEEP_AWAKE_TAG,
  LIMITS_REFETCH_M,
  LIMITS_RETRY_MS,
  LIMIT_WARNING_EVERY_MS,
  SPEED_OVER_LIMIT_KMH,
  THEN_MAX_METERS,
  MAP_PINS_DEBOUNCE_MS,
  VEHICLES_MIN_ZOOM,
  VEHICLES_EVERY_MS,
  VEHICLES_IDLE_EVERY_MS,
  VEHICLES_IDLE_MS,
  VEHICLES_WATCHING_MS,
  STOPS_MAP_MIN_ZOOM,
  MAP_PINS_MIN_ZOOM,
  OFF_ROUTE_METERS,
  DRIVING_GPS_INTERVAL_MS,
  DRIVING_LINGER_MS,
  DRIVING_SPEED_MS,
  DRIVING_STOP_MS,
  OFF_ROUTE_STRIKES,
  PACE_MIN_METERS,
  PACE_MIN_MS,
  UPDATE_CHECK_INTERVAL_MS,
  PARKED_WALK_MIN_M,
  PARKED_WALK_MAX_M,
  CAR_REACHED_M,
  WALK_DETOUR,
  WALK_SPEED_MS,
  ON_WEB,
} from './src/services/config';
import { forgetParkedCar, parkCar, parkedCarNow, useParkedCar } from './src/services/parkedCar';
import { rainAround, type RainAt } from './src/services/weather';
import { loadTripHabits, recordTrip, suggestTrip, type TripSuggestion } from './src/services/tripHabits';
import { syncLearning, takePending } from './src/services/movementLearning';
import { mark, note, timed } from './src/services/perfLog';
import {
  homeWorkNow,
  kindColour,
  kindIcon,
  kindName,
  labelsNow,
  loadHomeWork,
  placeOf,
  setHomeWork,
  type HomeWorkKind,
} from './src/services/homeWork';
import { HomeWorkPicker } from './src/components/HomeWorkPicker';
import { LabelEditor, type LabelEditorTarget } from './src/components/LabelEditor';
import { LabelIcon } from './src/components/LabelIcon';
import {
  alertManeuver,
  clearApproach,
  clearNavNotices,
  prepareNavNotices,
  showInstruction,
} from './src/services/navNotice';
import { SuggestionCard } from './src/components/SuggestionCard';
import {
  cameraIcon,
  cameraLabel,
  camerasAlongRoute,
  type SpeedCamera,
} from './src/services/cameras';
import { isSamePlace, loadFavourites, saveFavourites } from './src/services/favourites';
import { forgetRecent, loadRecents, rememberRecent } from './src/services/recents';
import {
  getBestPosition,
  getCurrentPosition,
  getFreshPosition,
  getFreshPositionWithin,
  lastFixIsFresh,
  requestPermission,
  watchPosition,
  watchPositionIdle,
  NO_GPS,
} from './src/services/location';
import {
  dropCutShortFiles,
  installBundledAssets,
  installedRegions,
  type OfflineRegion,
  refreshOutdatedOnWifi,} from './src/services/offlineMap';
import { addressAt, addressOf, reverseGeocode, searchPlaces } from './src/services/nominatim';
import { parseGeoLink } from './src/utils/geoLink';
import { RouteError, getDuration, getRoutes, roadLine, routeElevation } from './src/services/osrm';
import { openStatus, parseOpeningHours } from './src/utils/openingHours';
import type { ElevationProfile } from './src/utils/elevation';
import { CLIMB_LEARN_MIN_M, NAISMITH_SECONDS_PER_M, clampClimbRate } from './src/utils/eta';
import {
  placeDetails,
  searchCategoryInBounds,
} from './src/services/overpass';
import {
  downloadFeed,
  ensureFeedsFor,
  scheduledBusStops,
} from './src/services/schedules';
import type { ScheduleFeedInfo } from './src/types/schedule';
import { ALL_BUSINESSES, localPlacesInBounds, poisRegionFor } from './src/services/localPois';
import {
  liveVehicles,
  mergeVehicles,
  nextVehiclesDelay,
  operatorOfId,
  operatorsFromKey,
  operatorsKey,
  vehicleAreas,
  type LiveVehicle,
} from './src/services/vehicles';
import { useFavouriteStops } from './src/services/favouriteStops';
import { configureTileRequests, MAP_CACHE_MB, setMapCacheSize } from './src/services/tiles';
import {
  nearbyStations,
  nearbyStops,
  stopsInBounds,
  type TransitTrip,
  type TransitStation,
  type LineJourney,
  type TransitStop,
  type VehicleTrip,
  type LineDirection,
  type TransitLineInfo,
  changesOf,
  lineDirections,
  vehicleProgress,
  vehicleTrip,
} from './src/services/transit';
import { LineSheet } from './src/components/LineSheet';
import { NearbySheet } from './src/components/NearbySheet';
import { AlertsSheet } from './src/components/AlertsSheet';
import {
  buildGuide,
  guideArrived,
  guideProgress,
  type GuideProgress,
  type TransitGuide,
} from './src/services/transitGuide';
import { guideFraction, guideHeadline } from './src/utils/guideHeadline';
import { findRideVehicle } from './src/services/guideVehicle';
import { clearTripNotice, showTripNotice, tripNoticeAvailable } from './src/services/tripNotice';
import {
  applyTransitPrefs,
  fastestTrip,
  forgetTransitPlans,
  LEAVE_NOW,
  planTransit,
  type TransitWhen,
} from './src/services/transitPlan';
import { planRefuelStops, type RefuelPreference } from './src/services/refuelStops';
import { TransitGuidePanel } from './src/components/TransitGuidePanel';
import { notifyNow, prepareTripNotices } from './src/services/arrivalReminders';
import { ConnectivityBanner } from './src/components/ConnectivityBanner';
import { arrivalPoint, findEntrances } from './src/services/entrances';
import { isOnline, useOnline } from './src/services/network';
import {
  SettingsProvider,
  isTransitMap,
  paceKeyFor,
  type PaceKey,
  osrmProfile,
  useLearnedPace,
  useEta,
  useSettings,
  useT,
  useTheme,
  type MapType,
  type TravelMode,
} from './src/settings';
import { t } from './src/i18n';
import type { Theme } from './src/theme';
import type { Bounds, Coordinates, Place, Route, RouteStep } from './src/types/geo';
import type { SearchCategory } from './src/utils/categories';
import { formatDistance, formatDistanceSpoken, formatDurationShort } from './src/utils/format';
import { clampPace, modelSeconds } from './src/utils/eta';
import { distanceAlong, distanceMeters, locateOnRoute, nearestIndex, snapToLine } from './src/utils/geometry';
import { namesArePortuguese, speak, stopSpeaking, warmUpVoice } from './src/utils/voice';
import { speedLimitsAhead, type LimitsWindow } from './src/services/speedLimits';
import { SIDE_COLUMN_PX, useWideScreen } from './src/useWideScreen';
import { useAppActive } from './src/useAppActive';

/** A background walk climbing this much (GPS altitude) teaches no flat pace. */
const BACKGROUND_FLAT_CLIMB_M = 15;

// **Before everything else.** An error while loading the modules below already
// has someone to write it down — and that is exactly where an error has no other
// way of making itself known. See `src/services/crash.ts`.
installCrashHandler();
// The copy outside the app (`services/backup.ts`): kept up to date as the app
// goes to the background, and offered back on a fresh install
// (`offerRestoreOnFirstStart`, once the screen is up).
keepBackupUpToDate();

// Identifies us to OpenStreetMap right at start-up, before any tile.
configureTileRequests();

/** Settings have to wrap everything, because the theme comes from them. */
/**
 * The parked car to start a car trip from, when the person is away from it
 * (`services/parkedCar.ts`): farther than `PARKED_WALK_MIN_M`, nearer than
 * `PARKED_WALK_MAX_M`.
 */
function carStartFor(from: Coordinates, to: Coordinates): Coordinates | null {
  const car = parkedCarNow();
  if (!car) {
    return null;
  }
  const away = distanceMeters(from, car.coordinates);
  return away > PARKED_WALK_MIN_M &&
    away < PARKED_WALK_MAX_M &&
    // Going to the car itself is not a car trip from it.
    distanceMeters(to, car.coordinates) > PARKED_WALK_MIN_M
    ? car.coordinates
    : null;
}

/**
 * A fresh position this near the last one plans transport from the last one:
 * the plan made for the mode chip is then reused, not worked out again.
 */
const SAME_START_M = 60;

/** The parked car as a place, to walk to it or open its card. */
const PARKED_PLACE_ID = -1;
function parkedPlace(car: Coordinates): Place {
  return { id: PARKED_PLACE_ID, name: t().parked.title, address: '', coordinates: car };
}

/** The walk to the car: OSRM's walking time, or the straight line when it fails. */
async function walkToCarFrom(
  from: Coordinates,
  car: Coordinates,
  isWanted: () => boolean,
): Promise<{ meters: number; seconds: number }> {
  try {
    const walk = await getDuration(from, [], car, 'walking', isWanted);
    return { meters: walk.distanceMeters, seconds: walk.durationSeconds };
  } catch {
    const meters = distanceMeters(from, car) * WALK_DETOUR;
    return { meters, seconds: meters / WALK_SPEED_MS };
  }
}

/**
 * Where the map was left, to open there next time while the GPS has not
 * answered (`lastView` on `MapView`). Written at most every few seconds.
 */
const LAST_VIEW_KEY = 'palmmap.ultimaVista';
/** The day the opening suggestion was waved away: not again that day. */
const SUGGESTION_DISMISSED_KEY = 'palmmap.sugestaoDispensada';
// Not in the first seconds: the map opens on Lisbon before the GPS or the
// stored view move it, and writing that would forget where it really was.
// Written where the map comes to rest: a second after the last move.
const VIEW_WRITE_FROM = Date.now() + 5000;
let viewTimer: ReturnType<typeof setTimeout> | null = null;
function rememberView(bounds: Bounds, zoom: number): void {
  if (Date.now() < VIEW_WRITE_FROM) {
    return;
  }
  if (viewTimer) {
    clearTimeout(viewTimer);
  }
  viewTimer = setTimeout(() => {
    viewTimer = null;
    const center = {
      latitude: (bounds.north + bounds.south) / 2,
      longitude: (bounds.east + bounds.west) / 2,
    };
    void AsyncStorage.setItem(LAST_VIEW_KEY, JSON.stringify({ center, zoom })).catch(() => undefined);
  }, 1000);
}

/** A dropped pin this close to Home, Work or a saved place is named after it. */
const PIN_SAVED_M = 40;

/**
 * Home, Work, one of the person's labels or a saved place within `radius` of
 * a point, with the name the person knows it by — the dropped pin and the
 * opening suggestion both say "Casa" or "Ginásio" rather than a road number.
 */
function savedNear(coordinates: Coordinates, radius: number, favourites: Place[]): { name: string; place: Place } | null {
  const homeWork = homeWorkNow();
  const near = (p: Place | null | undefined) => p != null && distanceMeters(p.coordinates, coordinates) <= radius;
  if (near(homeWork.home)) return { name: t().saved.home, place: homeWork.home! };
  if (near(homeWork.work)) return { name: t().saved.work, place: homeWork.work! };
  const label = labelsNow().find((l) => near(l.place));
  if (label?.place) return { name: label.name, place: label.place };
  const fav = favourites
    .filter(near)
    .sort((a, b) => distanceMeters(a.coordinates, coordinates) - distanceMeters(b.coordinates, coordinates))[0];
  return fav ? { name: fav.name, place: fav } : null;
}

/** A "leave now" transport plan older than this is redone on coming back. */
const TRANSIT_STALE_MS = 2 * 60_000;
/** A replanned option leaving within this of the one chosen is the same bus. */
const KEEP_CHOSEN_WITHIN_S = 4 * 60;

/** Arriving counts near the end only once this little of the route is left. */
const ARRIVAL_NEAR_M = 300;

/** A transport trip closes this long after arriving. */
const GUIDE_END_AFTER_MS = 4000;

/** The panels that open from the bottom, in the order they rank when opened together. */
type BottomPanel = 'measure' | 'guide' | 'route' | 'place' | 'line' | 'stop' | 'vehicle';
const PANEL_RANK: readonly BottomPanel[] = ['measure', 'guide', 'route', 'place', 'line', 'stop', 'vehicle'];

/** The restore offer waits for the screen: an alert before it has nowhere to show. */
const RESTORE_OFFER_DELAY_MS = 1500;

/**
 * A short notice at the bottom. react-native-web has no `ToastAndroid` (it is
 * undefined there, and calling it threw), and its `Alert` does nothing, so the
 * browser's own alert says it there.
 */
function showToast(text: string, long = false): void {
  if (Platform.OS === 'android') {
    ToastAndroid.show(text, long ? ToastAndroid.LONG : ToastAndroid.SHORT);
  } else if (typeof window !== 'undefined' && typeof window.alert === 'function') {
    window.alert(text);
  }
}

export default function App() {
  return (
    <SafeAreaProvider>
      {/*
        Outside everything: an error while drawing the screen shows instead of
        closing the app with no explanation. See `ErrorBoundary`.
      */}
      <ErrorBoundary>
        <SettingsProvider>
          <PalmMap />
        </SettingsProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}

function PalmMap() {
  // How long each render of this (big) component takes — see `perfLog.ts`.
  const renderStart = Date.now();
  useLayoutEffect(() => {
    note('App render', Date.now() - renderStart);
  });
  const theme = useTheme();
  const strings = useT();
  // The system margins: status bar, centre camera and navigation bar. On
  // Android they have to be asked for — the map draws under them.
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const wide = useWideScreen();
  const styles = useMemo(() => makeStyles(theme, insets, wide), [theme, insets, wide]);
  const { settings, update, loaded: settingsLoaded } = useSettings();
  /** The settings now, for callbacks made once (street view's source). */
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const { learnPace, pace: learntPace } = useLearnedPace();

  const mapRef = useRef<MapViewRef>(null);
  const [settingsVisible, setSettingsVisible] = useState(false);
  // The bottom panels' measured heights — see `raisedBottom`.
  const [panelHeights, setPanelHeights] = useState({ place: 0, route: 0, measure: 0, guide: 0, vehicle: 0, line: 0 });
  const measurePanel = useCallback(
    (which: 'place' | 'route' | 'measure' | 'guide' | 'vehicle' | 'line') => (event: LayoutChangeEvent) => {
      const height = Math.round(event.nativeEvent.layout.height);
      setPanelHeights((old) => (old[which] === height ? old : { ...old, [which]: height }));
    },
    [],
  );
  // Settings opened from the route panel's shortcut: only the navigation group.
  const [settingsNavOnly, setSettingsNavOnly] = useState(false);
  /**
   * The new version, when there is one.
   *
   * It lives here and not inside Settings because it marks the Settings button
   * with a dot — someone who never opens Settings still has to see there is
   * something new.
   */
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  /**
   * Whether the new version may download by itself: only on Wi-Fi.
   *
   * Read **once, when checking**, not on every render: changing network in the
   * middle of a download must not restart or stop it.
   */
  /** The version already dismissed. 0 when none was. */
  const [updateDismissed, setUpdateDismissed] = useState(0);
  /**
   * Opened from Android's "update downloaded" notice with the app's earlier
   * run gone (`palmmap://atualizacao`): the finished download is picked up
   * and the installer opened, nothing downloaded again (`systemDownload`
   * keeps the download's id). While the first run is still alive, its own
   * download goes on by itself and opens the installer: nothing to do then.
   */
  const [resumingUpdate, setResumingUpdate] = useState(false);
  const resumeUpdate = useCallback(() => {
    if (updateInFlight()) {
      return;
    }
    setResumingUpdate(true);
    void checkForUpdate()
      .then((found) => {
        if (found) {
          setUpdateInfo(found);
        } else {
          setResumingUpdate(false);
        }
      })
      .catch(() => setResumingUpdate(false));
  }, []);
  /** The installer was opened last time and the new version is not running. */
  const [installUnfinished, setInstallUnfinished] = useState(false);
  /** The stops and arrival times panel. */
  const [transitVisible, setTransitVisible] = useState(false);
  /** A bus tapped on the map, whose panel is open (see `shownVehicle`). */
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  /** The same, for the vehicles' timer, which must not restart with it. */
  const selectedVehicleRef = useRef<string | null>(null);
  selectedVehicleRef.current = selectedVehicleId;
  /** The "Near you" and alerts screens (Moovit-style, author's request). */
  const [nearbyVisible, setNearbyVisible] = useState(false);
  const [alertsVisible, setAlertsVisible] = useState(false);
  /** A stop opened from a list (Saved, Near you) that may be on no map list yet. */
  const [pickedStop, setPickedStop] = useState<TransitStop | null>(null);
  /** A line chosen in the search — see `handleSelectLine`. */
  const [lineShown, setLineShown] = useState<{
    line: TransitLineInfo;
    directions: LineDirection[];
    index: number;
    loading: boolean;
    error: string | null;
  } | null>(null);
  /**
   * Measuring tape: while on, each tap on the map adds a point instead of
   * showing the hint. It is the only thing that changes what a tap does, so it is
   * worth making it obvious that it is on.
   */
  const [measuring, setMeasuring] = useState(false);
  const [measurePoints, setMeasurePoints] = useState<Coordinates[]>([]);
  /**
   * Measure along a line or measure a closed shape.
   *
   * Two different things: the way from home to work does not close, and closing
   * it by itself gave a wrong number to someone who only wanted the distance.
   */
  const [measureMode, setMeasureMode] = useState<MeasureMode>('linha');
  /**
   * The stops near you, on the transport map.
   *
   * They live here and not in the panel because the pins have to show on the map
   * **just by being on the transport map** — without opening the arrivals panel
   * to see them.
   */
  const [transitStops, setTransitStops] = useState<TransitStop[]>([]);
  // Every stop in view on the transport map, so a tap on any of them opens its
  // times — see `stopsInBounds`.
  const [mapStops, setMapStops] = useState<TransitStop[]>([]);
  const [transitLoading, setTransitLoading] = useState(false);
  const [transitError, setTransitError] = useState<string | null>(null);
  /** Outside the Lisbon Metropolitan Area, where there is no open data. */
  const [transitOutside, setTransitOutside] = useState(false);
  /**
   * Train, metro, light-rail and ferry stations near you.
   *
   * They show even without timetables, because knowing there is a station there
   * is half the question — and the first step towards one day having its times.
   */
  const [transitStations, setTransitStations] = useState<TransitStation[]>([]);
  /** Stops of the timetable-only bus operators in view (`scheduledBusStops`). */
  const [scheduledStops, setScheduledStops] = useState<TransitStation[]>([]);
  /** The stations and those stops together, as the map and the panel see them. */
  const shownStations = useMemo(
    () => (scheduledStops.length > 0 ? [...transitStations, ...scheduledStops] : transitStations),
    [transitStations, scheduledStops],
  );

  /**
   * The moving buses, and whether the zoom is close enough to show them.
   *
   * The zoom lives in a `ref` (the `viewport`), which an effect cannot watch. So
   * only the **boolean** of being above the threshold is kept here: it changes
   * twice a session instead of on every drag.
   */
  const [vehicles, setVehicles] = useState<LiveVehicle[]>([]);
  const [vehicleZoomOk, setVehicleZoomOk] = useState(false);
  /** Operators whose area the view touches: `cm`, `cl`, both or neither. */
  const [vehicleOperators, setVehicleOperators] = useState('cl,cm');
  /** When the map last moved: past `VEHICLES_IDLE_MS` the buses are asked less often. */
  const lastMapMove = useRef(Date.now());
  /**
   * The middle of the map, as text and rounded to three decimals — about a
   * hundred metres.
   *
   * For the same reason as the boolean above: the `viewport` is a `ref` and an
   * effect cannot watch it. This is what makes stops and stations follow the map
   * instead of the GPS.
   */
  const [mapCentre, setMapCentre] = useState<string | null>(null);
  /** The open stop. It lives here because it opens from the list **or** the map. */
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  /** The train, metro, light-rail or boat station tapped on the map. */
  const [selectedStationId, setSelectedStationId] = useState<string | null>(null);

  const [userLocation, setUserLocation] = useState<Coordinates | null>(null);
  const [locationDenied, setLocationDenied] = useState(false);
  /**
   * The last position, outside the render cycle.
   *
   * The route reads it from here instead of depending on state. If it depended on
   * it, every GPS reading — every ten seconds — sent a new request to OSRM while
   * a destination was chosen.
   */
  const userLocationRef = useRef<Coordinates | null>(null);
  /** Becomes true on the first position. It is what unlocks the route. */
  const [hasLocation, setHasLocation] = useState(false);

  const [destination, setDestination] = useState<Place | null>(null);
  /**
   * Where the route starts, when it is not the GPS — chosen on the Directions
   * screen. `null` is "my location", which is what it always was before.
   */
  const [routeOrigin, setRouteOrigin] = useState<Place | null>(null);
  // The street one is on, for "From: My location (Rua X)" in the route panel.
  const [hereName, setHereName] = useState<string | null>(null);
  const [directionsVisible, setDirectionsVisible] = useState(false);
  const [layersVisible, setLayersVisible] = useState(false);
  const [savedVisible, setSavedVisible] = useState(false);
  /** Home or Work being set (`HomeWorkPicker`), and being placed on the map. */
  const [homeWorkFor, setHomeWorkFor] = useState<HomeWorkKind | null>(null);
  const [pinHomeWork, setPinHomeWork] = useState<HomeWorkKind | null>(null);
  /** A label being made or changed (`LabelEditor`). */
  const [labelEditor, setLabelEditor] = useState<LabelEditorTarget | null>(null);
  const [pinSaving, setPinSaving] = useState(false);
  /** Bumped when the pin mode starts or ends: a lookup finishing later saves nothing. */
  const pinSession = useRef(0);
  const [pinSessionFor, setPinSessionFor] = useState<HomeWorkKind | null>(null);
  if (pinSessionFor !== pinHomeWork) {
    pinSession.current += 1;
    setPinSessionFor(pinHomeWork);
    setPinSaving(false);
  }
  /** The search is open and covers the screen — see `SearchBar`. */
  const [searchFocused, setSearchFocused] = useState(false);
  // Once, on a fresh install: "Used PalmMap before?" — restore a copy.
  useEffect(() => {
    const timer = setTimeout(
      () => void offerRestoreOnFirstStart().catch(() => undefined),
      RESTORE_OFFER_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, []);
  /** Where the map was left last time (`rememberView`). */
  const [lastView, setLastView] = useState<{ center: Coordinates; zoom: number } | null>(null);
  useEffect(() => {
    void AsyncStorage.getItem(LAST_VIEW_KEY)
      .then((raw) => {
        const v = raw ? (JSON.parse(raw) as { center?: Coordinates; zoom?: number }) : null;
        if (
          v &&
          typeof v.center?.latitude === 'number' &&
          typeof v.center?.longitude === 'number' &&
          typeof v.zoom === 'number'
        ) {
          setLastView({ center: v.center, zoom: v.zoom });
        }
      })
      .catch(() => undefined);
  }, []);
  /** Bumped to close the search from outside (the back button). */
  const [searchBlurRequest, setSearchBlurRequest] = useState(0);
  /**
   * The search is choosing a stop on the way, not a new destination (the route
   * panel's "Add stop"). `stopSearchRequest` puts the cursor in the box.
   */
  const [choosingStop, setChoosingStop] = useState(false);
  const [stopSearchRequest, setStopSearchRequest] = useState(0);
  /** "/" on a computer's keyboard: the search takes the cursor (web). */
  const [searchFocusAsk, setSearchFocusAsk] = useState(0);
  /** The map's right-click menu (web), where it was opened; null: closed. */
  const [mapMenu, setMapMenu] = useState<{ coordinates: Coordinates; x: number; y: number } | null>(null);
  /** The keyboard shortcuts list (web, "?"). */
  const [keysHelpVisible, setKeysHelpVisible] = useState(false);
  // Closing the search without choosing gives up on the stop. The search hands
  // a choice over (`onSelect`, which reads `choosingStop` from its render)
  // right after saying it closed, so resetting here loses nothing.
  const handleSearchFocusChange = useCallback((focused: boolean) => {
    setSearchFocused(focused);
    if (!focused) {
      setChoosingStop(false);
    }
  }, []);
  /**
   * The category chips' bottom edge on screen, measured: the scale bar hangs
   * under it. A larger font or display size makes the top column taller.
   */
  const [chipsBottom, setChipsBottom] = useState<number | null>(null);
  /**
   * Stops along the way, in the order they are passed.
   *
   * "Go by the pharmacy and then home" — the destination is still the
   * destination; these are the points the route has to go through before it.
   */
  const [waypoints, setWaypoints] = useState<Place[]>([]);
  /**
   * The routes the service returned, and which one is chosen.
   *
   * OSRM can give two or three different routes to the same destination. The
   * first is the one it considers best, but the driver knows which they prefer —
   * so they are all kept and drawn.
   */
  const [routeOptions, setRouteOptions] = useState<Route[]>([]);
  const [routeIndex, setRouteIndex] = useState(0);
  const route = routeOptions[routeIndex] ?? null;

  /*
    Stops for fuel or charging on a drive longer than the car's range
    (`refuelStops.ts`; the car's fuel and range in Settings). How full the
    tank is and the choice live per destination; the stops become waypoints.
  */
  const [tankLevel, setTankLevel] = useState(1);
  const [refuelPref, setRefuelPref] = useState<RefuelPreference>('cheapest');
  const [refuelBusy, setRefuelBusy] = useState(false);
  const [refuelNote, setRefuelNote] = useState<string | null>(null);
  const refuelFor = useRef<Place | null>(null);
  if (refuelFor.current !== destination) {
    refuelFor.current = destination;
    if (tankLevel !== 1) setTankLevel(1);
    if (refuelNote) setRefuelNote(null);
  }
  // Stops the planner added carry `refuelStop` (`refuelStops.ts`); a fuel
  // station the person added by hand is not one of them.
  const refuelAdded = waypoints.some((w) => w.refuelStop === true);
  const refuelNeeded =
    settings.carFuel !== 'none' &&
    settings.travelMode === 'driving' &&
    route != null &&
    !refuelAdded &&
    route.distanceMeters > Math.max(0, tankLevel - 0.2) * settings.carRangeKm * 1000;
  const handlePlanRefuel = useCallback(() => {
    const fuel = settings.carFuel;
    if (!route || fuel === 'none' || refuelBusy) {
      return;
    }
    setRefuelBusy(true);
    setRefuelNote(null);
    const forDestination = destination;
    planRefuelStops(route, fuel, settings.carRangeKm, tankLevel, refuelPref)
      .then((plan) => {
        if (refuelFor.current !== forDestination) {
          return;
        }
        if (plan.stops.length === 0) {
          setRefuelNote(plan.short ? t().route.refuelShort : t().route.refuelNone);
          return;
        }
        // Into the waypoints in the order they come along this route, with the
        // person's own stops.
        setWaypoints((current) => {
          const all = [...current.filter((w) => !plan.stops.some((p) => isSamePlace(p, w))), ...plan.stops];
          return all
            .map((w) => ({ w, i: nearestIndex(route.coordinates, w.coordinates) }))
            .sort((a, b) => a.i - b.i)
            .map((x) => x.w);
        });
        setRefuelNote(plan.short ? t().route.refuelShort : null);
      })
      .catch(() => {
        if (refuelFor.current === forDestination) {
          setRefuelNote(t().route.refuelFailed);
        }
      })
      .finally(() => setRefuelBusy(false));
  }, [route, settings.carFuel, settings.carRangeKm, tankLevel, refuelPref, refuelBusy, destination]);

  const setRoute = useCallback((novo: Route | null) => {
    setRouteOptions(novo ? [novo] : []);
    setRouteIndex(0);
  }, []);
  /**
   * Bus trips, when the chosen mode is public transport.
   *
   * Kept apart from `routeOptions` on purpose: a bus trip is not a route drawn on
   * the map, it is a list of times. Mixing them would force everything that
   * reads the route to tell the two apart.
   */
  const [plannedTrips, setTransitTrips] = useState<TransitTrip[] | null>(null);
  /**
   * The chosen option, stamped with the preferences it was chosen under: a
   * new order makes it 0 in the same render. Reset in an effect it was one
   * render late, and that render previewed (and asked OSRM walks for) a trip
   * nobody chose.
   */
  const transitPrefsKey = `${settings.transitSort}|${settings.transitAvoid.join(',')}`;
  const [chosenTrip, setChosenTrip] = useState({ key: transitPrefsKey, index: 0 });
  const transitTripIndex = chosenTrip.key === transitPrefsKey ? chosenTrip.index : 0;
  const setTransitTripIndex = useCallback(
    (index: number) => setChosenTrip({ key: transitPrefsKey, index }),
    [transitPrefsKey],
  );
  /** Leave now, depart at, arrive by — reset to now with each new destination. */
  const [transitWhen, setTransitWhen] = useState<TransitWhen>(LEAVE_NOW);
  // The plan as the person prefers it (`applyTransitPrefs`): a preference
  // reorders what was planned, it asks nothing again.
  const shownTransit = useMemo(
    () =>
      plannedTrips
        ? applyTransitPrefs(
            plannedTrips,
            settings.transitSort,
            settings.transitAvoid,
            transitWhen.kind === 'arrive',
          )
        : null,
    [plannedTrips, settings.transitSort, settings.transitAvoid, transitWhen.kind],
  );
  const transitTrips = shownTransit?.trips ?? null;
  /**
   * The option chosen, and for which destination: a plan made again for the
   * same destination (coming back to the app, the refresh button, the network
   * coming back) keeps that bus chosen when the new plan still has it, instead
   * of falling back to the first — author's report, 24 November 2026: a trip
   * looked at ahead of time came back offering the bus ten minutes later.
   */
  const chosenTripRef = useRef<{ destination: Place | null; trip: TransitTrip | null }>({
    destination: null,
    trip: null,
  });
  chosenTripRef.current = {
    destination,
    trip: transitTrips?.[transitTripIndex] ?? null,
  };
  const keepChosen = useRef<TransitTrip | null>(null);
  useEffect(() => {
    const kept = keepChosen.current;
    if (!kept || !transitTrips) {
      return;
    }
    keepChosen.current = null;
    // The same vehicles, leaving within a few minutes of before: a live
    // estimate moves, and the same bus is the same bus.
    const lines = (trip: TransitTrip) =>
      [trip.line, trip.headsign, ...changesOf(trip).map((c) => `${c.line}>${c.headsign}`)].join('|');
    const wanted = lines(kept);
    let best = -1;
    let bestGap = KEEP_CHOSEN_WITHIN_S + 1;
    transitTrips.forEach((trip, i) => {
      const gap = Math.abs(trip.departsAt - kept.departsAt);
      if (lines(trip) === wanted && gap < bestGap) {
        best = i;
        bestGap = gap;
      }
    });
    if (best > 0) {
      setTransitTripIndex(best);
    }
  }, [transitTrips, setTransitTripIndex]);
  /**
   * Bumped to plan the transport trip again from scratch (the refresh button,
   * or coming back to a stale "leave now" plan). `transitPlannedAt` says when
   * the shown plan was made.
   */
  const [transitRefresh, setTransitRefresh] = useState(0);
  /** The bus timetable offered when a plan found nothing (`TransitPlan.offerFeed`). */
  const [busTimetableOffer, setBusTimetableOffer] = useState<ScheduleFeedInfo | null>(null);
  const [busTimetableBusy, setBusTimetableBusy] = useState(false);
  const transitPlannedAt = useRef(0);
  useEffect(() => {
    setTransitWhen(LEAVE_NOW);
  }, [destination]);

  /*
    The web version opened from another device's key code (a QR scanned with
    an iPhone's camera): the keys after `#chaves=` are offered, then the
    fragment is taken out of the address so a reload asks nothing again.
  */
  useEffect(() => {
    if (!ON_WEB || typeof window === 'undefined' || !window.location.hash.includes('chaves=')) {
      return;
    }
    const given = readTransfer(window.location.hash);
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    if (given && window.confirm(t().settings.transferAsk(Object.keys(given).length))) {
      void keepAccountKeys(given).catch(() => undefined);
    }
  }, []);

  // A tap on "update downloaded — Install" opens the installer (`updateNotice.ts`).
  useEffect(() => listenForUpdateNotice(), []);

  /**
   * A public transport trip being followed step by step, as Maps does after
   * "Start" (author's request, November 2026). `guiding` is on from the tap;
   * `guide` arrives once the walks and the rides' stops are known.
   */
  const [guiding, setGuiding] = useState(false);
  /** `guiding` for timers that outlive a render (the live buses' pace). */
  const guidingRef = useRef(false);
  guidingRef.current = guiding;
  /**
   * The trip goes on while the person is back on the plain map, with the
   * search and the tabs, as Maps allows (author's request, 23 November 2026).
   * A pill under the search bar brings the trip's panel back.
   */
  const [guideMinimised, setGuideMinimised] = useState(false);
  /** The destination the trip was started for: choosing another ends the trip. */
  const guideDestination = useRef<Place | null>(null);
  const [guide, setGuide] = useState<TransitGuide | null>(null);
  const [guideStep, setGuideStep] = useState<GuideProgress>({ leg: 0, stop: 0 });
  const guideStepRef = useRef(guideStep);
  guideStepRef.current = guideStep;
  /** The last reading's place along the ride (`GuideProgress.along`), see the GPS watcher. */
  const guideAlong = useRef<{ along?: number; alongLeg?: number }>({});
  const guideRef = useRef<TransitGuide | null>(null);
  guideRef.current = guide;
  /** What the voice already said on this trip, so nothing is said twice. */
  const guideSaid = useRef(new Set<string>());
  /**
   * The chosen transport option drawn on the directions map before starting,
   * as Maps does (author's request): the walks, and the bus along its real
   * way. Built with the same `buildGuide` as the trip, and handed to it on
   * Start.
   */
  const [previewGuide, setPreviewGuide] = useState<TransitGuide | null>(null);
  const shownGuide = guide ?? previewGuide;
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [stepsVisible, setStepsVisible] = useState(false);

  const [category, setCategory] = useState<SearchCategory | null>(null);
  /** Businesses from the chosen category (buttons) or the visible map area. */
  const [places, setPlaces] = useState<Place[]>([]);
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(null);
  /** Point dropped on the map with a long press, with no route drawn yet. */
  const [droppedPin, setDroppedPin] = useState<Coordinates | null>(null);

  /** Saved places, read from the phone at start-up. */
  const [favourites, setFavourites] = useState<Place[]>([]);
  const favouritesRef = useRef(favourites);
  favouritesRef.current = favourites;
  /** Recent destinations, so the same address does not have to be typed again. */
  const [recents, setRecents] = useState<Place[]>([]);

  /** Speed cameras on the route, in the order they are passed. */
  const [cameras, setCameras] = useState<SpeedCamera[]>([]);
  /** The camera being warned about right now, if any. */
  const [cameraAhead, setCameraAhead] = useState<{
    camera: SpeedCamera;
    meters: number;
  } | null>(null);
  /** Cameras already announced, so the same one is not repeated on every GPS reading. */
  const warnedCameras = useRef(new Set<number>());

  /**
   * True when the next manoeuvre is still far and the GPS can be read less often.
   *
   * Changing this resubscribes the GPS, so it must not flip back and forth: the
   * two distances are different on purpose, so it does not switch on and off
   * right at the threshold.
   */
  const [slowGps, setSlowGps] = useState(false);

  /**
   * The camera moves with the person, outside navigation. Turned on with a
   * double tap on the GPS button and off by dragging the map — see
   * `handleLocatePress`.
   */
  const [followUser, setFollowUser] = useState(false);
  /**
   * Following held back until a fresh fix arrives (author's report, November
   * 2026: after switching apps and turning following on, the map went to an
   * old position first and only then to the right one). The camera's own
   * following uses the native location layer, whose first answer on coming
   * back is Android's last known position — wherever the person was before.
   * So the camera is let go, taken to a fresh fix of ours, and only then tied
   * to the position again. A ref too: letting go reports "following
   * dropped", which must not switch the button off.
   */
  const [followHold, setFollowHold] = useState(false);
  const followHoldRef = useRef(false);
  const followUserRef = useRef(followUser);
  followUserRef.current = followUser;
  const holdToken = useRef(0);
  const releaseFollowHold = useCallback(() => {
    holdToken.current += 1;
    followHoldRef.current = false;
    setFollowHold(false);
  }, []);
  const holdFollowUntilFresh = useCallback(() => {
    const token = ++holdToken.current;
    followHoldRef.current = true;
    setFollowHold(true);
    // With a deadline: indoors or underground a reading may never come, and
    // the camera would never follow (review, November 2026).
    void getFreshPositionWithin().then((position) => {
      if (token !== holdToken.current) {
        return;
      }
      // Only if following is still wanted: in the meantime the person may have
      // turned it off or chosen a destination.
      if (position && followUserRef.current) {
        userLocationRef.current = position;
        setUserLocation(position);
        mapRef.current?.recenter(position);
      }
      // A beat for the native layer to take the same fix before following.
      setTimeout(
        () => {
          if (token === holdToken.current) {
            followHoldRef.current = false;
            setFollowHold(false);
          }
        },
        position ? 700 : 0,
      );
    });
  }, []);
  /** When the GPS button was last tapped, to recognise a double tap. */
  const lastLocateTap = useRef(0);

  /** Navigation running: follows the position and announces the manoeuvres. */
  const [navigating, setNavigating] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [nextStep, setNextStep] = useState<RouteStep | null>(null);
  /**
   * Metres still to walk to the parked car on a car trip that starts there;
   * `null` once reached or when there is no walk. See `Route.walkToCar`.
   */
  const [walkingToCar, setWalkingToCar] = useState<number | null>(null);
  const carReached = useRef(false);
  const parkedCar = useParkedCar();
  /** The manoeuvre after the next one, shown as "Then" when the two are close. */
  const [thenStep, setThenStep] = useState<RouteStep | null>(null);
  /** The camera has let go of the car during navigation (dragged, or overview). */
  const [navCameraFree, setNavCameraFree] = useState(false);
  const [distanceToStep, setDistanceToStep] = useState(0);
  const [remaining, setRemaining] = useState({ meters: 0, seconds: 0 });
  /**
   * The speed, in km/h. `null` while the GPS cannot tell it.
   *
   * It comes free inside the navigation readings, so there is no extra
   * subscription here — see `watchPosition`.
   */
  const [speedKmh, setSpeedKmh] = useState<number | null>(null);
  /** The speed limit of the road being driven, in km/h, during navigation. */
  const [roadLimit, setRoadLimit] = useState<number | null>(null);
  /** When the over-the-limit warning was last spoken, so it does not nag. */
  const lastLimitWarning = useRef(0);
  /** The speed-limit window for the route being driven — see `speedLimitsAhead`. */
  const limitsRef = useRef<{ route: Route; win: LimitsWindow } | null>(null);
  const limitsBusy = useRef(false);
  const limitsFailedAt = useRef(0);
  /**
   * Moving fast enough for this to be a car.
   *
   * It is what turns on the speedometer outside navigation and speeds up the GPS
   * readings. On foot or standing still it is off, and the GPS goes back to its
   * usual slow pace — that is what stops this feature costing battery to someone
   * who does not use it.
   */
  const [drivingGps, setDrivingGps] = useState(false);
  /** When car speed was last seen. See `DRIVING_LINGER_MS`. */
  const lastDrivingAt = useRef(0);
  /**
   * This trip's pace: how many times longer it is really taking than the route
   * predicted. `null` until enough has been travelled for it to mean anything —
   * see `PACE_MIN_MS`.
   */
  const [livePace, setLivePace] = useState<number | null>(null);
  /**
   * Where the pace started being counted: the time, the distance already done
   * and what the route predicted up to there.
   *
   * Reset on every recalculation, because the new route has another total
   * distance and the "how far have I gone" sums would stop adding up.
   */
  const paceStart = useRef<{
    atMs: number;
    coveredMeters: number;
    assumedSeconds: number;
  } | null>(null);
  /**
   * The measured pace and the travel mode it was measured in, to be stored when
   * the trip ends.
   *
   * In a `ref` and with the mode inside on purpose: the one storing it is the
   * effect that sees navigation end, and that one cannot depend on the settings
   * without running again on every change to them.
   */
  const paceToLearn = useRef<{ key: PaceKey; factor: number } | null>(null);
  /**
   * The person's own climbing pace on foot, measured on a hilly walk: seconds
   * per metre climbed beyond the flat pace (`walking-climb`). The walk's
   * height profile and the flat pace already learnt come in through refs,
   * since the tracking callback lives in an effect.
   */
  const climbToLearn = useRef<number | null>(null);
  const routeProfileRef = useRef<ElevationProfile | null>(null);
  const learntPaceRef = useRef(learntPace);
  learntPaceRef.current = learntPace;
  /** How far along the route the person is. The map fades what is behind. */
  const [progressIndex, setProgressIndex] = useState(0);
  /** How many readings in a row have been off the route. */
  const offRouteStrikes = useRef(0);
  /** Manoeuvres already announced, so the same one is not repeated endlessly. */
  const announced = useRef(new Set<string>());
  const [placesError, setPlacesError] = useState<string | null>(null);
  // "Waiting for GPS" goes away by itself once a position arrives (author's
  // screenshot, 2 December 2026: it stayed with the blue dot already there).
  useEffect(() => {
    if (userLocation) {
      setPlacesError((shown) => (shown === t().errors.locationUnavailable ? null : shown));
    }
  }, [userLocation]);

  /**
   * Shows the hint on how to drop a point, for a few seconds.
   *
   * It only appears when the person taps the map and nothing happens — which is
   * exactly when it helps to know the press has to be long. Always on screen it
   * only covered the map for those who already know.
   */
  const [hintVisible, setHintVisible] = useState(false);
  /*
    Street view (Panoramax): turned on in the layers sheet, for this session
    only — the orange coverage over the map changes what a tap does, and
    finding it still on the next day would be a surprise. A tap on the map
    then opens the nearest picture (`pictureNear`), or says there is none.
  */
  const [streetViewOn, setStreetViewOn] = useState(false);
  const streetViewRef = useRef(false);
  streetViewRef.current = streetViewOn;
  const [streetPicture, setStreetPicture] = useState<StreetPicture | null>(null);
  const streetAsk = useRef(0);
  /**
   * A point on the map as a place to go to or from: a saved place's name
   * within `PIN_SAVED_M`, else its street and number (at most 4 s waiting for
   * the address, then the coordinates) — never "Point on the map" when an
   * address can be had, and never the business there (`addressOf`).
   */
  const namedPoint = useCallback(async (coordinates: Coordinates): Promise<Place> => {
    const saved = savedNear(coordinates, PIN_SAVED_M, favouritesRef.current);
    const place: Place = {
      id: -Date.now(),
      name: saved?.name ?? t().search.mapPoint,
      address:
        saved?.place.address ||
        `${coordinates.latitude.toFixed(5)}, ${coordinates.longitude.toFixed(5)}`,
      coordinates,
    };
    if (saved) {
      return place;
    }
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000));
    const found = await Promise.race([reverseGeocode(coordinates).catch(() => null), timeout]);
    if (!found) {
      return place;
    }
    const { title, rest } = addressOf(found);
    return { ...place, name: title || place.name, address: rest || place.address };
  }, []);

  const showStreetPicture = useCallback((asked: Promise<StreetPicture | null>) => {
    const token = ++streetAsk.current;
    asked
      .then((picture) => {
        if (token !== streetAsk.current) {
          return;
        }
        if (picture) {
          setStreetPicture(picture);
        } else {
          showToast(hasMapillary() ? t().streetView.noneWithMapillary : t().streetView.none);
        }
      })
      .catch(() => {
        if (token === streetAsk.current) {
          showToast(t().streetView.failed);
        }
      });
  }, []);
  const handleStreetViewAt = useCallback(
    (at: Coordinates) => {
      // The tape wins: a tap on an orange line while measuring adds a point,
      // as a tap anywhere else does.
      if (measuringRef.current) {
        setMeasurePoints((atuais) => [...atuais, at]);
        return;
      }
      showStreetPicture(pictureNear(at, undefined, settingsRef.current.streetViewSource));
    },
    [showStreetPicture],
  );
  const hintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);


  /**
   * The stops nearby, whenever the transport map is on.
   *
   * **Near the middle of the map, not near the GPS.** This was tied to the
   * phone's position, the same fault the category buttons had already had:
   * dragging the map to another town brought no stops from there, and whoever
   * opened the panel before the GPS answered — indoors, for example — saw
   * nothing at all, neither stops nor times. What is in view rules; the position
   * is the fallback for when there has been no map yet.
   *
   * **It depends on the rounded coordinates, not on the position object.** The
   * GPS returns a new object every ten seconds, and depending on it made this run
   * again on every reading — the list reordered under the finger and the map pins
   * were redrawn with nothing changed. Rounded to three decimals is about a
   * hundred metres, the scale at which the answer really changes.
   */
  const perto =
    mapCentre ??
    (userLocation
      ? `${userLocation.latitude.toFixed(3)},${userLocation.longitude.toFixed(3)}`
      : null);

  /**
   * "Near you" is near the map's middle, like every other list of stops
   * ("A 'near you' list follows the map, not the GPS — learnt twice", in
   * CLAUDE.md): the map opens on the person, so it is near them until they
   * drag it elsewhere. The GPS only before the map has said where it is.
   * Rounded to about 100 m, so the list is not asked again on every move.
   */
  const nearbyKey =
    mapCentre ??
    (userLocation
      ? `${userLocation.latitude.toFixed(3)},${userLocation.longitude.toFixed(3)}`
      : null);
  const nearbyOrigin = useMemo<Coordinates | null>(() => {
    if (!nearbyKey) {
      return null;
    }
    const [latitude, longitude] = nearbyKey.split(',').map(Number);
    return { latitude, longitude };
  }, [nearbyKey]);

  useEffect(() => {
    if (!isTransitMap(settings.mapType) || !perto) {
      setTransitStops([]);
      setTransitStations([]);
      return;
    }

    const [lat, lon] = perto.split(',').map(Number);
    let cancelled = false;

    setTransitLoading(true);
    void (async () => {
      try {
        // The stations come together with the stops: four short lists, kept in
        // memory after the first request.
        const [encontradas, estacoes] = await Promise.all([
          nearbyStops({ latitude: lat, longitude: lon }),
          nearbyStations({ latitude: lat, longitude: lon }).catch(() => []),
        ]);
        if (cancelled) {
          return;
        }
        setTransitStations(estacoes);
        // The three states are always reset, not only when something fails: without
        // that, opening the panel outside Lisbon and then entering the area left the
        // "no timetables" notice on top of a full list.
        setTransitOutside(encontradas === null);
        setTransitStops(encontradas ?? []);
        setTransitError(null);
      } catch (error) {
        if (!cancelled) {
          setTransitStops([]);
          setTransitOutside(false);
          setTransitError(
            error instanceof Error ? error.message : t().transit.stopsFailed,
          );
        }
      } finally {
        if (!cancelled) {
          setTransitLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [settings.mapType, perto]);

  /**
   * The moving buses, on the transport map.
   *
   * **Three brakes, and none is decoration.** The answer is the whole fleet,
   * 1.1 MB each time, because the service has no filter by area or line. So it is
   * only asked for when actually looking at transport (`mapType`), with the map
   * zoomed in enough to tell buses apart (`vehicleZoomOk`), and with the setting
   * on.
   *
   * A failure here is not worth a message: the buses from last time stay and the
   * next update tries again. This is extra information on the map, not the map.
   */
  const appActive = useAppActive();
  /** The blue dot's watch asked for the permission once (start-up); after, it only checks. */
  const idleWatchAsked = useRef(false);

  /**
   * Learning from the person's movements (`movementLearning.ts`, off by
   * default): the background task is started or stopped on screen — Android
   * only starts a foreground service from there — and paused while navigating
   * or on a transport trip, which have their own. What it learnt in the
   * meantime is applied here: paces through `learnPace` (only with pace
   * learning on), and trips ending at a named place feed the opening
   * suggestion.
   */
  const refreshTransit = useCallback(() => {
    forgetTransitPlans();
    setTransitRefresh((n) => n + 1);
  }, []);
  /**
   * A "leave now" transport plan left open goes stale: the buses in it leave.
   * Coming back to the app with one older than `TRANSIT_STALE_MS`, it is
   * planned again by itself; the button does it any time.
   */
  useEffect(() => {
    if (
      appActive &&
      settings.travelMode === 'transit' &&
      destination &&
      !navigating &&
      guide === null &&
      transitWhen.kind === 'now' &&
      transitPlannedAt.current > 0 &&
      Date.now() - transitPlannedAt.current > TRANSIT_STALE_MS
    ) {
      mark('transit: replan on return');
      refreshTransit();
    }
  }, [appActive]); // eslint-disable-line react-hooks/exhaustive-deps

  const learningPaused = navigating || guide !== null;
  useEffect(() => {
    // Not before the stored settings are read: on the defaults, learning was
    // stopped and its trip under way deleted at every start.
    if (!appActive || !settingsLoaded) {
      return;
    }
    void syncLearning(settings.learnFromMovements, learningPaused);
    if (!settings.learnFromMovements) {
      return;
    }
    void takePending().then(({ paces, trips }) => {
      if (settings.paceLearning) {
        for (const observation of paces) {
          if (observation.key === 'walking') {
            // A walk with a climb taught the flat pace hills it does not
            // have: the arrival time adds the climb on top (Naismith, or the
            // learnt climbing pace). Only flat walks teach the flat pace,
            // as in navigation.
            if ((observation.climb ?? 0) < BACKGROUND_FLAT_CLIMB_M) {
              learnPace('walking', observation.factor);
            }
          } else {
            // The bike type chosen in the app: the background cannot tell a
            // BTT ride from a road one, and the old shared key is only read
            // as a fallback.
            learnPace(paceKeyFor('cycling', settings.bikeType), observation.factor);
          }
        }
      }
      const homeWork = homeWorkNow();
      const named = [homeWork.home, homeWork.work, ...labelsNow().map((l) => l.place), ...favouritesRef.current];
      for (const trip of trips) {
        const place = named.find(
          (p): p is Place => p != null && distanceMeters(p.coordinates, trip.to) <= PIN_SAVED_M * 3,
        );
        if (place) {
          recordTrip(trip.from, place, trip.at);
        }
      }
    });
  }, [
    appActive,
    settingsLoaded,
    settings.learnFromMovements,
    settings.paceLearning,
    settings.bikeType,
    learningPaused,
    learnPace,
  ]);
  /** Brings the next live-bus ask to the pace that applies now (see the loop). */
  const vehiclesKick = useRef<() => void>(() => undefined);
  // A bus's panel opening, or a trip starting: the watching pace from now.
  useEffect(() => {
    if (selectedVehicleId || guiding) {
      vehiclesKick.current();
    }
  }, [selectedVehicleId, guiding]);
  /** A full-screen sheet hides the map: nothing on it needs refreshing. */
  const mapCovered =
    settingsVisible || nearbyVisible || alertsVisible || savedVisible || directionsVisible || stepsVisible;
  /** Whether the Internet is reachable — see `services/network.ts`. */
  const online = useOnline();
  useEffect(() => {
    // Offline, live positions cannot come: the buses go, rather than standing
    // frozen where they were (author's request).
    // A bus's panel open keeps its bus coming, zoomed out or panned away from
    // its operator's area too: the panel said "position from 40 s ago" while
    // a newer one waited, and only its refresh button asked (author's report,
    // December 2026).
    const watching = selectedVehicleId !== null;
    if (
      !isTransitMap(settings.mapType) ||
      !settings.showVehicles ||
      !online ||
      (!watching && (!vehicleZoomOk || vehicleOperators === ''))
    ) {
      setVehicles([]);
      return;
    }
    // In the background the buses stay as they were and nothing is asked; back
    // on screen this runs again and asks at once. The same under a screen that
    // hides the whole map (Settings, Saved, Transit, alerts, Directions,
    // steps): ~150 KB a time for buses nobody can see.
    if (!appActive || mapCovered) {
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // The view's operators, and always the open bus's own; zoomed out past
    // where buses are drawn, only the open bus's (the others would be ~100 KB
    // a time for nothing on screen).
    const whichNow = () => {
      const open = selectedVehicleRef.current;
      const view = vehicleZoomOk ? operatorsFromKey(vehicleOperators) : {};
      return open ? { ...view, [operatorOfId(open)]: true } : view;
    };

    // Automatic (`VEHICLES_EVERY_MS`): faster while one bus is being watched.
    const every = () =>
      selectedVehicleRef.current || guidingRef.current ? VEHICLES_WATCHING_MS : VEHICLES_EVERY_MS;
    let nextDelay = every();
    let lastAsk = 0;
    let asking = false;
    const carregar = async () => {
      asking = true;
      lastAsk = Date.now();
      try {
        const which = whichNow();
        const lista = await liveVehicles(which);
        if (!cancelled) {
          // A bus that missed this list stays a while (`mergeVehicles`).
          setVehicles((before) => mergeVehicles(before, lista, which));
          nextDelay = nextVehiclesDelay(lista, every());
        }
      } catch {
        // See above: without new positions, the old ones stay — and the next
        // ask comes at the chosen interval, not at a quick retry left from
        // the last answer (which repeated every 3 s while the service failed).
        nextDelay = every();
      }
      asking = false;
      if (cancelled) {
        return;
      }
      // A map left untouched for `VEHICLES_IDLE_MS` — the phone on the table —
      // is refreshed less often; a touch on the map, or a bus's panel open,
      // brings the normal pace back at the next ask.
      const idle =
        Date.now() - lastMapMove.current > VEHICLES_IDLE_MS &&
        !selectedVehicleRef.current &&
        !guidingRef.current;
      // The interval, or a quick retry when nothing came newer
      // (`nextVehiclesDelay`).
      timer = setTimeout(
        () => void carregar(),
        idle ? Math.max(nextDelay, VEHICLES_IDLE_EVERY_MS) : nextDelay,
      );
    };

    // **Someone looks again** (author's report, December 2026: a newer position
    // was there, and only the panel's refresh brought it): the wait chosen at
    // the last ask — 45 s with the map left still — went on after a bus's
    // panel opened, a trip began or the map was touched. Now each of those
    // brings the next ask to the pace that applies now, counted from the last.
    vehiclesKick.current = () => {
      if (cancelled || asking) {
        return;
      }
      const due = Math.max(0, lastAsk + every() - Date.now());
      if (timer) {
        clearTimeout(timer);
      }
      timer = setTimeout(() => void carregar(), due);
    };

    void carregar();

    return () => {
      cancelled = true;
      vehiclesKick.current = () => undefined;
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [
    settings.mapType,
    settings.showVehicles,
    vehicleZoomOk,
    appActive,
    online,
    mapCovered,
    vehicleOperators,
    // Only whether one is open: the loop restarts on opening and closing,
    // not for each bus tapped (the kick and `whichNow` cover a change).
    selectedVehicleId !== null,
  ]);

  /** Visible area of the map, updated when the map stops moving. */
  const viewport = useRef<{ bounds: Bounds; zoom: number } | null>(null);
  const stopsRequest = useRef(0);
  /** Whether a downloaded country's business file covers the view. */
  const [localPoisHere, setLocalPoisHere] = useState(false);
  const pinsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Identifies the latest request, to ignore late answers. */
  const latestPlaces = useRef(0);
  /** Country maps stored, so the map can work without a network. */
  const [offlineRegions, setOfflineRegions] = useState<OfflineRegion[]>([]);
  /** Becomes true once the map's fonts are in place. */
  const [labelsReady, setLabelsReady] = useState(false);

  // The map cache: fixed, no longer a setting (author's request, November
  // 2026 — the country maps are the offline answer). It stays on because
  // OpenStreetMap's tile policy asks clients to keep what they fetched rather
  // than ask for it again; see `MAP_CACHE_MB`.
  useEffect(() => {
    setMapCacheSize(MAP_CACHE_MB);
  }, []);

  // Saved places, read once at start-up.
  useEffect(() => {
    void loadFavourites().then(setFavourites);
    void loadRecents().then(setRecents);
  }, []);

  // The fonts have to be placed in the app's folder before the map looks for
  // them. It only does anything on the first start. If it fails, only the
  // offline map is lost, so start-up is not interrupted for it.
  useEffect(() => {
    void installBundledAssets()
      .then(() => setLabelsReady(true))
      .catch(() => undefined)
      .then(() => {
        // Maps and business files cut short by 7.0.61's download (see
        // `dropCutShortFiles`) go before anything opens them.
        dropCutShortFiles();
        dropInstalledUpdates();
        setOfflineRegions(installedRegions());
      });
  }, []);

  /**
   * Refreshes the country maps that have a newer version, at start-up.
   *
   * **Only on Wi-Fi.** A country is hundreds of megabytes — mainland Portugal is
   * 325 MB — and downloading that by itself over someone's mobile data was
   * spending their allowance without asking. On Wi-Fi it costs nothing and is
   * what is wanted: the map keeps up to date without anyone thinking about it.
   *
   * Off Wi-Fi nothing happens here, and the maps screen marks them as outdated
   * for whoever wants to refresh them by hand.
   *
   * Silent from end to end: someone who did not ask for this does not need to
   * see a spinner or an error. See `refreshOutdatedOnWifi`.
   */
  useEffect(() => {
    void refreshOutdatedOnWifi(settings.mapsOnMobileData).then((renovados) => {
      if (renovados > 0) {
        // The map in use may have been replaced underfoot.
        setOfflineRegions(installedRegions());
      }
    });
  }, [settings.mapsOnMobileData]);

  const toggleFavourite = useCallback((place: Place) => {
    setFavourites((current) => {
      const already = current.some((saved) => isSamePlace(saved, place));
      const next = already
        ? current.filter((saved) => !isSamePlace(saved, place))
        : [place, ...current];
      void saveFavourites(next);
      return next;
    });
  }, []);

  const isFavourite = useCallback(
    (place: Place | null) =>
      place ? favourites.some((saved) => isSamePlace(saved, place)) : false,
    [favourites],
  );

  /**
   * Looks for a new version when the app opens, and on Wi-Fi downloads it by
   * itself.
   *
   * **The date of the last check is stored**, not just kept in memory: without
   * that, opening and closing the app six times in a row was six requests.
   * GitHub's API counts 60 an hour **per IP address**, shared with everything on
   * the same network. The brake is a quarter of an hour — see
   * `UPDATE_CHECK_INTERVAL_MS`.
   *
   * **Nothing downloads without a tap, not even on Wi-Fi** (the author's
   * request, November 2026: "I'd rather be the one to click"). It used to start
   * by itself on Wi-Fi; now the notice always waits for the button.
   *
   * A failure here must not put any error on screen: someone who asked for
   * nothing does not need to know a silent check could not reach the Internet.
   * Whoever wants an answer presses the button in Settings, and there sees the
   * error.
   */
  useEffect(() => {
    void (async () => {
      try {
        setUpdateDismissed(Number(await AsyncStorage.getItem(UPDATE_DISMISSED_KEY)) || 0);

        // An install that was opened and did not finish comes before everything,
        // with no request to GitHub: the version is known and the APK is usually
        // still in the cache. See `unfinishedInstall`.
        const pendente = await unfinishedInstall();
        if (pendente) {
          setInstallUnfinished(true);
          setUpdateInfo(pendente);
          return;
        }

        const ultima = Number(await AsyncStorage.getItem(UPDATE_CHECK_KEY)) || 0;
        if (Date.now() - ultima < UPDATE_CHECK_INTERVAL_MS) {
          return;
        }
        // Marked **before** asking. If the network is down, what is not wanted is to
        // try again at every start for the whole day.
        await AsyncStorage.setItem(UPDATE_CHECK_KEY, String(Date.now()));

        setUpdateInfo(await checkForUpdate());
      } catch {
        // Silent, on purpose — see the note above.
      }
    })();
  }, []);

  // Current position, asked once at start-up.
  useEffect(() => {
    void (async () => {
      // **"No position" is not "no permission".** The two used to go together:
      // any missing position counted as a refusal, and the app hid the right
      // notice and the GPS button. But the GPS fails for many reasons other than
      // the person saying no — indoors, with no sky in view, or simply not having
      // answered yet. The refusal is asked of whoever knows.
      const autorizada = await requestPermission();
      setLocationDenied(!autorizada);

      const position = await getCurrentPosition();
      userLocationRef.current = position;
      setUserLocation(position);
      setHasLocation(position !== null);
    })();
  }, []);

  /**
   * When coming back from the background, fetch the position again.
   *
   * **With the app off screen, Android cuts the GPS readings** — the trade-off of
   * asking for the permission "while in use" only, and what is wanted. But
   * someone who moved meanwhile came back with the position from before, and
   * nothing on screen said it no longer held.
   *
   * A new reading is asked for here, without waiting for the tracking one: that
   * comes every ten seconds and only after the person moves fifty metres, which
   * left a wide window in which centring the map went to the wrong place.
   *
   * Not needed while navigating: then it reads every second, and Android resumes
   * that as soon as the app comes back.
   */
  useEffect(() => {
    if (navigating) {
      return;
    }

    const subscription = AppState.addEventListener('change', (estado) => {
      if (estado !== 'active') {
        return;
      }
      if (followUserRef.current) {
        holdFollowUntilFresh();
        return;
      }
      void getFreshPosition().then((posicao) => {
        if (posicao) {
          userLocationRef.current = posicao;
          setUserLocation(posicao);
        }
      });
    });

    return () => subscription.remove();
  }, [navigating, holdFollowUntilFresh]);

  /**
   * Outside navigation, keep following the position slowly, so the blue dot
   * keeps up with someone walking instead of staying where it was at opening.
   * While navigating it is off, because then the navigation engine follows the
   * GPS and having both on was spending battery twice.
   *
   * **In a car, the pace goes up.** Every ten seconds is plenty for a blue dot
   * and not nearly enough for a speedometer: at 90 km/h, ten seconds is two
   * hundred and fifty metres, and the number shown was from a block ago. Above
   * `DRIVING_SPEED_MS` it reads every two seconds, with `distanceInterval` at
   * zero — otherwise braking from 90 to zero never covers the fifty metres that
   * would unlock the next reading, and the speedometer stuck at 90 with the car
   * standing still.
   */
  useEffect(() => {
    // Only with the app on screen. Android used to cut it in the background
    // by itself; once "Allow all the time" is granted (for learning) it no
    // longer does, and the blue dot's GPS went on in the background — after
    // learning was turned off too (author's photo of the system's notice,
    // 1 December 2026). Coming back asks a fresh reading anyway.
    if (!appActive) {
      // Nothing comes in the background now: a speed from before leaving
      // would stay on the speedometer, and the 2 s pace, until a reading.
      setDrivingGps(false);
      setSpeedKmh(null);
      return;
    }
    if (navigating || guiding) {
      return;
    }
    const ask = !idleWatchAsked.current;
    idleWatchAsked.current = true;

    let stop: (() => void) | null = null;
    let cancelled = false;

    void watchPositionIdle(
      // For the same reason as navigation tracking: the native side calls this,
      // and an error here closed the app without a trace.
      guarded((position: Coordinates, speedMs: number | null) => {
        userLocationRef.current = position;
        setUserLocation(position);
        setHasLocation(true);
        setLocationDenied(false);

        // **The number is the GPS's, untouched.** The receiver measures speed by
        // the Doppler effect and it is the one that knows; the app only converts
        // metres per second to km/h. When Android cannot tell the speed, the
        // speedometer disappears — that is not touching up the number, it is having
        // no number at all.
        setSpeedKmh(speedMs === null ? null : Math.round(speedMs * 3.6));

        // **Quick in, slow out.** One reading above the threshold turns it on; to
        // turn it off it has to be slow for more than `DRIVING_LINGER_MS`. Without
        // that wait the speedometer vanished at every traffic light and came back
        // when pulling away — and a speedometer shows zero when stopped, it does
        // not hide.
        if (speedMs !== null) {
          if (speedMs >= DRIVING_SPEED_MS) {
            lastDrivingAt.current = Date.now();
            setDrivingGps(true);
          } else if (
            speedMs < DRIVING_STOP_MS &&
            Date.now() - lastDrivingAt.current > DRIVING_LINGER_MS
          ) {
            setDrivingGps(false);
          }
        }
      }),
      drivingGps ? DRIVING_GPS_INTERVAL_MS : 10000,
      drivingGps ? 0 : 50,
      ask,
    ).then((fn) => {
      if (cancelled) {
        fn();
      } else {
        stop = fn;
      }
    });

    return () => {
      cancelled = true;
      stop?.();
    };
  }, [navigating, guiding, drivingGps, appActive]);

  /**
   * Following a transport trip: the GPS every two seconds (through the same
   * foreground service as navigation, so the "get off at the next stop"
   * warning still comes with the phone in a pocket), moving the steps on.
   */
  useEffect(() => {
    if (!guiding) {
      return;
    }
    let stop: (() => void) | null = null;
    let cancelled = false;
    void watchPosition(
      guarded((position: Coordinates) => {
        userLocationRef.current = position;
        setUserLocation(position);
        setHasLocation(true);
        const current = guideRef.current;
        if (current) {
          // The place along the line is kept apart (`guideAlong`): it changes at
          // every reading, while the step shown only when a stop or leg is
          // passed — kept in the state, it was thrown away with the
          // unchanged step, and a ride never moved on.
          const before = { ...guideStepRef.current, ...guideAlong.current };
          const next = guideProgress(current, before, position);
          guideAlong.current = { along: next.along, alongLeg: next.alongLeg };
          if (next.leg !== before.leg || next.stop !== before.stop) {
            const step = { leg: next.leg, stop: next.stop };
            guideStepRef.current = step;
            setGuideStep(step);
          }
        }
      }),
      2000,
    ).then((fn) => {
      if (cancelled) {
        fn();
      } else {
        stop = fn;
      }
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [guiding]);

  const guideDone = useMemo(
    () => (guide ? guideArrived(guide, guideStep, userLocation) : false),
    [guide, guideStep, userLocation],
  );

  /**
   * The bus of the ride one is on, or about to take, live on the map — on any
   * map type, not only the transport ones (author's request, 23 November
   * 2026): `findRideVehicle`, asked every `VEHICLES_EVERY_MS`
   * while the app is on screen. Gone after the last ride.
   */
  const [guideBus, setGuideBus] = useState<LiveVehicle | null>(null);
  const guideBusId = useRef<string | null>(null);
  const guideRideIndex = useMemo(() => {
    if (!guide || guideDone) {
      return -1;
    }
    for (let k = guideStep.leg; k < guide.legs.length; k += 1) {
      if (guide.legs[k].type === 'ride') {
        return k;
      }
    }
    return -1;
  }, [guide, guideStep.leg, guideDone]);
  const guideOnBoard = guideRideIndex === guideStep.leg && guideStep.stop > 0;
  useEffect(() => {
    const leg = guide && guideRideIndex >= 0 ? guide.legs[guideRideIndex] : null;
    if (!leg || leg.type !== 'ride' || !leg.ride || !appActive || !online) {
      if (!leg || leg.type !== 'ride') {
        guideBusId.current = null;
        setGuideBus(null);
      }
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const ask = async () => {
      try {
        const bus = await findRideVehicle(
          leg,
          guideOnBoard,
          userLocationRef.current,
          guideBusId.current,
        );
        if (!cancelled) {
          guideBusId.current = bus?.id ?? null;
          setGuideBus(bus);
        }
      } catch {
        // No live answer this time: the last bus stays until the next ask.
      }
      if (!cancelled) {
        timer = setTimeout(() => void ask(), VEHICLES_EVERY_MS);
      }
    };
    void ask();
    return () => {
      cancelled = true;
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [guide, guideRideIndex, guideOnBoard, appActive, online]);
  /** The map's buses: the transport map's list, plus the trip's own bus on any map. */
  const mapVehicles = useMemo(() => {
    if (!guiding || !guideBus) {
      return vehicles;
    }
    const listed = vehicles.findIndex((v) => v.id === guideBus.id);
    if (listed < 0) {
      return [...vehicles, guideBus];
    }
    if (vehicles[listed].reportedAt >= guideBus.reportedAt) {
      return vehicles;
    }
    const out = vehicles.slice();
    out[listed] = guideBus;
    return out;
  }, [vehicles, guideBus, guiding]);

  /**
   * What the voice says along a transport trip, once each: the walk on
   * starting it, the line to take, "get off at the next stop" one stop before,
   * and the arrival.
   */
  useEffect(() => {
    if (!guide || !settings.voiceGuidance) {
      return;
    }
    const say = (key: string, text: string) => {
      if (!guideSaid.current.has(key)) {
        guideSaid.current.add(key);
        speak(text);
      }
    };
    const g = t().guide;
    if (guideDone) {
      say('chegada', t().navigation.arrived);
      return;
    }
    const step = guide.legs[guideStep.leg];
    if (!step) {
      return;
    }
    if (step.type === 'walk') {
      say(
        `ape-${guideStep.leg}`,
        step.toName ? g.walkVoice(step.toName) : g.walkDestinationVoice,
      );
      return;
    }
    const d = new Date(step.departsAt * 1000);
    const hora = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
    say(`apanhar-${guideStep.leg}`, g.boardVoice(step.line, step.headsign, hora));
    const last = step.stops.length - 1;
    if (guideStep.stop > 0 && last - guideStep.stop === 1) {
      say(`sair-${guideStep.leg}`, g.getOffNextVoice(step.stops[last].name));
    }
  }, [guide, guideStep, guideDone, settings.voiceGuidance]);

  /**
   * "Get off at the next stop" as a notification too, voice on or off: with
   * the phone in a pocket and the sound down, the voice is not heard (author's
   * request, November 2026). Once per ride.
   */
  const guideNotified = useRef(new Set<string>());
  useEffect(() => {
    if (!guide) {
      guideNotified.current.clear();
      return;
    }
    const step = guide.legs[guideStep.leg];
    if (!step || step.type === 'walk' || guideDone) {
      return;
    }
    const last = step.stops.length - 1;
    const key = `sair-${guideStep.leg}`;
    if (guideStep.stop > 0 && last - guideStep.stop === 1 && !guideNotified.current.has(key)) {
      guideNotified.current.add(key);
      if (!settings.notifyGetOff) {
        return;
      }
      void notifyNow(t().transit.getOffTitle, t().guide.getOffNextVoice(step.stops[last].name));
    }
  }, [guide, guideStep, guideDone, settings.notifyGetOff]);

  const previewTrip =
    !guiding && settings.travelMode === 'transit' && destination
      ? transitTrips?.[transitTripIndex] ?? null
      : null;
  useEffect(() => {
    setPreviewGuide(null);
    const origem = routeOrigin?.coordinates ?? userLocationRef.current;
    if (!previewTrip || !destination || !origem) {
      return;
    }
    let cancelled = false;
    void arrivalPoint(destination, previewTrip.to.coordinates)
      .then((alvo) => buildGuide(previewTrip, origem, alvo))
      .then((built) => {
        if (!cancelled) {
          setPreviewGuide(built);
        }
      });
    return () => {
      cancelled = true;
    };
    // The trip object is the key: a new plan or another option is a new one.
  }, [previewTrip, destination, routeOrigin]);

  // A place's doors are looked up as soon as its card opens, so that pressing
  // Directions finds them already known (`entrances.ts`).
  useEffect(() => {
    if (selectedPlace && selectedPlace.id >= 0) {
      void findEntrances(selectedPlace.coordinates);
    }
  }, [selectedPlace]);

  const handleStartTransit = useCallback(() => {
    const trip = transitTrips?.[transitTripIndex];
    const origem = userLocationRef.current ?? routeOrigin?.coordinates;
    if (!trip || !destination || !origem) {
      return;
    }
    if (settings.suggestOnOpen) {
      recordTrip(origem, destination);
    }
    warmUpVoice();
    // Asked now, on the tap: "get off at the next stop" is also a notification.
    void prepareTripNotices();
    guideSaid.current.clear();
    guideAlong.current = {};
    guideDestination.current = destination;
    setGuideMinimised(false);
    setGuideStep({ leg: 0, stop: 0 });
    setSelectedPlace(null);
    setFollowUser(true);
    // The preview already built, when it is this trip from where one is.
    const ready =
      previewGuide && previewGuide.trip === trip && !routeOrigin ? previewGuide : null;
    setGuide(ready);
    setGuiding(true);
    if (ready) {
      return;
    }
    void arrivalPoint(destination, trip.to.coordinates)
      .then((alvo) => buildGuide(trip, origem, alvo))
      .then((built) => {
        // Ended while the steps were being prepared: nothing to show.
        setGuide((before) => (before === null ? built : before));
      });
  }, [transitTrips, transitTripIndex, routeOrigin, destination, previewGuide]);

  /** The speaker button while navigating or on a transport trip. */
  const toggleVoice = useCallback(() => {
    if (settings.voiceGuidance) {
      stopSpeaking();
    }
    update('voiceGuidance', !settings.voiceGuidance);
  }, [settings.voiceGuidance, update]);

  const handleEndTransit = useCallback(() => {
    setGuiding(false);
    setGuide(null);
    setGuideMinimised(false);
    stopSpeaking();
  }, []);

  // Another destination chosen from the plain map while the trip was
  // minimised (search, a place's card, Directions): that trip is over, and the
  // new one is planned as usual.
  useEffect(() => {
    if (guiding && destination !== guideDestination.current) {
      handleEndTransit();
    }
  }, [guiding, destination, handleEndTransit]);

  /*
    Arriving ends a transport trip too, as navigation does (author's report,
    November 2026: "I reach the destination and it does not end"): a few
    seconds for "you have arrived" to be said and seen, then the trip closes
    and the destination's card opens.
  */
  useEffect(() => {
    if (!guiding || !guideDone) {
      return;
    }
    const arrivedAt = destination;
    const timer = setTimeout(() => {
      setGuiding(false);
      setGuide(null);
      setGuideMinimised(false);
      guideDestination.current = null;
      setDestination(null);
      setRouteOrigin(null);
      setWaypoints([]);
      if (arrivedAt) {
        setSelectedPlace(arrivedAt);
      }
    }, GUIDE_END_AFTER_MS);
    return () => clearTimeout(timer);
  }, [guiding, guideDone, destination]);

  /** A route asked and not answered yet (see the chip times). */
  const routePending = useRef(false);
  // Calculates the route when there is an origin and a destination.
  useEffect(() => {
    routePending.current = false;
    // While navigating the position changes every second. Recalculating here
    // would send one request a second to OSRM — the navigation engine
    // recalculates, and only when really off the route.
    if (navigating) {
      return;
    }

    if (!destination) {
      setRoute(null);
      setRouteError(null);
      // A transit trip left behind kept the transport map showing only its two
      // stops, long after the route was closed.
      setTransitTrips(null);
      return;
    }

    const origem = routeOrigin?.coordinates ?? userLocationRef.current;
    if (!origem) {
      setRoute(null);
      setTransitTrips(null);
      setRouteError(t().errors.noLocationForRoute);
      return;
    }

    let cancelled = false;
    // Also in a ref: the chip times' effect runs in this same commit, before
    // `routeLoading` is rendered true, and must already see the route coming.
    routePending.current = true;
    setRouteLoading(true);
    setRouteError(null);

    const perfil = osrmProfile(settings.travelMode);

    // --- Public transport ---------------------------------------------------
    //
    // Public transport does not go through OSRM: no routing engine can work it
    // out from open data. It is assembled from two quite different sources:
    //
    // - **Buses**, from Carris Metropolitana's real-time arrivals. Needs a
    //   network — see `planBusTrips`.
    // - **Train, metro and ferry**, from the timetable stored on the phone. Needs
    //   no network and answers at once, but it is the timetable and not the
    //   moving train — see `planScheduledTrips`.
    if (perfil === null) {
      setRouteOptions([]);
      const before =
        chosenTripRef.current.destination === destination ? chosenTripRef.current.trip : null;
      // From where one is now: after a while in the background the last GPS
      // reading is where one was, and its walk to the stop can miss the bus
      // one is about to catch. A fresh one is asked (bounded); a typed origin
      // is used as it is.
      //
      // A fresh reading within `SAME_START_M` of the one the chip's plan used
      // keeps that one, so the plan already worked out (or under way) is reused
      // instead of planned again from 20 m further on. The door at the
      // destination is looked for meanwhile, not after the position.
      const from = routeOrigin
        ? Promise.resolve(origem)
        : getBestPosition()
            .then((fresh) =>
              fresh && distanceMeters(fresh, origem) > SAME_START_M ? fresh : origem,
            )
            .catch(() => origem);
      void Promise.all([from, arrivalPoint(destination, origem)])
        .then(([start, alvo]) => planTransit(start, alvo, transitWhen))
        .then((plan) => {
          if (cancelled) {
            return;
          }
          setTransitTrips(plan.trips);
          setBusTimetableOffer(plan.offerFeed ?? null);
          keepChosen.current = before;
          setTransitTripIndex(0);
          transitPlannedAt.current = Date.now();
          setRouteError(plan.error);
          routePending.current = false;
          setRouteLoading(false);
          if (plan.trips.length > 0) {
            void rememberRecent(destination).then(setRecents);
          }
        });

      return () => {
        cancelled = true;
      };
    }

    setTransitTrips(null);

    void (async () => {
      try {
        // On foot or by bike, to the place's door (`entrances.ts`); a car
        // goes to the place itself — the car park is not the front door.
        const alvo =
          perfil === 'driving' ? destination.coordinates : await arrivalPoint(destination, origem);
        if (cancelled) {
          return;
        }
        // By car, away from the parked car: the drive starts at the car and
        // the walk to it is added (author's request, November 2026). Only from
        // the GPS — an origin typed in Directions is where the car is.
        const car = perfil === 'driving' && !routeOrigin ? carStartFor(origem, alvo) : null;
        const [result, walk] = await Promise.all([
          getRoutes(
            car ?? origem,
            waypoints.map((w) => w.coordinates),
            alvo,
            perfil,
            settings.avoidTolls,
            settings.bikeType,
          ),
          car ? walkToCarFrom(origem, car, () => !cancelled) : Promise.resolve(null),
        ]);
        if (!cancelled) {
          setRouteOptions(
            car && walk ? result.map((r) => ({ ...r, walkToCar: { car, ...walk } })) : result,
          );
          setRouteIndex(0);
          // The recents list is only touched when the route really comes out: a
          // destination that gave no route is no place at all.
          void rememberRecent(destination).then(setRecents);
        }
      } catch (error) {
        if (!cancelled) {
          setRoute(null);
          setRouteError(
            error instanceof RouteError
              ? error.message
              : t().errors.routeGeneric,
          );
        }
      } finally {
        if (!cancelled) {
          routePending.current = false;
          setRouteLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // The position comes in as `hasLocation`, not coordinates: the route is
    // drawn when the destination is chosen (or when the first position
    // arrives), not again at every step. Following the person is navigation's
    // job, which has its own recalculation.
    // `online` too: going offline replans from the stored timetables, coming
    // back brings the live buses and a route that may have failed.
  }, [destination, routeOrigin, waypoints, hasLocation, settings.travelMode, settings.avoidTolls, settings.bikeType, navigating, transitWhen, online, parkedCar, transitRefresh]);

  /**
   * Each travel mode's time, for the route panel buttons ("car 12 min · walk
   * 45 min"), as in the maps everyone knows.
   *
   * Only the **other** modes are asked for — the chosen one already has the full
   * route — and with OSRM's lightest request (no geometry or manoeuvres). They
   * go through the same one-a-second queue and are kept for the session:
   * switching modes back and forth asks nothing again. Public transport comes
   * from `planTransit`, whose answer is reused when its chip is pressed.
   */
  const [modeTimes, setModeTimes] = useState<
    Partial<Record<TravelMode, { distanceMeters: number; durationSeconds: number } | null>>
  >({});
  /**
   * The transport plan behind the transport chip while another mode is
   * chosen; `undefined` until one comes. Kept whole, so the chip's time is
   * the person's preferences applied to it (`shownModeTimes`) — it used to
   * show a ferry left out, then a different time on switching.
   */
  const [chipTrips, setChipTrips] = useState<TransitTrip[] | null | undefined>(undefined);
  // Another destination, origin or stops: the earlier times no longer apply.
  useEffect(() => {
    setModeTimes({});
    setChipTrips(undefined);
  }, [destination, routeOrigin, waypoints, settings.bikeType, parkedCar]);
  const shownModeTimes = useMemo(() => {
    if (chipTrips === undefined) {
      return modeTimes;
    }
    const arriving = transitWhen.kind === 'arrive';
    const best = fastestTrip(
      applyTransitPrefs(chipTrips ?? [], settings.transitSort, settings.transitAvoid, arriving)
        .trips,
      arriving,
    );
    return {
      ...modeTimes,
      transit: best
        ? {
            distanceMeters: 0,
            durationSeconds: best.reachAt - Math.max(best.leaveAt, Date.now() / 1000),
          }
        : null,
    };
  }, [modeTimes, chipTrips, settings.transitSort, settings.transitAvoid, transitWhen.kind]);
  useEffect(() => {
    // **The route first** (author's report, November 2026: ~5 s after choosing
    // an address before the route showed). These requests share OSRM's
    // one-a-second queue, and went out ahead of the route; now they wait for
    // it. Started in the same moment as the route, they are dropped from the
    // queue unsent when `routeLoading` turns on (`isWanted`), and asked again
    // when it turns off.
    if (navigating || !destination || routeLoading || routePending.current) {
      return;
    }
    const origem = routeOrigin?.coordinates ?? userLocationRef.current;
    if (!origem) {
      return;
    }
    let cancelled = false;
    const via = waypoints.map((w) => w.coordinates);
    for (const mode of ['driving', 'walking', 'cycling'] as const) {
      if (mode === settings.travelMode) {
        continue;
      }
      // By car, from the parked car with the walk to it added (see the route).
      const car =
        mode === 'driving' && !routeOrigin ? carStartFor(origem, destination.coordinates) : null;
      (mode === 'driving'
        ? Promise.resolve(destination.coordinates)
        : arrivalPoint(destination, origem)
      )
        .then(async (alvo) => {
          const time = await getDuration(car ?? origem, via, alvo, mode, () => !cancelled, settings.bikeType);
          if (!car) {
            return time;
          }
          const walk = await walkToCarFrom(origem, car, () => !cancelled);
          return { ...time, durationSeconds: time.durationSeconds + walk.seconds };
        })
        .then((result) => {
          if (!cancelled) {
            setModeTimes((prev) => ({ ...prev, [mode]: result }));
          }
        })
        .catch(() => {
          if (!cancelled) {
            setModeTimes((prev) => ({ ...prev, [mode]: null }));
          }
        });
    }
    // Public transport too, straight away (author's request): the best trip's
    // time from now to arriving. Without waypoints only — a bus does not stop
    // at the pharmacy on the way.
    if (settings.travelMode !== 'transit' && waypoints.length === 0) {
      void arrivalPoint(destination, origem)
        .then((alvo) => planTransit(origem, alvo, transitWhen))
        .then((plan) => {
          if (cancelled) {
            return;
          }
          setChipTrips(plan.trips);
        });
    }
    return () => {
      cancelled = true;
    };
    // With the chosen mode in the dependencies: on switching, the one left
    // needs its time. The others come from the service cache, with no request.
  }, [destination, routeOrigin, waypoints, hasLocation, navigating, settings.travelMode, settings.bikeType, transitWhen, online, parkedCar, routeLoading]);

  /**
   * Looks for businesses to show on the map.
   *
   * With a category chosen, it searches **the area in view** — not around the
   * GPS. Otherwise, when looking at another area the results appeared far from
   * there and the button seemed to do nothing.
   */
  const searchPlacesIn = useCallback(
    async (bounds: Bounds, zoom: number, chosen: SearchCategory | null) => {
      const requestId = ++latestPlaces.current;
      // Asked by the Overpass queue when this request's turn comes: if the map
      // has moved elsewhere meanwhile, the request never goes out.
      const stillWanted = () => requestId === latestPlaces.current;

      if (chosen) {
        if (zoom < CATEGORY_MIN_ZOOM) {
          setPlaces([]);
          setPlacesError(t().errors.zoomIn);
          return;
        }

        setPlacesError(null);

        // The downloaded country's business file first: instant, and works
        // without network. Overpass only where there is none.
        const local = localPlacesInBounds(bounds, chosen.tags);
        if (local) {
          setPlaces(local);
          setPlacesError(
            local.length === 0
              ? t().errors.noneOfCategory(t().categories[chosen.labelKey])
              : null,
          );
          return;
        }

        try {
          const found = await searchCategoryInBounds(chosen, bounds, stillWanted);
          if (requestId === latestPlaces.current) {
            setPlaces(found);
            setPlacesError(
              found.length === 0
                ? t().errors.noneOfCategory(t().categories[chosen.labelKey])
                : null,
            );
          }
        } catch (error) {
          if (requestId === latestPlaces.current) {
            setPlaces([]);
            setPlacesError(
              error instanceof Error ? error.message : t().errors.searchFailed,
            );
          }
        }
        return;
      }

      // No category: the automatic pins, which only show zoomed well in.
      if (!settings.showPlacesOnMap || zoom < MAP_PINS_MIN_ZOOM) {
        setPlaces([]);
        return;
      }

      const local = timed('pins: country file', () => localPlacesInBounds(bounds, ALL_BUSINESSES));
      if (local) {
        setPlaces(local);
        setPlacesError(null);
        return;
      }

      // Automatic pins never ask Overpass: on the drawn maps they come with the
      // tiles, and the transport map is about stops, not shops. Asking there
      // only produced "Could not search for places" whenever Overpass refused.
      setPlaces([]);
      setPlacesError(null);
    },
    [settings.showPlacesOnMap, settings.mapType],
  );

  // When a category is chosen, search the area in view straight away.
  useEffect(() => {
    const current = viewport.current;
    if (!current) {
      return;
    }
    if (!category) {
      setPlacesError(null);
    }
    void searchPlacesIn(current.bounds, current.zoom, category);
  }, [category, searchPlacesIn]);

  /**
   * When the map stops moving, update the businesses in view.
   *
   * Only after a pause — Overpass is run by volunteers and one request per drag
   * would be abusive.
   */
  const handleViewportChange = useCallback(
    (bounds: Bounds, zoom: number) => {
      viewport.current = { bounds, zoom };
      rememberView(bounds, zoom);

      // Only the boolean, and only when it crosses over: setting the same value
      // redraws nothing, but it is worth making clear that is what is relied on.
      const daParaVer = zoom >= VEHICLES_MIN_ZOOM;
      setVehicleZoomOk((atual) => (atual === daParaVer ? atual : daParaVer));
      // Which operators' buses this view can show, as a short key that only
      // changes when the map crosses an operator's edge.
      const areas = vehicleAreas(bounds);
      const areasKey = operatorsKey(areas);
      setVehicleOperators((atual) => (atual === areasKey ? atual : areasKey));
      // A touch after the map was left still: back to the normal pace now.
      const wasIdle = Date.now() - lastMapMove.current > VEHICLES_IDLE_MS;
      lastMapMove.current = Date.now();
      if (wasIdle) {
        vehiclesKick.current();
      }

      // The middle of the map, rounded to about a hundred metres. It tells the
      // stops and stations where to look — rounded because the list does not
      // have to reorder under the finger with every pixel the map moves.
      const centro = `${((bounds.south + bounds.north) / 2).toFixed(3)},${(
        (bounds.west + bounds.east) /
        2
      ).toFixed(3)}`;
      setMapCentre((atual) => (atual === centro ? atual : centro));

      const temLocal = poisRegionFor(bounds) !== null;
      setLocalPoisHere((atual) => (atual === temLocal ? atual : temLocal));

      // The stops in view, only on the transport map and close enough in for
      // them to be told apart. From memory: no request once `/stops` is loaded.
      if (isTransitMap(settings.mapType) && zoom >= STOPS_MAP_MIN_ZOOM) {
        // From the stored timetables, on the phone: no request.
        // Offline, Carris Metropolitana's stops come from its stored timetable
        // too, and their live list is not shown: its times cannot come.
        const semRede = !isOnline();
        setScheduledStops(timed('stops: timetables', () => scheduledBusStops(bounds, 300, semRede)));
        const pedido = (stopsRequest.current += 1);
        if (semRede) {
          setMapStops((atual) => (atual.length === 0 ? atual : []));
        } else {
          void stopsInBounds(bounds)
            .then((found) => {
              if (pedido === stopsRequest.current) {
                setMapStops(found);
              }
            })
            .catch(() => undefined);
        }
      } else {
        stopsRequest.current += 1;
        setMapStops((atual) => (atual.length === 0 ? atual : []));
        setScheduledStops((atual) => (atual.length === 0 ? atual : []));
      }

      if (pinsTimer.current) {
        clearTimeout(pinsTimer.current);
      }

      // **What is already in memory shows at once, with no wait.** The wait
      // exists so as not to fire a request at Overpass on every drag — and a
      // stored answer fires no request. Going back and forth in an area already
      // visited no longer has a second and a fifth of map without pins at every
      // stop, which was what most made this feel slow. Only without a category,
      // because only the automatic pins fit the cache grid.
      // With the country downloaded, the pins come from the phone, now —
      // no wait, no request. See `localPois.ts`.
      if (!category && settings.showPlacesOnMap && zoom >= MAP_PINS_MIN_ZOOM) {
        const local = timed('pins: country file', () => localPlacesInBounds(bounds, ALL_BUSINESSES));
        if (local) {
          latestPlaces.current += 1;
          setPlaces(local);
          setPlacesError(null);
          return;
        }
      }

      if (!category) {
        // The pins come inside the map's tiles, or not at all on the transport
        // map: nothing to fetch.
        latestPlaces.current += 1;
        setPlaces((atual) => (atual.length === 0 ? atual : []));
        return;
      }

      pinsTimer.current = setTimeout(() => {
        void searchPlacesIn(bounds, zoom, category);
      }, MAP_PINS_DEBOUNCE_MS);
    },
    [category, searchPlacesIn, settings.showPlacesOnMap, settings.mapType],
  );

  useEffect(() => {
    return () => {
      if (pinsTimer.current) {
        clearTimeout(pinsTimer.current);
      }
    };
  }, []);

  /**
   * Where each manoeuvre sits along the route line.
   *
   * Worked out once per route, because it is a heavy sum and while navigating
   * the answer is needed every second.
   */
  const stepIndices = useMemo(() => {
    if (!route) {
      return [];
    }
    return route.steps.map((step) => nearestIndex(route.coordinates, step.location));
  }, [route]);

  /**
   * Where the stops sit along the route line.
   *
   * For recalculation: leaving the route after the pharmacy, sending the service
   * through it again meant a U-turn. Only those still ahead go in.
   */
  const waypointIndices = useMemo(() => {
    if (!route) {
      return [];
    }
    return waypoints.map((w) => nearestIndex(route.coordinates, w.coordinates));
  }, [route, waypoints]);

  /** Stops a new recalculation being asked while the previous one has not answered. */
  const recalculating_ = useRef(false);

  /**
   * Keeps the screen on while navigating.
   *
   * Without this the phone locks after half a minute — the person is not
   * touching it, they are driving. It is the difference between a navigation app
   * and a map looked at standing still. Outside navigation it is left alone:
   * keeping the screen always on would spend battery for no reason.
   *
   * The voice keeps talking with the screen off, but the map can no longer be
   * seen and Android ends up throttling the position updates — so sound alone is
   * not enough.
   */
  // A transport trip under way too, as in Maps: the next stop is on screen.
  const keepAwake = navigating || guiding;
  useEffect(() => {
    if (!keepAwake) {
      return;
    }

    void activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
    return () => {
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);
    };
  }, [keepAwake]);

  /**
   * Fetches the speed cameras that sit on the route.
   *
   * Done once per route and not while driving: it is an Overpass request, which
   * is heavy, and cameras do not move in the middle of a trip.
   *
   * A failure here must not break anything — no warnings, and navigation goes
   * on, which is much better than no route.
   */
  useEffect(() => {
    warnedCameras.current.clear();
    setCameraAhead(null);

    // The camera indices are positions on the **previous** route line. Keeping
    // them until the new request arrives announced cameras at made-up
    // distances, measured against the wrong line.
    setCameras([]);

    if (!route || !settings.speedCameraAlerts) {
      return;
    }

    let cancelled = false;
    void camerasAlongRoute(route.coordinates)
      .then((found) => {
        if (!cancelled) {
          setCameras(found);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCameras([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [route, settings.speedCameraAlerts]);

  /** Follows the position while navigation runs. */
  useEffect(() => {
    if (!navigating || !route || !destination) {
      return;
    }

    let stopWatching: (() => void) | undefined;
    let cancelled = false;
    // Where on the route the last reading was: the next one is searched around
    // it, not along the whole route (see `locateOnRoute`).
    let lastIndex: number | null = null;

    void (async () => {
      // **Wrapped.** The native side calls this every second for a whole trip:
      // an error here goes through none of our `try`s nor the `ErrorBoundary`,
      // it goes straight to the global handler and, in an APK, closes the app —
      // in the middle of a road. See `guarded`, in `services/crash.ts`.
      const stop = await watchPosition(
        guarded((position, accuracyMeters, speedMs) => {
          setUserLocation(position);

          // The speed comes from the same reading, at no cost, and goes on screen
          // exactly as the GPS gave it — see the note on slow tracking.
          setSpeedKmh(speedMs === null ? null : Math.round(speedMs * 3.6));

          const { index, offRouteMeters } = locateOnRoute(
            route.coordinates,
            position,
            lastIndex,
          );
          lastIndex = index;
          setProgressIndex(index);
          const remainingMeters = distanceAlong(
            route.coordinates,
            index,
            route.coordinates.length - 1,
          );

          // A trip that starts at the parked car: first the walk to it. Off the
          // route is not off the route then, and the pace is not measured on
          // foot. Reached, the car is being driven: forget where it was.
          const toCar = route.walkToCar && !carReached.current
            ? distanceMeters(position, route.walkToCar.car)
            : null;
          if (toCar !== null && toCar <= CAR_REACHED_M) {
            carReached.current = true;
            forgetParkedCar();
          }
          const aPe = toCar !== null && toCar > CAR_REACHED_M ? toCar * WALK_DETOUR : null;
          setWalkingToCar((atual) =>
            atual === null && aPe === null ? atual : aPe === null ? null : Math.round(aPe),
          );

          // Arrival (author's report, November 2026: "I reach the destination and
          // it does not end"). Not only along the route's line: OSRM ends it on
          // the road, the place may sit back from it, one parks a few metres
          // short, and indoors the GPS errs by tens of metres. Also near the
          // route's end or the place itself, once less than `ARRIVAL_NEAR_M`
          // is left (a round trip starts at its end), and not while walking to
          // the parked car.
          const reach =
            ARRIVAL_METERS +
            Math.min(accuracyMeters, 30) +
            (settings.travelMode === 'driving' ? 25 : 0);
          const nearEnd =
            remainingMeters < ARRIVAL_NEAR_M &&
            (distanceMeters(position, route.coordinates[route.coordinates.length - 1]) < reach ||
              (destination !== null && distanceMeters(position, destination.coordinates) < reach));
          if (aPe === null && (remainingMeters < ARRIVAL_METERS || nearEnd)) {
            // The voice speaks **after** navigation closes, not before: leaving
            // navigation undoes this effect, and its cleanup calls `stopSpeaking` —
            // which cut "you have arrived" off in the middle of the first syllable.
            const dizer = settings.voiceGuidance;
            // Arrived by car: that is where it is parked now.
            if (settings.travelMode === 'driving') {
              parkCar(position);
            }
            setNavigating(false);
            // The trip is over, as in Maps: no route left waiting with "Start",
            // and the place's card (hours, phone) where one arrived.
            setDestination(null);
            setRouteOrigin(null);
            setWaypoints([]);
            setRoute(null);
            setRouteError(null);
            setSelectedPlace(destination);
            if (dizer) {
              setTimeout(() => speak(t().navigation.arrived), 250);
            }
            return;
          }

          // Off the route? Only confirmed after a few readings in a row, because a
          // single one may just be GPS inaccuracy.
          // Only what the reading can really assert counts as "off the route".
          // Between buildings the GPS easily errs by fifty metres; without this
          // margin, standing at a traffic light was enough for the app to think it
          // had left the route and recalculate out of nowhere.
          const margem = OFF_ROUTE_METERS + Math.min(accuracyMeters, 100);
          if (aPe !== null) {
            offRouteStrikes.current = 0;
          } else if (offRouteMeters > margem) {
            offRouteStrikes.current += 1;
          } else {
            offRouteStrikes.current = 0;
          }

          if (offRouteStrikes.current >= OFF_ROUTE_STRIKES && !recalculating_.current) {
            offRouteStrikes.current = 0;
            recalculating_.current = true;
            setRecalculating(true);
            if (settings.voiceGuidance) {
              speak(t().navigation.recalculatingVoice);
            }

            void (async () => {
              try {
                // Only the stops still to come. Those already passed would send the
                // route on a U-turn.
                const emFalta = waypoints.filter((_, i) => waypointIndices[i] > index);

                const perfilNav = osrmProfile(settings.travelMode) ?? 'driving';
                const [fresh] = await getRoutes(
                  position,
                  emFalta.map((w) => w.coordinates),
                  perfilNav === 'driving'
                    ? destination.coordinates
                    : await arrivalPoint(destination, position),
                  perfilNav,
                  settings.avoidTolls,
                  settings.bikeType,
                );
                setRoute(fresh);
                announced.current.clear();
      // Without this, navigating the same route again never warned about any
      // camera already passed.
      warnedCameras.current.clear();
      setCameraAhead(null);
      // And it started with the GPS at the slow pace the previous trip ended on.
      setSlowGps(false);
                // New route, new count: without this, the line showed faded as far as
                // the old route had got.
                setProgressIndex(0);
                // And the pace counts from zero again, because the new route has another
                // total distance — "how far have I gone" would stop adding up. What was
                // measured is not lost: it stays in `livePace` until there is a new
                // measurement.
                paceStart.current = null;
              } catch {
                // With no connection, carry on with the old route instead of having nothing.
              } finally {
                setRecalculating(false);
                recalculating_.current = false;
              }
            })();
            return;
          }

          // The next manoeuvre is the first one still ahead.
          const ahead = stepIndices.findIndex((stepIndex) => stepIndex > index);
          const step = ahead >= 0 ? route.steps[ahead] : route.steps[route.steps.length - 1];
          const toStep =
            ahead >= 0
              ? distanceAlong(route.coordinates, index, stepIndices[ahead])
              : remainingMeters;

          // --- Speed cameras -------------------------------------------------
          //
          // The next camera is the first one still ahead on the line. Since the list
          // comes sorted, it is enough to find the first whose route point is past
          // the current one.
          if (settings.speedCameraAlerts && cameras.length > 0) {
            const seguinte = cameras.find((c) => c.routeIndex > index);

            if (seguinte) {
              const ate = distanceAlong(route.coordinates, index, seguinte.routeIndex);
              setCameraAhead(ate <= CAMERA_WARN_METERS ? { camera: seguinte, meters: ate } : null);

              if (ate <= CAMERA_WARN_METERS && !warnedCameras.current.has(seguinte.id)) {
                warnedCameras.current.add(seguinte.id);
                if (settings.voiceGuidance) {
                  const v = t().navigation;
                  speak(
                    seguinte.maxspeed
                      ? v.cameraAheadLimit(
                          cameraLabel(seguinte),
                          formatDistanceSpoken(ate),
                          seguinte.maxspeed,
                        )
                      : v.cameraAhead(cameraLabel(seguinte), formatDistanceSpoken(ate)),
                  );
                }
              }
            } else {
              setCameraAhead(null);
            }
          }

          // --- Battery saving ------------------------------------------------
          //
          // On a long straight road the position does not need reading every
          // second: what is left stays right and the next manoeuvre is kilometres
          // away. Near the manoeuvre it goes back to the normal pace, because there
          // the position decides whether the turn warning comes in time.
          if (settings.batterySaver) {
            if (toStep > BATTERY_SAVER_MIN_METERS && !slowGps) {
              setSlowGps(true);
            } else if (toStep < BATTERY_SAVER_MIN_METERS * 0.66 && slowGps) {
              setSlowGps(false);
            }
          }

          // --- The pace actually being kept ----------------------------------
          //
          // The time the stretch already covered really took is compared with what
          // the route predicted for it. The result multiplies what is left, and that
          // is what makes the arrival time right for whoever reads it. The model has
          // to be the same one the screen uses — hence `modelSeconds` here too,
          // otherwise on a bike it measured against one prediction and showed
          // another.
          const coveredMeters = route.distanceMeters - remainingMeters;
          const assumedTotal = modelSeconds(
            route.distanceMeters,
            route.durationSeconds,
            settings.travelMode,
          );
          const assumedCovered =
            route.distanceMeters > 0
              ? assumedTotal * (coveredMeters / route.distanceMeters)
              : 0;

          // With learning off (Settings), nothing is measured nor kept; nor
          // while walking to the parked car.
          if (!settings.paceLearning) {
            // Nothing.
          } else if (aPe !== null) {
            paceStart.current = null;
          } else if (!paceStart.current) {
            paceStart.current = {
              atMs: Date.now(),
              coveredMeters,
              assumedSeconds: assumedCovered,
            };
          } else {
            const elapsedMs = Date.now() - paceStart.current.atMs;
            const andados = coveredMeters - paceStart.current.coveredMeters;
            const previstos = assumedCovered - paceStart.current.assumedSeconds;

            // The two minimums are what stop a traffic light outside the house from
            // counting as a whole trip — see `PACE_MIN_MS`.
            if (elapsedMs >= PACE_MIN_MS && andados >= PACE_MIN_METERS && previstos > 0) {
              const medido = clampPace(elapsedMs / 1000 / previstos, settings.travelMode);
              setLivePace(medido);
              // On foot over hills, the time beyond the flat pace is the
              // climbing (the climb assumed spread evenly along the route), and
              // it is learnt as that; the flat pace then learns nothing from
              // this walk — it would count the hills twice.
              const perfil = routeProfileRef.current;
              const subido =
                settings.travelMode === 'walking' && perfil && route.distanceMeters > 0
                  ? perfil.ascent * (andados / route.distanceMeters)
                  : 0;
              const key = paceKeyFor(settings.travelMode, settings.bikeType);
              if (perfil && perfil.ascent >= CLIMB_LEARN_MIN_M && subido >= 15) {
                // Both are learnt from the same walk: the flat pace with the
                // climb it expected taken out, and the climb with the flat
                // pace taken out — a fast walker in a hilly city still teaches
                // the flat pace, and a time under the flat estimate teaches the
                // climb nothing.
                const plano = learntPaceRef.current.walking ?? 1;
                const subidaAgora = learntPaceRef.current['walking-climb'] ?? NAISMITH_SECONDS_PER_M;
                const elapsed = elapsedMs / 1000;
                paceToLearn.current = {
                  key,
                  factor: clampPace(elapsed / (previstos + (subido * subidaAgora) / plano), settings.travelMode),
                };
                const resto = elapsed - previstos * plano;
                climbToLearn.current = resto > 0 ? clampClimbRate(resto / subido) : null;
              } else {
                paceToLearn.current = { key, factor: medido };
              }
            }
          }

          setNextStep(step ?? null);
          // "Then" only when the next two manoeuvres come close together, as in
          // the Maps: otherwise it is a second instruction to read for nothing.
          const then = ahead >= 0 ? route.steps[ahead + 1] : undefined;
          setThenStep(then && step && step.distanceMeters <= THEN_MAX_METERS ? then : null);
          setDistanceToStep(toStep);
          // The limit of the road under the car (OSM maxspeed, from Overpass —
          // see `speedLimitsAhead`). Asked a window at a time: the first when
          // the trip starts, the next when the car is near the end of it.
          const janela = limitsRef.current?.route === route ? limitsRef.current.win : null;
          const limite = janela?.byIndex.get(index) ?? null;
          setRoadLimit((atual) => (atual === limite ? atual : limite));
          const precisa =
            settings.speedLimitAlerts &&
            settings.travelMode === 'driving' &&
            !limitsBusy.current &&
            Date.now() - limitsFailedAt.current > LIMITS_RETRY_MS &&
            (!janela ||
              (janela.untilIndex < route.coordinates.length - 1 &&
                distanceAlong(route.coordinates, index, janela.untilIndex) < LIMITS_REFETCH_M));
          if (precisa) {
            limitsBusy.current = true;
            const pedido = route;
            void speedLimitsAhead(route.coordinates, index)
              .then((win) => {
                limitsRef.current = { route: pedido, win };
              })
              .catch(() => {
                // Without limits navigation goes on as before; try again later.
                limitsFailedAt.current = Date.now();
              })
              .finally(() => {
                limitsBusy.current = false;
              });
          }
          // On foot, the climbs still ahead (the same share the route
          // panel promised, spread along the route).
          const perfilAqui = routeProfileRef.current;
          const subidaFalta =
            settings.travelMode === 'walking' && perfilAqui && route.distanceMeters > 0
              ? perfilAqui.ascent *
                (learntPaceRef.current['walking-climb'] ?? NAISMITH_SECONDS_PER_M) *
                (remainingMeters / route.distanceMeters)
              : 0;
          setRemaining({
            meters: remainingMeters + (aPe ?? 0),
            seconds:
              (route.distanceMeters > 0
                ? route.durationSeconds * (remainingMeters / route.distanceMeters)
                : 0) +
              (aPe !== null ? aPe / WALK_SPEED_MS : 0) +
              subidaFalta,
          });

          // Spoken announcements, once per manoeuvre and distance. Manoeuvres that
          // need no decision are left out — see `worthAnnouncing`.
          if (settings.voiceGuidance && step?.announce && aPe === null) {
            for (const threshold of ANNOUNCE_AT_METERS) {
              const key = `${ahead}|${threshold}`;
              if (toStep <= threshold && !announced.current.has(key)) {
                announced.current.add(key);
                const instruction =
                  step.instruction.charAt(0).toLowerCase() + step.instruction.slice(1);
                speak(
                  threshold >= 200
                    ? t().navigation.inDistance(
                        formatDistanceSpoken(threshold),
                        instruction,
                      )
                    : `${step.instruction}.`,
                  // In English, Portuguese street names are read with the
                  // Portuguese voice — see `speak`.
                  step.streetName && namesArePortuguese(position) ? [step.streetName] : [],
                );
                break;
              }
            }
          }
        }),
        settings.batterySaver && slowGps ? BATTERY_SAVER_INTERVAL_MS : 1000,
      );

      if (cancelled) {
        stop();
      } else {
        stopWatching = stop;
      }
    })();

    // **The voice is not silenced nor the speedometer cleared here**, and that
    // changed for a reason one could hear. This cleanup runs whenever the
    // route, the cameras or the GPS pace change — not only when leaving
    // navigation. With `stopSpeaking()` in here, recalculating said
    // "recalculating" and cut itself off: the new route arrived, the effect ran
    // again and the cleanup silenced the sentence. Those two things belong to
    // the effect that sees navigation end, further down.
    return () => {
      cancelled = true;
      stopWatching?.();
    };
  }, [
    navigating,
    route,
    destination,
    stepIndices,
    cameras,
    waypoints,
    waypointIndices,
    slowGps,
    settings.voiceGuidance,
    settings.travelMode,
    settings.avoidTolls,
    settings.speedCameraAlerts,
    settings.batterySaver,
    settings.paceLearning,
    settings.bikeType,
  ]);

  /**
   * What to do when entering and leaving navigation: silence the voice, clear
   * the speedometer and store the trip's pace.
   *
   * It lives in an effect of its own, not in the navigation effect's cleanup,
   * because that one runs again whenever the route, the cameras or the GPS pace
   * change — and then the same pace was stored half a dozen times mid-trip, each
   * pulling the stored value further towards this trip's.
   */
  useEffect(() => {
    if (navigating) {
      paceStart.current = null;
      paceToLearn.current = null;
      climbToLearn.current = null;
      setLivePace(null);
      return;
    }

    // Silencing the voice and clearing the speedometer belong to **ending**
    // navigation, and live here for that: in the tracking effect's cleanup
    // they ran on every route change and cut the announcements off.
    stopSpeaking();
    setSpeedKmh(null);

    const medido = paceToLearn.current;
    paceToLearn.current = null;
    const subida = climbToLearn.current;
    climbToLearn.current = null;
    if (subida !== null) {
      learnPace('walking-climb', subida);
    }
    paceStart.current = null;
    setLivePace(null);

    if (medido) {
      learnPace(medido.key, medido.factor);
    }
  }, [navigating, learnPace]);

  /**
   * The visible area, so the search prefers what is nearby.
   *
   * Stable on purpose: it reads from a `ref`, so its identity never changes. If
   * it were created on every render, the `SearchBar` would repeat the search
   * endlessly.
   */
  const getMapBounds = useCallback(() => viewport.current?.bounds ?? null, []);

  /**
   * How high the floating buttons go while a bottom panel is open: just above
   * the panel actually showing, measured (`onLayout` on its `Reveal`).
   *
   * It was a fixed 260 points, and the route panel — with the time per mode,
   * the bike types and the alternatives — is taller than that: the locate
   * button sat on top of the panel's star and close cross (author's photo).
   * The fixed value stays as the floor, for the instant before the first
   * measurement.
   */
  /*
    **One bottom panel at a time: the one opened last** (author's report,
    November 2026: two panels open at once). Each panel used to decide alone —
    the stop's, the bus's and the measuring tape's showed over whatever else
    was open. Now each open panel gets a number when it opens, and only the
    newest shows; closing it brings back the one underneath, as going back.
    Panels opening in the same moment rank by `PANEL_RANK` (later wins).
  */
  // What each open panel shows, `null` when closed. A new subject in a panel
  // already open (another place, stop, bus, destination) brings it to the top
  // again: it was opened just now, as far as the person is concerned.
  const placeKey = (p: Place | null) =>
    p ? `${p.id}|${p.coordinates.latitude},${p.coordinates.longitude}` : null;
  const panelSubject: Record<BottomPanel, unknown> = {
    measure: measuring ? true : null,
    guide: guiding && !guideMinimised ? true : null,
    route: !navigating && !guiding ? placeKey(destination) : null,
    // Not over a transport trip: its Directions would change the destination
    // under the trip.
    // Except with the trip minimised: then the map is the plain map, and a new
    // destination from the card ends the trip (see `guideDestination`).
    place: !navigating && (!guiding || guideMinimised) ? placeKey(selectedPlace) : null,
    line: lineShown ?? null,
    stop: transitVisible ? selectedStopId ?? selectedStationId ?? true : null,
    vehicle: selectedVehicleId ?? null,
  };
  const openedAt = useRef<Partial<Record<BottomPanel, { n: number; subject: unknown }>>>({});
  const openCounter = useRef(0);
  for (const kind of PANEL_RANK) {
    const subject = panelSubject[kind];
    if (subject !== null) {
      if (openedAt.current[kind]?.subject !== subject) {
        openedAt.current[kind] = { n: ++openCounter.current, subject };
      }
    } else {
      delete openedAt.current[kind];
    }
  }
  let topPanel: BottomPanel | null = null;
  for (const kind of PANEL_RANK) {
    const at = openedAt.current[kind]?.n;
    if (at !== undefined && (topPanel === null || at > (openedAt.current[topPanel]?.n ?? 0))) {
      topPanel = kind;
    }
  }
  // The stop's panel is not measured (it keeps no floating buttons above it).
  const shownPanel = topPanel === 'stop' ? null : topPanel;
  const raisedBottom = Math.max(
    insets.bottom + 260,
    (shownPanel ? panelHeights[shownPanel] : 0) + 12,
  );

  /** A route's destination holds the bottom of the screen — not a minimised trip's. */
  const destinationShown = destination !== null && !(guiding && guideMinimised);

  /**
   * How high the map's compass sits, in the bottom-left corner.
   *
   * It lives here and not in `MapView` because **the corner is shared** and
   * covered by the bottom panels. The compass has to follow the same three
   * heights as the floating buttons, otherwise it ends up under one of them or
   * behind a panel — and since it only shows with the map rotated, the
   * misalignment goes unnoticed by anyone who never rotates the map.
   *
   * The numbers are the same as `measureRaised`, `locateNavigating` and
   * `measureButton`, in that order.
   */
  const compassBottom =
    selectedPlace || destinationShown || measuring
      ? raisedBottom
      : navigating
        ? // While navigating, this corner has the speedometer, which `NavigationPanel`
          // puts at 130. The compass goes above it — they were at the same height,
          // and with the map turning with the heading the compass is always in
          // view, so they sat on top of each other the whole trip. Of the two, the
          // speedometer owns the lower spot.
          insets.bottom + 192
        : // Above the tab bar. The ruler that used to share this corner now
          // lives in the layers panel.
          insets.bottom + TAB_BAR_HEIGHT + 16;

  /**
   * Whether the tab bar shows: only on the plain map. Every bottom panel sits
   * where it would be, and so does navigation.
   */
  const tabsVisible =
    !pinHomeWork &&
    !navigating &&
    (!guiding || guideMinimised) &&
    !selectedPlace &&
    !destinationShown &&
    !measuring &&
    !transitVisible &&
    !selectedVehicleId &&
    !lineShown &&
    !searchFocused;

  const activeTab: Tab = nearbyVisible
    ? 'nearby'
    : savedVisible
    ? 'saved'
    : settingsVisible
      ? 'settings'
      : directionsVisible
        ? 'go'
        : 'explore';

  const handleTabPress = useCallback((tab: Tab) => {
    if (tab === 'nearby') {
      setNearbyVisible(true);
    } else if (tab === 'go') {
      setDirectionsVisible(true);
    } else if (tab === 'saved') {
      setSavedVisible(true);
    } else if (tab === 'settings') {
      setSettingsVisible(true);
    }
  }, []);

  const handleTapEmpty = useCallback((coordinates: Coordinates) => {
    // With the measuring tape on, a tap adds a point and nothing else.
    if (measuringRef.current) {
      setMeasurePoints((atuais) => [...atuais, coordinates]);
      return;
    }
    // Street view on: a tap looks for a picture there, off the orange lines too.
    if (streetViewRef.current) {
      handleStreetViewAt(coordinates);
      return;
    }

    setHintVisible(true);
    if (hintTimer.current) {
      clearTimeout(hintTimer.current);
    }
    hintTimer.current = setTimeout(() => setHintVisible(false), 3500);
  }, [handleStreetViewAt]);

  /**
   * The measuring tape read from a `ref`, not from state.
   *
   * If `handleTapEmpty` depended on `measuring`, its identity changed whenever
   * it was turned on or off — and `MapView` re-rendered because of it.
   */
  const measuringRef = useRef(false);
  measuringRef.current = measuring;

  // Without this, leaving the screen with the hint counting left a stray timer.
  useEffect(() => () => {
    if (hintTimer.current) {
      clearTimeout(hintTimer.current);
    }
  }, []);

  const handleStartNavigation = useCallback(() => {
    // Navigation always follows the GPS. A route planned from somewhere else
    // is redrawn from where the person really is at the first reading.
    setRouteOrigin(null);
    announced.current.clear();
    offRouteStrikes.current = 0;
    setSelectedPlace(null);
    setStepsVisible(false);
    setProgressIndex(0);
    carReached.current = false;
    if (destination && userLocationRef.current && settings.suggestOnOpen) {
      recordTrip(userLocationRef.current, destination);
    }
    // Setting off by car next to the parked car: it is being driven.
    const aqui0 = userLocationRef.current;
    const parked = parkedCarNow();
    if (
      settings.travelMode === 'driving' &&
      parked &&
      aqui0 &&
      !route?.walkToCar &&
      distanceMeters(aqui0, parked.coordinates) <= PARKED_WALK_MIN_M
    ) {
      forgetParkedCar();
    }
    const walk0 = route?.walkToCar && aqui0
      ? distanceMeters(aqui0, route.walkToCar.car) * WALK_DETOUR
      : null;
    setWalkingToCar(walk0 !== null && walk0 > CAR_REACHED_M ? Math.round(walk0) : null);

    // What is left is worked out now, with the position at hand. Without this
    // the panel started at zero and only corrected itself on the first GPS
    // reading — which, with the person standing still waiting to set off,
    // might never come. That is what showed "1 min · 0 m" on a route of
    // kilometres.
    if (route && route.coordinates.length > 0) {
      const aqui = userLocationRef.current;
      const inicio = aqui ? locateOnRoute(route.coordinates, aqui).index : 0;
      const faltam = distanceAlong(route.coordinates, inicio, route.coordinates.length - 1);

      setRemaining({
        meters: faltam + (route.walkToCar?.meters ?? 0),
        seconds:
          (route.distanceMeters > 0
            ? route.durationSeconds * (faltam / route.distanceMeters)
            : route.durationSeconds) + (route.walkToCar?.seconds ?? 0),
      });
    }

    // Say the first instruction at once, as Maps does. Before, the voice only
    // spoke 400 m before the first manoeuvre: on a long road it stayed silent
    // for kilometres, and the start looked like the voice had not come on.
    const primeiro = route?.steps[0];
    if (settings.voiceGuidance && walk0 !== null && walk0 > CAR_REACHED_M) {
      speak(t().parked.walkVoice(formatDistanceSpoken(Math.round(walk0))));
    } else if (settings.voiceGuidance && primeiro?.instruction) {
      const aqui = userLocationRef.current;
      speak(
        `${primeiro.instruction}.`,
        primeiro.streetName && namesArePortuguese(aqui) ? [primeiro.streetName] : [],
      );
    }

    setNavCameraFree(false);
    setNavigating(true);
    if (settings.notifyDirections) {
      void prepareNavNotices();
    }
  }, [
    route,
    settings.voiceGuidance,
    settings.travelMode,
    destination,
    settings.suggestOnOpen,
    settings.notifyDirections,
  ]);


  // The engine is woken when a destination is chosen, so it is ready by the
  // time "Start" is pressed (`warmUpVoice`).
  useEffect(() => {
    if (destination && settings.voiceGuidance) {
      warmUpVoice();
    }
  }, [destination, settings.voiceGuidance]);

  /**
   * Over the road's limit: said once, as Waze does with its chime, and then not
   * again for a minute. The sign turning red does the rest — a voice repeating
   * the limit every second would be switched off on the first trip.
   */
  useEffect(() => {
    if (!navigating || !settings.speedLimitAlerts || !settings.voiceGuidance) {
      return;
    }
    if (roadLimit === null || speedKmh === null) {
      return;
    }
    if (speedKmh <= roadLimit + SPEED_OVER_LIMIT_KMH) {
      return;
    }
    const agora = Date.now();
    if (agora - lastLimitWarning.current < LIMIT_WARNING_EVERY_MS) {
      return;
    }
    lastLimitWarning.current = agora;
    speak(t().navigation.overLimitVoice(roadLimit));
  }, [navigating, settings.speedLimitAlerts, settings.voiceGuidance, roadLimit, speedKmh]);

  const handleStopNavigation = useCallback(() => {
    setNavigating(false);
    setWalkingToCar(null);
    setNextStep(null);
    setThenStep(null);
    setRoadLimit(null);
    setNavCameraFree(false);
    setRecalculating(false);
    stopSpeaking();
  }, []);

  /**
   * The GPS button: one tap centres once, two taps make the camera move with
   * the person.
   *
   * **A single tap acts at once, without waiting to see if another follows.**
   * Waiting three hundred milliseconds for a second tap that hardly ever comes
   * made the most used action feel slow to serve the least used. So the second
   * tap promotes what the first already did: the first takes the camera to the
   * position, the second tells it to stay there.
   *
   * With following on, any tap turns it off. The button is lit, you press it and
   * it goes off — what one expects from a lit button, and no need to hit another
   * double tap to undo it.
   */
  const handleLocatePress = useCallback(() => {
    // Navigation has its own following, which turns the map with the heading.
    // Here the button only ties the camera to the car again after the map was
    // dragged to peek at what comes next.
    if (navigating) {
      mapRef.current?.followAgain();
      setNavCameraFree(false);
      return;
    }

    const agora = Date.now();
    const duplo = agora - lastLocateTap.current < DOUBLE_TAP_MS;
    // Zero and not `now`: otherwise the third tap in a row counted as a second
    // double tap, and three taps in a row turned following on and off without
    // anyone understanding why.
    lastLocateTap.current = duplo ? 0 : agora;

    // On a transport trip the camera follows the person from the start: the
    // button brings it back to them, and never turns following off — a tap
    // there turned it off and seemed to do nothing (author's report).
    if (guiding) {
      if (followUser) {
        mapRef.current?.followAgain();
      } else {
        setFollowUser(true);
        if (!lastFixIsFresh()) {
          holdFollowUntilFresh();
        }
      }
      return;
    }

    if (followUser) {
      setFollowUser(false);
      releaseFollowHold();
      return;
    }

    if (duplo) {
      setFollowUser(true);
      // Only when the last fix is old: a recent one is already where one is.
      if (!lastFixIsFresh()) {
        holdFollowUntilFresh();
      }
      return;
    }

    // Do not centre on what is in state: ask the service, which only returns
    // the stored position if it is still recent and fetches a new one if not.
    // That is what stops the map going to a place one has already been after
    // the app passed through the background — see `getBestPosition`.
    void (async () => {
      const posicao = await getBestPosition();
      if (!posicao) {
        // Doing nothing is the worst this button could do: whoever presses it is
        // left not knowing whether the app heard. Indoors the GPS really is slow,
        // and saying so saves the person pressing and waiting for nothing.
        setPlacesError(t().errors.locationUnavailable);
        return;
      }
      userLocationRef.current = posicao;
      setUserLocation(posicao);
      mapRef.current?.recenter(posicao);
    })();
  }, [navigating, followUser, guiding, holdFollowUntilFresh]);

  /**
   * Choosing a destination turns following off.
   *
   * With a destination chosen, the map frames the whole route — and a camera
   * tied to the person undid that framing on the first GPS reading. Whoever
   * chooses a destination wants to see the way, not their own dot.
   */
  useEffect(() => {
    if (destination || navigating) {
      setFollowUser(false);
    }
  }, [destination, navigating]);

  const placesById = useMemo(() => {
    const index = new Map<number, Place>();
    for (const place of places) {
      index.set(place.id, place);
    }
    return index;
  }, [places]);

  /**
   * A tap on one of the map's own pins: open it at once with what the tile
   * knows, then fill in hours, phone and website with one small Overpass query.
   */
  /**
   * **A double tap on a pin goes straight to directions** (author's request,
   * November 2026): the first tap opens the card, the second — on the same
   * place, within `PIN_DOUBLE_TAP_MS` — makes it the destination, as the
   * card's Directions button would. Wider than the locate button's window:
   * a finger on a small pin is slower than on a big button.
   */
  const lastPinTap = useRef<{ key: string; at: number } | null>(null);
  const pinDoubleTap = useCallback((place: Place): boolean => {
    const key = `${place.coordinates.latitude.toFixed(5)},${place.coordinates.longitude.toFixed(5)}`;
    const now = Date.now();
    const before = lastPinTap.current;
    if (before && before.key === key && now - before.at < PIN_DOUBLE_TAP_MS) {
      lastPinTap.current = null;
      setWaypoints([]);
      setDestination(place);
      setSelectedPlace(null);
      setDroppedPin(null);
      return true;
    }
    lastPinTap.current = { key, at: now };
    return false;
  }, []);

  const handleTilePoiPress = useCallback((place: Place) => {
    if (pinDoubleTap(place)) {
      return;
    }
    setSelectedPlace(place);
    void placeDetails(place).then((full) => {
      if (!full) {
        return;
      }
      setSelectedPlace((current) =>
        current && current.id === place.id
          ? { ...current, ...full, id: place.id, coordinates: place.coordinates }
          : current,
      );
    });
  }, [pinDoubleTap]);

  const handlePlacePress = useCallback(
    (placeId: number) => {
      const place = placesById.get(placeId);
      if (place && pinDoubleTap(place)) {
        return;
      }
      if (place) {
        setSelectedPlace(place);
        // A pin from the country's file carries hours, phone and website but
        // not the photo tags: those come from the same small Overpass query the
        // tile pins use, only for the photos (`placePhotos`).
        if (!place.details?.photoTags) {
          void placeDetails(place).then((full) => {
            const photoTags = full?.details?.photoTags;
            if (!photoTags) {
              return;
            }
            setSelectedPlace((current) =>
              current && current.id === place.id
                ? { ...current, details: { ...current.details, photoTags } }
                : current,
            );
          });
        }
      }
    },
    [placesById, pinDoubleTap],
  );

  /**
   * Long press on the map: drops a pin there and opens its card.
   *
   * The card shows at once, with the coordinates, and the address comes later —
   * so there is no waiting for Nominatim to be able to draw the route.
   */
  const handleDropPin = useCallback((coordinates: Coordinates) => {
    // **On a place the person saved, the pin says which** (author's photo,
    // November 2026: a pin on their own house read "Point on the map"): Home,
    // Work or a saved place within `PIN_SAVED_M`, with its address.
    const saved = savedNear(coordinates, PIN_SAVED_M, favouritesRef.current);
    const fallback: Place = {
      // Negative id so it never clashes with OpenStreetMap's.
      id: -Date.now(),
      name: saved?.name ?? t().search.mapPoint,
      address:
        saved?.place.address ||
        `${coordinates.latitude.toFixed(5)}, ${coordinates.longitude.toFixed(5)}`,
      coordinates,
    };

    setDroppedPin(coordinates);
    setSelectedPlace(fallback);
    setCategory(null);

    if (saved?.place.address) {
      return;
    }

    void (async () => {
      const found = await reverseGeocode(coordinates);
      if (!found) {
        return;
      }
      // **A dropped pin is a point, not the business there** (author's report,
      // November 2026): Nominatim's reverse answers with the nearest object,
      // and the pin came out as "Bento Barbearias", with its icon and phone.
      // Only the address is kept, as Maps does: the street and number as the
      // title, the rest under it.
      const { title, rest } = addressOf(found);
      // Only replaced if the person is still looking at this same pin.
      setSelectedPlace((current) =>
        current?.id === fallback.id
          ? {
              ...fallback,
              // A saved place keeps its name; the address goes under it.
              name: saved ? fallback.name : title || fallback.name,
              address: saved ? [title, rest].filter(Boolean).join(', ') || fallback.address : rest || fallback.address,
            }
          : current,
      );
    })();
  }, []);

  const handleSearchSelect = useCallback((place: Place) => {
    setCategory(null);
    setSelectedPlace(null);
    setDroppedPin(null);
    // New destination, new trip: the previous route's stops have nothing to
    // do with this one.
    setWaypoints([]);
    setDestination(place);
  }, []);

  /**
   * A location sent by another app: "Open in maps" in WhatsApp, Contacts,
   * Calendar, a web page (`geo:` links), or a navigation request
   * (`google.navigation:`). Registered in `app.json` (`intentFilters`).
   *
   * It becomes the destination, as if picked in the search: the route panel
   * opens ready for "Start". A point without a name gets its address from
   * Nominatim afterwards, like a dropped pin; a text is searched once.
   *
   * Both ways in are needed: `getInitialURL` when the link started the app,
   * the `url` event when it was already open (Expo's activity is singleTask).
   */
  useEffect(() => {
    const open = (url: string | null) => {
      // The system's "update downloaded" notice (`DownloadDoneReceiver.kt`).
      if (url?.startsWith('palmmap://atualizacao')) {
        resumeUpdate();
        return;
      }
      const link = url ? parseGeoLink(url) : null;
      if (!link) {
        return;
      }
      if (link.coordinates) {
        const coordinates = link.coordinates;
        const place: Place = {
          id: -Date.now(),
          name: link.label || t().search.mapPoint,
          address: `${coordinates.latitude.toFixed(5)}, ${coordinates.longitude.toFixed(5)}`,
          coordinates,
        };
        if (link.label) {
          handleSearchSelect(place);
          return;
        }
        // The address is asked first and the destination set once: changing
        // it afterwards would ask OSRM for the same route a second time. Four
        // seconds at most, then the coordinates do as the name.
        const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000));
        void Promise.race([reverseGeocode(coordinates).catch(() => null), timeout]).then(
          (found) => handleSearchSelect(found ? { ...found, id: place.id, coordinates } : place),
        );
        return;
      }
      if (link.query) {
        const query = link.query;
        void searchPlaces(query, 1)
          .then((found) => {
            if (found[0]) {
              handleSearchSelect(found[0]);
            } else {
              Alert.alert(t().search.linkNotFound(query));
            }
          })
          .catch(() => Alert.alert(t().search.linkNotFound(query)));
      }
    };
    void Linking.getInitialURL().then(open).catch(() => undefined);
    const subscription = Linking.addEventListener('url', (event) => open(event.url));
    return () => subscription.remove();
  }, [handleSearchSelect, resumeUpdate]);

  /**
   * Adds a stop to the existing route.
   *
   * It goes at the end of the list, before the destination: the natural order
   * for someone adding places along the way. Reordering would be one more screen
   * for little use.
   */
  const handleAddWaypoint = useCallback((place: Place) => {
    // The destination is not a stop on the way to itself.
    if (destination && isSamePlace(destination, place)) {
      return;
    }
    setWaypoints((atuais) =>
      atuais.some((w) => isSamePlace(w, place)) ? atuais : [...atuais, place],
    );
    setSelectedPlace(null);
    setDroppedPin(null);
  }, [destination]);

  /**
   * Draws the way to a stop, from the transport panel.
   *
   * The travel mode is not touched here on purpose: someone catching the bus
   * usually walks, but may cycle or leave the car nearby. Changing the setting
   * behind the person's back would be deciding for them.
   */
  // Switching to the transport map draws the stops already in view, without
  // waiting for the map to move.
  useEffect(() => {
    const current = viewport.current;
    if (!isTransitMap(settings.mapType) || !current || current.zoom < STOPS_MAP_MIN_ZOOM) {
      setMapStops([]);
      return;
    }
    let cancelled = false;
    void stopsInBounds(current.bounds)
      .then((found) => {
        if (!cancelled) {
          setMapStops(found);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [settings.mapType]);

  // The timetables for the area (metro, train, Metro Sul do Tejo) arrive on
  // their own the first time the transport map opens there — see
  // `ensureFeedsFor`. Without this the metro "did not exist" until someone
  // found the download in Settings.
  useEffect(() => {
    if (!isTransitMap(settings.mapType) || !perto) {
      return;
    }
    const [lat, lon] = perto.split(',').map(Number);
    void ensureFeedsFor({ latitude: lat, longitude: lon });
  }, [settings.mapType, perto]);

  /** What the transport map draws: the stops in view plus the panel's list. */
  const mapStopsShown = useMemo(() => {
    const byId = new Map<string, TransitStop>();
    for (const stop of [...transitStops, ...mapStops]) {
      if (!byId.has(stop.id)) {
        byId.set(stop.id, stop);
      }
    }
    return [...byId.values()];
  }, [transitStops, mapStops]);

  /*
    The lists handed to the map are kept the same array while nothing in them
    changes. The map turns each into GeoJSON text only when its list changes;
    a list rebuilt on every render here — every GPS reading — redid that work
    for nothing.
  */
  const mapAlternatives = useMemo(
    () => (navigating ? [] : routeOptions.filter((_, i) => i !== routeIndex)),
    [navigating, routeOptions, routeIndex],
  );
  /** An alternative tapped on the map becomes the chosen route, as in Maps. */
  const handleAlternativePress = useCallback(
    (alt: Route) => {
      const i = routeOptions.indexOf(alt);
      if (i >= 0) {
        setRouteIndex(i);
      }
    },
    [routeOptions],
  );
  /**
   * A line chosen in the search ("3601"): its directions, loaded once, and
   * which one is shown. Drawn through `lineJourneyShown`, like a line tapped
   * at a stop.
   */
  const handleSelectLine = useCallback((line: TransitLineInfo) => {
    setSelectedPlace(null);
    setSelectedVehicleId(null);
    setTransitVisible(false);
    setSelectedStopId(null);
    setSelectedStationId(null);
    setLineJourneyShown(null);
    setLineShown({ line, directions: [], index: 0, loading: true, error: null });
    lineDirections(line)
      .then((directions) =>
        setLineShown((now) =>
          now && now.line.id === line.id ? { ...now, directions, loading: false } : now,
        ),
      )
      .catch((e: unknown) =>
        setLineShown((now) =>
          now && now.line.id === line.id
            ? {
                ...now,
                loading: false,
                error: e instanceof Error ? e.message : t().transit.journeyUnavailable,
              }
            : now,
        ),
      );
  }, []);
  const shownDirection = lineShown?.directions[lineShown.index] ?? null;
  useEffect(() => {
    if (!lineShown || !shownDirection || transitVisible) {
      return;
    }
    setLineJourneyShown({
      line: lineShown.line.short,
      headsign: shownDirection.headsign,
      colour: lineShown.line.colour,
      stops: shownDirection.stops,
      alightIndex: null,
      shape: shownDirection.shape,
    });
    mapRef.current?.frame(
      shownDirection.shape.length >= 2
        ? shownDirection.shape
        : shownDirection.stops.map((x) => x.coordinates),
    );
    // When the direction changes, and again on coming back from a stop opened
    // from the list (closing that panel clears the drawing) — not on every redraw.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownDirection, transitVisible]);
  // A place or a route takes the bottom of the screen: the line gives way.
  useEffect(() => {
    if (selectedPlace || destination) {
      setLineShown(null);
    }
  }, [selectedPlace, destination]);
  const closeLine = useCallback(() => {
    setLineShown(null);
    setLineJourneyShown(null);
  }, []);
  const mapWaypoints = useMemo(() => waypoints.map((w) => w.coordinates), [waypoints]);
  /** A line tapped in the stop panel: the map shows its stops and its way. */
  const [lineJourneyShown, setLineJourneyShown] = useState<LineJourney | null>(null);

  /**
   * A bus tapped on the map (author's request, November 2026): its way from
   * where it is, the stop it is at or heads to, and when it reaches the next.
   * The bus keeps moving with each refresh of the list; when it drops out of
   * it (off the transport map, or silent past `VEHICLE_MAX_AGE_S`) the last
   * known one stays, and the panel's "position from N ago" says how old it is.
   */
  const lastVehicle = useRef<LiveVehicle | null>(null);
  /** The bus as brought by the panel's refresh button, between list refreshes. */
  const [freshVehicle, setFreshVehicle] = useState<LiveVehicle | null>(null);
  const [busRefreshing, setBusRefreshing] = useState(false);
  const [busRefreshNote, setBusRefreshNote] = useState<string | null>(null);
  const shownVehicle = useMemo(() => {
    if (!selectedVehicleId) {
      lastVehicle.current = null;
      return null;
    }
    // The newest report of this bus, wherever it came from.
    for (const v of [mapVehicles.find((x) => x.id === selectedVehicleId), freshVehicle]) {
      if (
        v &&
        v.id === selectedVehicleId &&
        (!lastVehicle.current ||
          lastVehicle.current.id !== v.id ||
          v.reportedAt >= lastVehicle.current.reportedAt)
      ) {
        lastVehicle.current = v;
      }
    }
    return lastVehicle.current;
  }, [mapVehicles, freshVehicle, selectedVehicleId]);
  const [busTrip, setBusTrip] = useState<{
    trip: VehicleTrip | null;
    loading: boolean;
    error: string | null;
  }>({ trip: null, loading: false, error: null });
  // The way, stops and timetable: loaded once per trip the bus runs — a bus
  // that ends its trip and starts another loads the new one.
  const busTripKey = shownVehicle ? `${shownVehicle.patternId}|${shownVehicle.tripId}` : null;
  useEffect(() => {
    const v = lastVehicle.current;
    if (!busTripKey || !v) {
      setBusTrip({ trip: null, loading: false, error: null });
      return;
    }
    let cancelled = false;
    setBusTrip((before) => ({ trip: before.trip, loading: before.trip === null, error: null }));
    vehicleTrip(v)
      .then((trip) => {
        if (cancelled) {
          return;
        }
        setBusTrip({ trip, loading: false, error: null });
        if (v.operator && v.operator !== 'cm') {
          // A stored timetable has no shape: its stops joined in a row, then
          // the streets through them once OSRM answers (`roadLine`).
          void roadLine(trip.stops.map((s) => s.coordinates)).then((line) => {
            if (line && !cancelled) {
              setBusTrip({ trip: { ...trip, shape: line }, loading: false, error: null });
            }
          });
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setBusTrip({
            trip: null,
            loading: false,
            error: e instanceof Error ? e.message : t().transit.journeyUnavailable,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [busTripKey]);
  const busProgress = useMemo(
    () => (busTrip.trip && shownVehicle ? vehicleProgress(busTrip.trip, shownVehicle) : null),
    [busTrip.trip, shownVehicle],
  );
  /**
   * The panel's refresh button: the fleet's list asked now (author's request).
   * The same 1.1 MB request as the map's refresh, so it goes out once at a
   * time; when the map shows buses, the whole list is updated with it.
   */
  const handleBusRefresh = useCallback(async () => {
    const id = selectedVehicleId;
    if (!id) {
      return;
    }
    setBusRefreshing(true);
    setBusRefreshNote(null);
    try {
      // The operators the view shows, and always the open bus's own.
      const which = { ...operatorsFromKey(vehicleOperators), [operatorOfId(id)]: true };
      const lista = await liveVehicles(which);
      const before = lastVehicle.current?.reportedAt ?? 0;
      const found = lista.find((v) => v.id === id) ?? null;
      setFreshVehicle(found);
      if (isTransitMap(settings.mapType) && settings.showVehicles && vehicleZoomOk) {
        setVehicles((before) =>
          mergeVehicles(before, lista, operatorsFromKey(vehicleOperators)),
        );
      }
      if (!found || found.reportedAt <= before) {
        setBusRefreshNote(t().transit.vehicleNoNews);
      }
    } catch (e: unknown) {
      setBusRefreshNote(e instanceof Error ? e.message : t().transit.vehicleNoNews);
    } finally {
      setBusRefreshing(false);
    }
  }, [selectedVehicleId, settings.mapType, settings.showVehicles, vehicleZoomOk, vehicleOperators]);

  const handleVehiclePress = useCallback((vehicleId: string) => {
    setFreshVehicle(null);
    setBusRefreshNote(null);
    setTransitVisible(false);
    setSelectedStopId(null);
    setSelectedStationId(null);
    setLineJourneyShown(null);
    setSelectedVehicleId(vehicleId);
  }, []);
  const journeyStops = useMemo<TransitStop[] | null>(
    () =>
      lineJourneyShown
        ? lineJourneyShown.stops.map((s) => ({
            id: s.id,
            name: s.name,
            locality: '',
            coordinates: s.coordinates,
            lines: [],
            connections: [],
            patterns: [],
            meters: 0,
          }))
        : null,
    [lineJourneyShown],
  );
  const journeyLine = useMemo(
    () =>
      busProgress && busTrip.trip && busProgress.shapeAhead.length >= 2
        ? { coordinates: busProgress.shapeAhead, colour: busTrip.trip.colour }
        : lineJourneyShown && lineJourneyShown.stops.length >= 2
        ? {
            coordinates:
              lineJourneyShown.shape && lineJourneyShown.shape.length >= 2
                ? lineJourneyShown.shape
                : lineJourneyShown.stops.map((s) => s.coordinates),
            colour: lineJourneyShown.colour,
          }
        : null,
    [lineJourneyShown, busProgress, busTrip.trip],
  );
  const guidePaths = useMemo(
    () =>
      shownGuide
        ? shownGuide.legs.map((leg) =>
            leg.type === 'walk'
              ? { coordinates: leg.path, walk: true }
              : { coordinates: leg.path, walk: false },
          )
        : null,
    [shownGuide],
  );
  /*
    The blue dot on the road or line being travelled, as Maps (author's photo,
    November 2026: on the bus by Almada Forum the dot sat beside the road, and
    "I'm a perfectionist"). Only when the GPS is within a few metres of it —
    farther, the person really is somewhere else, and the dot says so. A ride
    allows more (a bus shape is drawn down the middle of a wide road, and GPS in
    a bus is poor) than a walk or a car route.
  */
  const snappedLocation = useMemo(() => {
    if (!userLocation) {
      return null;
    }
    if (navigating && walkingToCar === null && route) {
      // Only around where navigation placed the person (`progressIndex`, the
      // windowed `locateOnRoute`): not a scan of the whole route each second,
      // and never the other pass of a road ridden there and back.
      const s = snapToLine(
        route.coordinates.slice(Math.max(0, progressIndex - 2), progressIndex + 3),
        userLocation,
      );
      const limit = settings.travelMode === 'walking' ? 20 : 40;
      return s && s.meters <= limit && s.meters > 1 ? s.point : null;
    }
    if (guiding && guidePaths) {
      let best: { point: Coordinates; meters: number } | null = null;
      // The step under way only: riding, the first walk's pavement beside the
      // bus line is not where one is.
      const current = guidePaths[guideStep.leg];
      for (const path of current ? [current] : []) {
        const s = snapToLine(path.coordinates, userLocation);
        if (s && s.meters <= (path.walk ? 20 : 60) && (!best || s.meters < best.meters)) {
          best = s;
        }
      }
      return best && best.meters > 1 ? best.point : null;
    }
    return null;
  }, [userLocation, navigating, walkingToCar, route, progressIndex, settings.travelMode, guiding, guidePaths, guideStep.leg]);

  const mapTransitStops = useMemo(() => {
    if (shownGuide) {
      // Every stop the trip rides through, as Maps marks them.
      return shownGuide.legs.flatMap((leg) =>
        leg.type === 'ride'
          ? leg.stops.map((s) => ({
              id: s.id,
              name: s.name,
              locality: '',
              coordinates: s.coordinates,
              lines: [],
              connections: [],
              patterns: [],
              meters: 0,
            }))
          : [],
      );
    }
    if (busProgress && busTrip.trip) {
      // Where the tapped bus started, and the stops it has still to call at.
      const all = busTrip.trip.stops;
      const shown = busProgress.nextIndex > 0 ? [all[0], ...all.slice(busProgress.nextIndex)] : all;
      // A passed stop tapped in the panel's list shows too.
      const tapped = all.find((x) => x.id === selectedStopId);
      if (tapped && !shown.includes(tapped)) {
        shown.push(tapped);
      }
      return shown.map((s) => ({
        id: s.id,
        name: s.name,
        locality: '',
        coordinates: s.coordinates,
        lines: [],
        connections: [],
        patterns: [],
        meters: 0,
      }));
    }
    const trip = transitTrips?.[transitTripIndex];
    if (!trip) {
      return journeyStops ?? mapStopsShown;
    }
    return [trip.from, ...changesOf(trip).flatMap((c) => [c.at, c.boardAt]), trip.to];
  }, [
    shownGuide,
    transitTrips,
    transitTripIndex,
    mapStopsShown,
    journeyStops,
    busProgress,
    busTrip.trip,
    selectedStopId,
  ]);

  /**
   * The panel's list, with the stop tapped on the map at the top when it is
   * not already among the nearest — otherwise tapping a stop a few streets
   * away opened a panel that did not show it.
   */
  const favouriteStops = useFavouriteStops();
  const sheetStops = useMemo(() => {
    if (!selectedStopId || transitStops.some((s) => s.id === selectedStopId)) {
      return transitStops;
    }
    // A favourite opened from the Saved screen may be on no list yet.
    const tapped =
      mapStops.find((s) => s.id === selectedStopId) ??
      favouriteStops.find((s) => s.id === selectedStopId) ??
      (pickedStop?.id === selectedStopId ? pickedStop : undefined);
    return tapped ? [tapped, ...transitStops] : transitStops;
  }, [transitStops, mapStops, favouriteStops, pickedStop, selectedStopId]);

  /** A tap on a stop opens its times straight away, without the clock button. */
  // A tapped stop or station opens the panel on that one alone (author's
  // request, November 2026: the list of everything nearby, behind a clock
  // button, was not used — the button is gone).
  const handleStopPress = useCallback((stopId: string) => {
    setSelectedVehicleId(null);
    setSelectedStationId(null);
    setLineJourneyShown(null);
    setSelectedStopId(stopId);
    setTransitVisible(true);
  }, []);

  const handleStationPress = useCallback((stationId: string) => {
    setSelectedVehicleId(null);
    setSelectedStopId(null);
    setLineJourneyShown(null);
    setSelectedStationId(stationId);
    setTransitVisible(true);
  }, []);

  // Where "my location" is, in words: one Nominatim request per destination
  // (rounded to about ten metres, so the service's cache answers repeats).
  useEffect(() => {
    if (!destination || routeOrigin) {
      return;
    }
    const aqui = userLocationRef.current;
    if (!aqui) {
      return;
    }
    let cancelled = false;
    void reverseGeocode({
      latitude: Math.round(aqui.latitude * 10000) / 10000,
      longitude: Math.round(aqui.longitude * 10000) / 10000,
    }).then((place) => {
      if (!cancelled) {
        // The first part of the address that is not a house number: the street.
        const rua = place?.address
          ?.split(',')
          .map((part) => part.trim())
          .find((part) => part && !/^\d+[A-Za-z]?$/.test(part));
        setHereName(rua || place?.name || null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [destination, routeOrigin, hasLocation]);

  const handleGoToStop = useCallback((stop: TransitStop) => {
    setTransitVisible(false);
    setSelectedStopId(null);
    // New destination, new trip: the previous route's stops have nothing to
    // do with this one.
    setWaypoints([]);
    setSelectedPlace(null);
    setDroppedPin(null);
    setDestination({
      id: -Date.now(),
      name: stop.name,
      address: stop.locality ? `${t().route.busStop}, ${stop.locality}` : t().route.busStop,
      coordinates: stop.coordinates,
      category: t().route.busStop,
    });
  }, []);

  const handleRouteToSelected = useCallback(() => {
    if (selectedPlace) {
      // As with search: new destination, new trip. Without this, the route to the
      // new place was still forced through the old route's stop.
      setWaypoints([]);
      setDestination(selectedPlace);
      setSelectedPlace(null);
      // The destination gets its own marker, so the pin goes.
      setDroppedPin(null);
    }
  }, [selectedPlace]);

  const handleClearRoute = useCallback(() => {
    setDestination(null);
    setRouteOrigin(null);
    setWaypoints([]);
    setRoute(null);
    setRouteError(null);
    setDroppedPin(null);
  }, []);

  // See the note by the panels, further down.
  /**
   * Each walking or cycling option's climb (`routeElevation`), asked once per
   * route — the chosen one first — and kept by the route it belongs to, so a
   * stale one never shows. Every option's, not only the chosen one's: on foot
   * the climb is part of each time, and "Fastest" must compare like with like.
   */
  const [elevations, setElevations] = useState<ReadonlyMap<Route, ElevationProfile>>(
    () => new Map(),
  );
  useEffect(() => {
    if (!route || navigating || (settings.travelMode !== 'walking' && settings.travelMode !== 'cycling')) {
      return;
    }
    let cancelled = false;
    // Cycling shows only the chosen route's profile (Valhalla's bike already
    // slows on hills): the others' would be requests for nothing.
    const asked =
      settings.travelMode === 'walking' ? [route, ...routeOptions.filter((r) => r !== route)] : [route];
    for (const r of asked) {
      void routeElevation(r, () => !cancelled).then((profile) => {
        if (!cancelled && profile) {
          setElevations((known) => {
            const next = new Map([...known].filter(([k]) => asked.includes(k)));
            next.set(r, profile);
            return next;
          });
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [route, routeOptions, navigating, settings.travelMode]);
  const routeProfile = route ? elevations.get(route) ?? null : null;
  routeProfileRef.current = routeProfile;

  /**
   * Android's back button closes what is on top, one thing at a time, as in
   * Maps — it used to leave the app with a card or a route open, and the
   * person came back to an app that seemed to have forgotten. The screens
   * that are `Modal`s (Settings, Saved, layers…) take it themselves, through
   * their `onRequestClose`. Only with nothing left open does Android get it
   * (to leave the app). A ref, so the listener is added once and always sees
   * the latest state.
   */
  const backRef = useRef<() => boolean>(() => false);
  backRef.current = () => {
    if (pinHomeWork) {
      setPinHomeWork(null);
      return true;
    }
    if (searchFocused) {
      setSearchBlurRequest((n) => n + 1);
      return true;
    }
    if (navigating) {
      handleStopNavigation();
      return true;
    }
    // The panel on screen first — the one opened last (`topPanel`) — and the
    // one underneath at the next press.
    switch (topPanel) {
      case 'guide':
        // Back leaves the trip running behind the map, as Maps; the ✕ ends it.
        setGuideMinimised(true);
        return true;
      case 'vehicle':
        setSelectedVehicleId(null);
        setSelectedStopId(null);
        return true;
      case 'stop':
        setTransitVisible(false);
        setSelectedStopId(null);
        setSelectedStationId(null);
        setLineJourneyShown(null);
        return true;
      case 'line':
        closeLine();
        return true;
      case 'place':
        setSelectedPlace(null);
        setDroppedPin(null);
        return true;
      case 'route':
        handleClearRoute();
        return true;
      case 'measure':
        setMeasuring(false);
        setMeasurePoints([]);
        return true;
      default:
        break;
    }
    if (droppedPin) {
      setDroppedPin(null);
      return true;
    }
    if (measuring) {
      setMeasuring(false);
      setMeasurePoints([]);
      return true;
    }
    // A minimised trip, nothing else open: back to the trip, not out of the app.
    if (guiding && guideMinimised) {
      setGuideMinimised(false);
      return true;
    }
    return false;
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => backRef.current());
    return () => sub.remove();
  }, []);

  const closeMapMenu = useCallback(() => setMapMenu(null), []);
  const closeKeysHelp = useCallback(() => setKeysHelpVisible(false), []);

  /** What a line of the map's right-click menu does (web). */
  const handleMapMenu = useCallback(
    (action: MapMenuAction, at: Coordinates) => {
      switch (action) {
        case 'copy': {
          const text = `${at.latitude.toFixed(5)}, ${at.longitude.toFixed(5)}`;
          void navigator.clipboard
            ?.writeText(text)
            .then(() => showToast(t().mapMenu.copied))
            .catch(() => undefined);
          break;
        }
        case 'directionsFrom':
          // The Directions screen opens with this point as the start, the
          // point named as soon as its address comes.
          void namedPoint(at).then((from) => {
            setRouteOrigin(from);
            setDirectionsVisible(true);
          });
          break;
        case 'directionsTo':
          void namedPoint(at).then((to) => {
            setRouteOrigin(null);
            handleSearchSelect(to);
          });
          break;
        case 'streetView':
          showStreetPicture(pictureNear(at, undefined, settingsRef.current.streetViewSource));
          break;
        case 'measure':
          setMeasuring(true);
          setMeasurePoints([at]);
          break;
      }
    },
    [handleSearchSelect, namedPoint, showStreetPicture],
  );

  /**
   * Keyboard shortcuts on a computer (web), as a maps page has: "/" searches,
   * Esc closes what is on top (as Android's back), + and − zoom, D
   * directions, M map type and layers, G my location, S saved, T transit, ?
   * the list. Letters do nothing while typing, with a modifier held, or under
   * a full-screen sheet (a dialog on the page: its own Esc closes it).
   */
  const keyActions = useRef<(key: string) => boolean>(() => false);
  keyActions.current = (key: string) => {
    const covered = typeof document !== 'undefined' && document.querySelector('[aria-modal="true"]') !== null;
    // The right-click menu and the shortcuts list keep the keys to themselves
    // (their own Esc closes them).
    if (mapMenu || keysHelpVisible) {
      return false;
    }
    if (key === 'Escape') {
      return !covered && backRef.current();
    }
    if (covered || navigating) {
      return false;
    }
    switch (key) {
      case '/':
        setSearchFocusAsk((n) => n + 1);
        return true;
      case '+':
      case '=':
        mapRef.current?.zoomBy(1);
        return true;
      case '-':
      case '_':
        mapRef.current?.zoomBy(-1);
        return true;
      case 'd':
      case 'D':
        setDirectionsVisible(true);
        return true;
      case 'm':
      case 'M':
        setLayersVisible(true);
        return true;
      case 'g':
      case 'G':
        handleLocatePress();
        return true;
      case 's':
      case 'S':
        setSavedVisible(true);
        return true;
      case 't':
      case 'T':
        setNearbyVisible(true);
        return true;
      case '?':
        setKeysHelpVisible(true);
        return true;
      default:
        return false;
    }
  };
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const typing =
        !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      // While typing only Esc counts: it closes the search.
      if (typing && e.key !== 'Escape') {
        return;
      }
      if (keyActions.current(e.key)) {
        e.preventDefault();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  /**
   * How long to the open card's place in the chosen travel mode, for its
   * directions button ("🚗 12 min"), as Maps does: one light OSRM request when
   * the card opens (`getDuration`, the same queue and session cache as the
   * mode chips). Not for transport, whose planning is heavy, nor while
   * navigating.
   */
  const [cardTime, setCardTime] = useState<{
    placeId: number;
    time: {
      mode: 'driving' | 'walking' | 'cycling';
      distanceMeters: number;
      seconds: number;
      extraSeconds: number;
    };
  } | null>(null);
  useEffect(() => {
    const mode = osrmProfile(settings.travelMode);
    const from = userLocationRef.current;
    if (!selectedPlace || navigating || !mode || !from || distanceMeters(from, selectedPlace.coordinates) < 30) {
      // Not this time: no older one (another mode's) left on the button.
      setCardTime(null);
      return;
    }
    let cancelled = false;
    const place = selectedPlace;
    const car = mode === 'driving' ? carStartFor(from, place.coordinates) : null;
    void (async () => {
      try {
        const time = await getDuration(car ?? from, [], place.coordinates, mode, () => !cancelled, settings.bikeType);
        const walk = car ? await walkToCarFrom(from, car, () => !cancelled) : null;
        if (!cancelled) {
          setCardTime({
            placeId: place.id,
            time: {
              mode,
              distanceMeters: time.distanceMeters,
              seconds: time.durationSeconds,
              extraSeconds: walk?.seconds ?? 0,
            },
          });
        }
      } catch {
        // No time: the button says "Directions", as before.
      }
    })();
    return () => {
      cancelled = true;
    };
    // The place by its id: the card's details arriving later is the same place.
  }, [selectedPlace?.id, navigating, settings.travelMode, settings.bikeType, hasLocation, parkedCar]);

  /**
   * "Open now" on a category search: only the places whose OpenStreetMap
   * hours say they are open at this minute. Unknown hours are left out, as
   * in Maps — "open" is a promise.
   */
  const [openNowOnly, setOpenNowOnly] = useState(false);
  // Read again every minute while on: a shop closing at 19:00 goes at 19:00.
  const [openNowTick, setOpenNowTick] = useState(0);
  useEffect(() => {
    if (!openNowOnly || !category) {
      return;
    }
    const timer = setInterval(() => setOpenNowTick((n) => n + 1), 60000);
    return () => clearInterval(timer);
  }, [openNowOnly, category]);
  const shownPlaces = useMemo(() => {
    if (!category || !openNowOnly) {
      return places;
    }
    void openNowTick;
    const now = new Date();
    return places.filter((p) => {
      const week = parseOpeningHours(p.details?.openingHours);
      if (!week) {
        return false;
      }
      const status = openStatus(week, now);
      return status.kind === 'open' || status.kind === 'always';
    });
  }, [places, category, openNowOnly, openNowTick]);

  /**
   * The suggestion on opening (`tripHabits.ts`): worked out once, with the
   * first position, while nothing is open; gone for the session once tapped,
   * dismissed, or once anything else is chosen.
   */
  const [suggestion, setSuggestion] = useState<TripSuggestion | null>(null);
  const etaFor = useEta();
  const [suggestionTime, setSuggestionTime] = useState<string | null>(null);
  const suggestionTried = useRef(false);
  useEffect(() => {
    const here = userLocationRef.current;
    if (
      suggestionTried.current ||
      !settings.suggestOnOpen ||
      !hasLocation ||
      !here ||
      destination ||
      navigating ||
      guiding
    ) {
      return;
    }
    let cancelled = false;
    // Both stores read from the phone first: the first render has them empty.
    // A suggestion waved away is not offered again that day.
    void Promise.all([
      loadTripHabits(),
      loadHomeWork(),
      AsyncStorage.getItem(SUGGESTION_DISMISSED_KEY).catch(() => null),
    ]).then(([, , dismissed]) => {
      if (dismissed === new Date().toDateString()) {
        return;
      }
      if (cancelled) {
        return;
      }
      // Tried only once the work really ran: a change while loading (the
      // stored settings arriving) tries again instead of losing it.
      suggestionTried.current = true;
      const found = suggestTrip(here, homeWorkNow());
      if (!found) {
        return;
      }
      setSuggestion(found);
      const mode = osrmProfile(settings.travelMode);
      if (mode) {
        // The same time the route will show: learnt pace, bike model, and
        // by car the walk to the parked car.
        const car = mode === 'driving' ? carStartFor(here, found.place.coordinates) : null;
        void (async () => {
          const t = await getDuration(car ?? here, [], found.place.coordinates, mode, undefined, settings.bikeType);
          const walk = car ? await walkToCarFrom(here, car, () => true) : null;
          setSuggestionTime(
            formatDurationShort(etaFor(t.distanceMeters, t.durationSeconds, null, mode) + (walk?.seconds ?? 0)),
          );
        })().catch(() => undefined);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [hasLocation, destination, navigating, guiding, settings.travelMode, settings.bikeType, settings.suggestOnOpen]);
  // Anything chosen meanwhile takes its place; switched off, it goes.
  useEffect(() => {
    if (destination || navigating || guiding || !settings.suggestOnOpen) {
      setSuggestion(null);
    }
  }, [destination, navigating, guiding, settings.suggestOnOpen]);

  /**
   * Rain at the destination around the arrival (`weather.ts`, Open-Meteo):
   * asked once the trip's time is known — the route's, or the first transport
   * option's — and again only for another destination or a later arrival hour.
   */
  const [rainAhead, setRainAhead] = useState<{ destination: Place; rain: RainAt } | null>(null);
  const arrivalHour = (() => {
    const now = Date.now() / 1000;
    const trip = transitTrips?.[transitTripIndex];
    const seconds =
      settings.travelMode === 'transit'
        ? trip
          ? trip.reachAt - now
          : null
        : route
          ? route.durationSeconds + (route.walkToCar?.seconds ?? 0)
          : null;
    return seconds === null ? null : Math.floor((now + seconds) / 3600) * 3600;
  })();
  useEffect(() => {
    if (!destination || navigating || arrivalHour === null || !online || !settings.routeHints) {
      setRainAhead(null);
      return;
    }
    let cancelled = false;
    const target = destination;
    void rainAround(target.coordinates, arrivalHour + 1800)
      .then((rain) => {
        if (!cancelled) {
          setRainAhead(rain ? { destination: target, rain } : null);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [destination, navigating, arrivalHour, online, settings.routeHints]);

  /** The navigation banner while walking to the parked car. */
  const walkToCarStep = useMemo<RouteStep | null>(
    () =>
      route?.walkToCar
        ? {
            instruction: strings.parked.walkToCar,
            icon: 'walk',
            distanceMeters: route.walkToCar.meters,
            location: route.walkToCar.car,
            announce: false,
          }
        : null,
    [route, strings],
  );

  /*
    Turn-by-turn in the notification shade while the app is not on screen
    (`services/navNotice.ts`), as Maps: the next manoeuvre and how far, updated
    as the distance changes in steps (so not every second), and a heads-up
    once per manoeuvre when it is close. Back on screen, or the trip over,
    both go.
  */
  const shownStep = walkingToCar !== null ? walkToCarStep : nextStep;
  // The same distance the banner shows: to the car while walking to it.
  const shownMetres = walkingToCar ?? distanceToStep;
  const noticeMetres =
    shownMetres >= 1000
      ? Math.round(shownMetres / 100) * 100
      : shownMetres >= 200
        ? Math.round(shownMetres / 50) * 50
        : Math.round(shownMetres / 10) * 10;
  const approachedStep = useRef<RouteStep | null>(null);
  /** Whether a notice is up, so nothing is dismissed for nothing at every step. */
  const noticesUp = useRef(false);
  const lastPlainNotice = useRef('');
  useEffect(() => {
    if (!navigating || appActive || !settings.notifyDirections || !shownStep) {
      if (noticesUp.current) {
        clearNavNotices();
        lastPlainNotice.current = '';
        if (!guiding) {
          clearTripNotice();
        }
        noticesUp.current = false;
      }
      approachedStep.current = null;
      return;
    }
    noticesUp.current = true;
    // With our native module, the instruction carries a progress bar and the
    // time left, as Maps (author's request, 23 November 2026); without it, the
    // plain notice as before.
    const total = route?.distanceMeters ?? 0;
    const shownWithBar =
      tripNoticeAvailable() &&
      showTripNotice(
        t().guide.noticeChannel,
        `${formatDistance(noticeMetres)}, ${shownStep.instruction}`,
        `${formatDurationShort(remaining.seconds)}, ${formatDistance(remaining.meters)}`,
        total > 0 ? 1 - remaining.meters / total : null,
        formatDurationShort(remaining.seconds),
      );
    const plain = `${noticeMetres}|${shownStep.instruction}`;
    if (!shownWithBar && plain !== lastPlainNotice.current) {
      // The remaining time re-runs this every second: post only on a change.
      lastPlainNotice.current = plain;
      void showInstruction(formatDistance(noticeMetres), shownStep.instruction);
    }
    const near =
      settings.travelMode === 'driving' ? 250 : settings.travelMode === 'cycling' ? 120 : 50;
    if (approachedStep.current !== null && approachedStep.current !== shownStep) {
      // The manoeuvre it warned about is passed.
      clearApproach();
      approachedStep.current = null;
    }
    if (approachedStep.current === null && shownStep.announce && noticeMetres <= near) {
      approachedStep.current = shownStep;
      void alertManeuver(shownStep.instruction, formatDistance(noticeMetres));
    }
  }, [
    navigating,
    appActive,
    settings.notifyDirections,
    settings.travelMode,
    shownStep,
    noticeMetres,
    route,
    remaining.meters,
    remaining.seconds,
    guiding,
  ]);
  useEffect(() => clearNavNotices, []);

  /*
    A transport trip in the notification shade while the app is off screen:
    the step in words (the same as the trip panel's banner) and a bar of how
    much of the trip is done (`guideFraction`), as Maps. Only with our native
    module; gone on coming back or when the trip ends.
  */
  const tripNoticeUp = useRef(false);
  useEffect(() => {
    if (!guiding || !guide || appActive || !settings.notifyDirections) {
      if (tripNoticeUp.current) {
        clearTripNotice();
        tripNoticeUp.current = false;
      }
      return;
    }
    const now = Date.now() / 1000;
    const { title, detail } = guideHeadline(guide, guideStep, guideDone, now);
    const left = Math.max(0, guide.trip.reachAt - now);
    tripNoticeUp.current = showTripNotice(
      t().guide.noticeChannel,
      title,
      detail,
      guideDone ? 1 : guideFraction(guide, guideStep, now),
      formatDurationShort(left),
    );
  }, [guiding, guide, guideStep, guideDone, appActive, settings.notifyDirections, userLocation]);
  useEffect(() => clearTripNotice, []);

  const lastPlace = useLastValue(selectedPlace);
  const lastDestination = useLastValue(destination);

  return (
    <View style={styles.container}>
      <MapView
        ref={mapRef}
        bottomInset={navigating || !shownPanel ? 0 : panelHeights[shownPanel]}
        userLocation={userLocation}
        destination={destination?.coordinates ?? null}
        pinned={selectedPlace ?? destination}
        route={route}
        places={shownPlaces}
        onViewportChange={handleViewportChange}
        onPlacePress={handlePlacePress}
        tilePois={
          settings.showPlacesOnMap &&
          !category &&
          !localPoisHere &&
          // The plain transport map is about stops; "satellite + bus" is the
          // satellite with buses on it, and keeps the satellite's pins (a
          // friend's report, November 2026: without a downloaded country they
          // came and went with it, and were gone on "satellite + bus").
          settings.mapType !== 'transit'
        }
        onTilePoiPress={handleTilePoiPress}
        droppedPin={droppedPin}
        parkedCar={parkedCar?.coordinates ?? null}
        lastView={lastView}
        onParkedCarPress={() => {
          if (parkedCar) {
            setSelectedPlace({
              ...parkedPlace(parkedCar.coordinates),
              address: strings.parked.parkedAgo(
                strings.parked.ago(Math.round((Date.now() - parkedCar.at) / 60000)),
              ),
            });
          }
        }}
        onDropPin={handleDropPin}
        onContextMenu={
          navigating || (guiding && !guideMinimised)
            ? undefined
            : (coordinates, x, y) => {
                // The right click drops the pin at once (author: "better with
                // the right button") and the menu opens beside it.
                handleDropPin(coordinates);
                setMapMenu({ coordinates, x, y });
              }
        }
        onTapEmpty={handleTapEmpty}
        streetView={streetViewOn}
        onStreetViewPress={handleStreetViewAt}
        following={navigating}
        followUser={followUser && !followHold}
        onFollowUserChange={(seguir) => {
          if (!seguir && followHoldRef.current) {
            return;
          }
          setFollowUser(seguir);
          if (!seguir && navigating) {
            setNavCameraFree(true);
          }
        }}
        progressIndex={progressIndex}
        cameras={cameras}
        measurePoints={measuring ? measurePoints : undefined}
        measureClosed={measureMode === 'area'}
        alternativeRoutes={mapAlternatives}
        onAlternativePress={handleAlternativePress}
        waypoints={mapWaypoints}
        transitStops={mapTransitStops}
        transitStopsFocused={mapTransitStops !== mapStopsShown}
        journeyLine={journeyLine}
        guidePaths={guidePaths}
        snappedLocation={snappedLocation}
        selectedStopId={selectedStopId}
        onStopPress={handleStopPress}
        onStationPress={handleStationPress}
        selectedStationId={selectedStationId}
        transitStations={shownStations}
        vehicles={mapVehicles}
        onVehiclePress={handleVehiclePress}
        selectedVehicleId={selectedVehicleId}
        selectedVehicleStanding={(busProgress?.atIndex ?? -1) >= 0}
        // Under the search bar and the category chips, as in Maps — and not
        // when those are hidden (navigating, or a transport trip under way).
        scaleTop={
          navigating || (guiding && !guideMinimised)
            ? null
            : chipsBottom !== null
              ? chipsBottom + SCALE_BAR_GAP
              : insets.top + SCALE_BAR_TOP_GUESS
        }
        compassBottom={compassBottom}
        offlineRegions={offlineRegions}
        labelsReady={labelsReady}
      />

      {!navigating && (!guiding || guideMinimised) ? (
      <View
        style={[styles.top, searchFocused && styles.searchBackdrop, searchFocused && wide && styles.searchBackdropWide]}
        pointerEvents="box-none"
      >
        {/*
          On a computer's screen the search keeps the left column and the
          chips and layers button run beside it, as Google Maps on a computer;
          the scale bar then goes under the row.
        */}
        <View
          // The open search fills the screen: these two wrappers (added for
          // the computer's row) must stretch with it, or the results list in
          // them had no height at all — results, "no results" and the recents
          // were there and invisible (author's screenshots, 3 December 2026).
          style={[wide && styles.topRow, searchFocused && styles.searchOpen]}
          pointerEvents="box-none"
          onLayout={
            wide
              ? (e) => {
                  const { y, height } = e.nativeEvent.layout;
                  setChipsBottom(Math.round(y + height));
                }
              : undefined
          }
        >
        <View style={[wide && styles.searchWide, searchFocused && (wide ? styles.searchOpenWide : styles.searchOpen)]}>
        <SearchBar
            onSelectLine={handleSelectLine}
            onSelect={(place) => {
              if (choosingStop && destination) {
                setChoosingStop(false);
                handleAddWaypoint(place);
                return;
              }
              setChoosingStop(false);
              // A destination picked from the main search starts from the GPS,
              // as it always did; only the Directions screen changes the start.
              setRouteOrigin(null);
              handleSearchSelect(place);
            }}
            focusRequest={stopSearchRequest + searchFocusAsk}
            placeholder={choosingStop && destination ? t().search.stopPlaceholder : undefined}
            onFocusChange={handleSearchFocusChange}
            blurRequest={searchBlurRequest}
            onSetHomeWork={setHomeWorkFor}
            onGoToCar={() => {
              const car = parkedCarNow();
              if (car) {
                update('travelMode', 'walking');
                setRouteOrigin(null);
                handleSearchSelect(parkedPlace(car.coordinates));
              }
            }}
            favourites={favourites}
            recents={recents}
            getBounds={getMapBounds}
            onRemoveRecent={(place) => void forgetRecent(place).then(setRecents)}
          />
        </View>

        {searchFocused ? null : (
          <>
            <View
              style={wide ? styles.chipsWide : undefined}
              onLayout={(e) => {
                if (wide) {
                  return;
                }
                const { y, height } = e.nativeEvent.layout;
                // The top column starts at the screen's top edge.
                setChipsBottom(Math.round(y + height));
              }}
            >
              <CategoryBar
                selected={category}
                onSelect={(next) => {
                  setCategory(next);
                  if (!next) {
                    setOpenNowOnly(false);
                  }
                }}
                openNow={openNowOnly}
                onToggleOpenNow={() => setOpenNowOnly((now) => !now)}
              />
            </View>

            {/*
              The map layers button, under the search bar on the right, where
              people look for it. It replaces the corner button that cycled
              through the map types.
            */}
            {!navigating ? (
              <Pressable
                style={({ pressed }) => [styles.layersTop, wide && styles.layersWide, pressed && styles.buttonPressed]}
                onPress={() => setLayersVisible(true)}
                accessibilityLabel={t().layers.open}
              >
                <MaterialCommunityIcons name="layers-outline" size={22} color={theme.text} />
              </Pressable>
            ) : null}
          </>
        )}
        </View>

        <View style={wide ? styles.searchWide : undefined} pointerEvents="box-none">
        {searchFocused ? null : <ConnectivityBanner />}

        {/* The trip going on behind the plain map: a tap brings it back. */}
        {guiding && guideMinimised && !searchFocused ? (
          <Pressable
            style={({ pressed }) => [styles.backToTrip, pressed && styles.buttonPressed]}
            onPress={() => setGuideMinimised(false)}
            accessibilityLabel={strings.guide.backToTrip}
          >
            <MaterialCommunityIcons name="navigation-variant" size={20} color={theme.onAccent} />
            <View style={styles.backToTripTexts}>
              <Text style={styles.backToTripTitle} numberOfLines={1}>
                {guideHeadline(guide, guideStep, guideDone, Date.now() / 1000).title}
              </Text>
              <Text style={styles.backToTripDetail} numberOfLines={1}>
                {strings.guide.backToTrip}
              </Text>
            </View>
            <MaterialCommunityIcons name="chevron-up" size={24} color={theme.onAccent} />
          </Pressable>
        ) : null}

        {suggestion && !searchFocused && !shownPanel ? (
          <SuggestionCard
            name={savedNear(suggestion.place.coordinates, 150, favouritesRef.current)?.name ?? suggestion.place.name}
            address={suggestion.place.address}
            kind={suggestion.kind}
            time={suggestionTime}
            onGo={() => {
              const place = suggestion.place;
              setSuggestion(null);
              setRouteOrigin(null);
              handleSearchSelect(place);
            }}
            onNever={() => {
              setSuggestion(null);
              update('suggestOnOpen', false);
              showToast(t().suggestion.neverDone, true);
            }}
            onDismiss={() => {
              setSuggestion(null);
              void AsyncStorage.setItem(SUGGESTION_DISMISSED_KEY, new Date().toDateString()).catch(
                () => undefined,
              );
            }}
          />
        ) : null}

        {locationDenied ? (
          <Text style={styles.notice}>
            {strings.errors.locationDenied}
          </Text>
        ) : null}

        {placesError ? <Text style={styles.notice}>{placesError}</Text> : null}
        {!placesError && openNowOnly && category && places.length > 0 && shownPlaces.length === 0 ? (
          <Text style={styles.notice}>{strings.categories.noneOpen}</Text>
        ) : null}

        <Reveal
          visible={
            hintVisible && !destination && !selectedPlace && !locationDenied && !placesError
          }
          from={-10}
        >
          <Text style={styles.hint}>
            {NO_GPS ? strings.hints.longPressMouse : strings.hints.longPress}
          </Text>
        </Reveal>
        </View>
      </View>
      ) : null}

      {/*
        The business card takes priority over the route panel.

        Both draw from the last value they had, not the current one: as soon as one
        closes, the value becomes null, and without this there was nothing to
        animate — the panel vanished in an instant. `visible` is what takes it off
        screen.
      */}
      {lastPlace ? (
        <Reveal
          style={styles.bottom}
          visible={topPanel === 'place'}
          onLayout={measurePanel('place')}
        >
          <DraggableSheet>
            {(drag, dragHeader) => (
              <PlaceSheet
                dragHandlers={drag}
                headerHandlers={dragHeader}
                place={lastPlace}
                from={userLocation}
                favourite={isFavourite(lastPlace)}
                onToggleFavourite={() => toggleFavourite(lastPlace)}
                onRoute={handleRouteToSelected}
                travelTime={cardTime && cardTime.placeId === lastPlace.id ? cardTime.time : null}
                onAddStop={destination ? () => handleAddWaypoint(lastPlace) : undefined}
                onOpenStreetPicture={(id) => showStreetPicture(pictureById(id))}
                onLabel={() => setLabelEditor({ place: lastPlace })}
                onClose={() => {
                  setSelectedPlace(null);
                  setDroppedPin(null);
                }}
              />
            )}
          </DraggableSheet>
        </Reveal>
      ) : null}

      {lastDestination ? (
        <Reveal
          style={styles.bottom}
          visible={topPanel === 'route'}
          onLayout={measurePanel('route')}
        >
          <DraggableSheet>
            {(drag, dragHeader) => (
              <RoutePanel
                maxHeight={chipsBottom !== null ? windowHeight - chipsBottom - 8 : undefined}
                dragHandlers={drag}
                headerHandlers={dragHeader}
                fromLabel={
                  routeOrigin
                    ? routeOrigin.name
                    : hereName
                      ? `${t().directions.myLocation} (${hereName})`
                      : t().directions.myLocation
                }
                onOpenDirections={() => setDirectionsVisible(true)}
                destination={lastDestination}
                route={route}
                elevation={routeProfile}
                optionElevations={elevations}
                rain={rainAhead && rainAhead.destination === destination ? rainAhead.rain : null}
                loading={routeLoading}
                error={routeError}
                onClear={handleClearRoute}
                onShowSteps={() => setStepsVisible(true)}
                onOpenNavSettings={() => {
                  setSettingsNavOnly(true);
                  setSettingsVisible(true);
                }}
                onStart={handleStartNavigation}
                favourite={isFavourite(lastDestination)}
                onToggleFavourite={() => toggleFavourite(lastDestination)}
                avoidTollsWanted={settings.avoidTolls}
                travelMode={settings.travelMode}
                onChangeTravelMode={(mode) => update('travelMode', mode)}
                bikeType={settings.bikeType}
                onChangeBikeType={(bike) => update('bikeType', bike)}
                modeTimes={shownModeTimes}
                waypoints={waypoints}
                onRemoveWaypoint={(i) =>
                  setWaypoints((atuais) => atuais.filter((_, j) => j !== i))
                }
                refuel={
                  settings.carFuel !== 'none' && settings.travelMode === 'driving'
                    ? {
                        needed: refuelNeeded,
                        rangeKm: settings.carRangeKm,
                        electric: settings.carFuel === 'electric',
                        level: tankLevel,
                        onLevel: setTankLevel,
                        preference: refuelPref,
                        onPreference: setRefuelPref,
                        onPlan: handlePlanRefuel,
                        busy: refuelBusy,
                        note: refuelNote,
                      }
                    : undefined
                }
                onAddStop={() => {
                  setChoosingStop(true);
                  setStopSearchRequest((n) => n + 1);
                }}
                options={routeOptions}
                optionIndex={routeIndex}
                onChooseOption={setRouteIndex}
                transitTrips={transitTrips}
                transitHidden={shownTransit?.hidden ?? 0}
                transitTripIndex={transitTripIndex}
                onChooseTransitTrip={setTransitTripIndex}
                onStartTransit={handleStartTransit}
                transitWhen={transitWhen}
                transitGuide={previewGuide}
                onChangeTransitWhen={setTransitWhen}
                onRefreshTransit={refreshTransit}
                busTimetableBytes={
                  busTimetableOffer ? busTimetableOffer.bytes2 ?? busTimetableOffer.bytes : null
                }
                busTimetableBusy={busTimetableBusy}
                onGetBusTimetable={() => {
                  const info = busTimetableOffer;
                  if (!info || busTimetableBusy) {
                    return;
                  }
                  // A tap, never by itself: 3 MB the person asked for.
                  setBusTimetableBusy(true);
                  void downloadFeed(info)
                    .then(() => {
                      setBusTimetableOffer(null);
                      refreshTransit();
                    })
                    .catch((error: unknown) =>
                      setRouteError(error instanceof Error ? error.message : String(error)),
                    )
                    .finally(() => setBusTimetableBusy(false));
                }}
              />
            )}
          </DraggableSheet>
        </Reveal>
      ) : null}

      {measuring && topPanel === 'measure' ? (
        <Reveal style={styles.bottom} onLayout={measurePanel('measure')}>
          <DraggableSheet>
            {(drag, dragHeader) => (
              <MeasureSheet
                dragHandlers={drag}
                headerHandlers={dragHeader}
                points={measurePoints}
                mode={measureMode}
                onChangeMode={setMeasureMode}
                onUndo={() => setMeasurePoints((atuais) => atuais.slice(0, -1))}
                onClear={() => setMeasurePoints([])}
                onClose={() => {
                  setMeasuring(false);
                  setMeasurePoints([]);
                }}
              />
            )}
          </DraggableSheet>
        </Reveal>
      ) : null}


      {/*
        The Directions button, bottom right, the most used action of a maps
        app. Only on the plain map: with a panel open there is already a route
        or a place on screen.
      */}
      {tabsVisible ? (
        <Pressable
          style={({ pressed }) => [styles.directionsFab, pressed && styles.buttonPressed]}
          onPress={() => setDirectionsVisible(true)}
          accessibilityLabel={t().directions.open}
        >
          <MaterialCommunityIcons name="directions" size={28} color={theme.onAccent} />
        </Pressable>
      ) : null}

      {/*
        Button to go back to the current position.

        One tap centres, two taps make the camera move with the person — see
        `handleLocatePress`. While following it stays lit, like the measuring tape
        button, because it is a mode one enters and not an action one does.

        While navigating it is replaced by "Re-centre", which ties the camera to the
        car again after the map was dragged.

        **The button does not depend on the position being known yet**, and that was
        once the other way round: it only appeared after the first position. The GPS
        not answering — indoors, or standing still, where slow tracking may never
        give a reading — was enough for there to be no button at all, which is
        exactly when it is needed most. With no position, pressing it is what sends
        the GPS looking. It only disappears if the permission was refused, because
        then there is nothing it can do.
      */}
      {/*
        Hidden while searching: the search takes the whole screen, and the
        button floated over its results (author's photo, November 2026).
      */}
      {!locationDenied && !navigating && !searchFocused ? (
        <Pressable
          style={({ pressed }) => [
            styles.locateButton,
            followUser && !navigating ? styles.locateFollowing : null,
            navigating
              ? styles.locateNavigating
              : selectedPlace || destinationShown || measuring
                ? { bottom: raisedBottom }
                : null,
            pressed && styles.buttonPressed,
          ]}
          onPress={handleLocatePress}
        >
          <MaterialCommunityIcons
            name="crosshairs-gps"
            size={24}
            color={followUser && !navigating ? theme.onAccent : theme.accent}
          />
        </Pressable>
      ) : null}

      {/*
        The speedometer when driving, **without navigating**.

        Only above `DRIVING_SPEED_MS`: standing or walking it would be a permanent
        zero taking up the corner. It sits above the compass — the heights of the
        left corner are all here and in `compassBottom`, on purpose.

        While navigating `NavigationPanel` draws it, lower down, because there the
        other buttons and the compass are not shown.
      */}
      {!navigating && !searchFocused && drivingGps && settings.showSpeed ? (
        <SpeedBadge kmh={speedKmh} bottom={compassBottom + 52} />
      ) : null}

      {guiding && topPanel === 'guide' ? (
        <View style={styles.bottom} onLayout={measurePanel('guide')}>
          <DraggableSheet>
            {(drag, dragHeader) => (
              <TransitGuidePanel
                dragHandlers={drag}
                headerHandlers={dragHeader}
                guide={guide}
                progress={guideStep}
                arrived={guideDone}
                onChooseStep={(leg) => {
                  guideAlong.current = {};
                  guideStepRef.current = { leg, stop: 0 };
                  setGuideStep({ leg, stop: 0 });
                }}
                onEnd={handleEndTransit}
                onMinimise={() => setGuideMinimised(true)}
                voiceOn={settings.voiceGuidance}
                onToggleVoice={toggleVoice}
                destinationName={lastDestination?.name ?? ''}
              />
            )}
          </DraggableSheet>
        </View>
      ) : null}

      {navigating ? (
        <NavigationPanel
          step={walkingToCar !== null ? walkToCarStep : nextStep}
          thenStep={walkingToCar !== null ? nextStep : thenStep}
          roadLimit={settings.speedLimitAlerts ? roadLimit : null}
          cameraFree={navCameraFree}
          onRecenter={handleLocatePress}
          voiceOn={settings.voiceGuidance}
          onToggleVoice={toggleVoice}
          onOverview={() => {
            mapRef.current?.overview();
            setNavCameraFree(true);
          }}
          distanceToStep={walkingToCar ?? distanceToStep}
          remainingMeters={remaining.meters}
          remainingSeconds={remaining.seconds}
          pace={livePace}
          recalculating={recalculating}
          camera={
            cameraAhead
              ? {
                  label: cameraLabel(cameraAhead.camera),
                  icon: cameraIcon(cameraAhead.camera.kind),
                  maxspeed: cameraAhead.camera.maxspeed,
                  meters: cameraAhead.meters,
                }
              : null
          }
          speedKmh={settings.showSpeed ? speedKmh : null}
          onStop={handleStopNavigation}
        />
      ) : null}

      {/*
        The new-version notice. It shows on top of everything as soon as the check
        answers, and only when that version has not been dismissed.
      */}
      {/* The web version: what it does not do, each time it opens. */}
      <WebNotice />

      <UpdateSplash
        info={
          updateInfo && (installUnfinished || resumingUpdate || updateInfo.build > updateDismissed)
            ? updateInfo
            : null
        }
        unfinished={installUnfinished}
        // The installer is not opened by itself for someone who just saw it
        // fail; it is for someone who tapped "downloaded" in the notification.
        autoDownload={resumingUpdate && !installUnfinished}
        onDismiss={() => {
          setResumingUpdate(false);
          if (!updateInfo) {
            return;
          }
          if (installUnfinished) {
            setInstallUnfinished(false);
            void forgetInstallAttempt();
          }
          setUpdateDismissed(updateInfo.build);
          void AsyncStorage.setItem(
            UPDATE_DISMISSED_KEY,
            String(updateInfo.build),
          ).catch(() => undefined);
        }}
      />

      <SettingsSheet
        visible={settingsVisible}
        onRecentsCleared={() => setRecents([])}
        update={updateInfo}
        onUpdateFound={setUpdateInfo}
        onlyNavigation={settingsNavOnly}
        onShowPlace={(at) => {
          // A learnt place is shown, not looked up: a pin and the map there,
          // nothing else. Through the dropped pin's card it went to Nominatim,
          // to OSRM for the travel time and to Panoramax for a photo — and
          // what is learnt never leaves the phone (PRIVACY.md). Nor did the
          // map move, so a place across town opened a card for a pin off
          // screen (code review, 19 November 2026).
          setSettingsVisible(false);
          setSettingsNavOnly(false);
          setSelectedPlace(null);
          setDroppedPin(at);
          mapRef.current?.recenter(at);
        }}
        onClose={() => {
          setSettingsVisible(false);
          setSettingsNavOnly(false);
          // A country may have been downloaded or deleted in there.
          setOfflineRegions(installedRegions());
        }}
      />

      {/*
        The arrival times. Mounted only while open: when it closes, the
        thirty-second timer that updates the minutes has to stop, and unmounting is
        the surest way to guarantee it.
      */}
      {transitVisible && topPanel === 'stop' ? (
        <Reveal style={styles.bottom}>
          <DraggableSheet>
            {(drag, dragHeader) => (
              <TransitSheet
                dragHandlers={drag}
                headerHandlers={dragHeader}
                stops={sheetStops}
                stations={shownStations}
                selectedStationId={selectedStationId}
                loading={transitLoading}
                error={transitError}
                outside={transitOutside}
                semPosicao={!userLocation}
                onClose={() => {
                  setTransitVisible(false);
                  setSelectedStopId(null);
                  setSelectedStationId(null);
                  setLineJourneyShown(null);
                }}
                onGoToStop={handleGoToStop}
                onSelectedStopChange={setSelectedStopId}
                selectedStopId={selectedStopId}
                destination={destination?.coordinates ?? null}
                onJourneyChange={setLineJourneyShown}
              />
            )}
          </DraggableSheet>
        </Reveal>
      ) : null}

      {lineShown && topPanel === 'line' ? (
        <Reveal style={styles.bottom} onLayout={measurePanel('line')}>
          <DraggableSheet>
            {(drag, dragHeader) => (
              <LineSheet
                dragHandlers={drag}
                headerHandlers={dragHeader}
                line={lineShown.line}
                directions={lineShown.directions}
                index={lineShown.index}
                loading={lineShown.loading}
                error={lineShown.error}
                onChooseDirection={(index) =>
                  setLineShown((now) => (now ? { ...now, index } : now))
                }
                onStopPress={(stop) => {
                  // The stop's arrivals; the line stays to come back to.
                  mapRef.current?.recenter(stop.coordinates);
                  setSelectedStopId(stop.id);
                  setTransitVisible(true);
                }}
                onClose={closeLine}
              />
            )}
          </DraggableSheet>
        </Reveal>
      ) : null}

      {selectedVehicleId && shownVehicle && topPanel === 'vehicle' ? (
        <Reveal style={styles.bottom} onLayout={measurePanel('vehicle')}>
          <DraggableSheet>
            {(drag, dragHeader) => (
              <VehicleSheet
                dragHandlers={drag}
                headerHandlers={dragHeader}
                vehicle={shownVehicle}
                trip={busTrip.trip}
                progress={busProgress}
                loading={busTrip.loading}
                error={busTrip.error}
                onClose={() => {
                  setSelectedVehicleId(null);
                  setSelectedStopId(null);
                }}
                onRefresh={() => void handleBusRefresh()}
                refreshing={busRefreshing}
                refreshNote={busRefreshNote}
                onStopPress={(stop) => {
                  setSelectedStopId(stop.id);
                  mapRef.current?.recenter(stop.coordinates);
                }}
                selectedStopId={selectedStopId}
              />
            )}
          </DraggableSheet>
        </Reveal>
      ) : null}

      {tabsVisible ? (
        <BottomTabs
          active={activeTab}
          onPress={handleTabPress}
          updateAvailable={updateInfo !== null}
        />
      ) : null}

      <MapContextMenu at={mapMenu} onAction={handleMapMenu} onClose={closeMapMenu} />
      <KeyboardHelp visible={keysHelpVisible} onClose={closeKeysHelp} />

      <StreetViewSheet
        picture={streetPicture}
        onClose={(at) => {
          setStreetPicture(null);
          // The map goes to where one "walked" to, when street view is on.
          if (at && streetViewRef.current) {
            mapRef.current?.recenter(at);
          }
        }}
      />

      <LayersSheet
        visible={layersVisible}
        streetView={streetViewOn}
        onStreetViewChange={setStreetViewOn}
        onClose={() => setLayersVisible(false)}
        onMeasure={() => {
          setMeasuring(true);
          setMeasurePoints([]);
        }}
      />

      <NearbySheet
        visible={nearbyVisible}
        origin={nearbyOrigin}
        onClose={() => setNearbyVisible(false)}
        onOpenStop={(stop) => {
          setPickedStop(stop);
          mapRef.current?.recenter(stop.coordinates);
          handleStopPress(stop.id);
        }}
        onOpenStation={(at) => {
          mapRef.current?.recenter(at);
          // Its panel, when the map already lists it (the transport map):
          // the nearest station within a short walk of the stored point.
          let best: { id: string; d: number } | null = null;
          for (const st of shownStations) {
            const d = distanceMeters(st.coordinates, at);
            if (d <= 300 && (!best || d < best.d)) {
              best = { id: st.id, d };
            }
          }
          if (best) {
            handleStationPress(best.id);
          }
        }}
        onOpenAlerts={() => setAlertsVisible(true)}
      />
      <AlertsSheet visible={alertsVisible} onClose={() => setAlertsVisible(false)} />

      <HomeWorkPicker
        kind={homeWorkFor}
        favourites={favourites}
        recents={recents}
        getBounds={getMapBounds}
        here={hasLocation ? userLocationRef.current : null}
        onClose={() => setHomeWorkFor(null)}
        onChooseOnMap={(kind) => {
          setHomeWorkFor(null);
          setSavedVisible(false);
          setSearchBlurRequest((n) => n + 1);
          setPinHomeWork(kind);
          // Start where it is now, else where the person is.
          const start = placeOf(kind)?.coordinates ?? userLocationRef.current;
          if (start) {
            mapRef.current?.recenter(start);
          }
        }}
      />

      {/*
        "Choose on map", as Maps: the pin stays in the middle and the map moves
        under it; the bar below sets the place where the pin points.
      */}
      {pinHomeWork ? (
        <>
          <View style={styles.centrePin} pointerEvents="none">
            {pinHomeWork === 'home' ? (
              <MaterialCommunityIcons name="home-map-marker" size={44} color={theme.destination} />
            ) : (
              <LabelIcon
                icon={kindIcon(pinHomeWork)}
                size={44}
                colour={kindColour(pinHomeWork) ?? theme.destination}
              />
            )}
          </View>
          <View style={[styles.pinBar, { paddingBottom: 16 + insets.bottom }]}>
            <Text style={styles.pinHint}>{strings.saved.pinHint}</Text>
            <View style={styles.pinButtons}>
              <Pressable style={styles.pinCancel} onPress={() => setPinHomeWork(null)}>
                <Text style={styles.pinCancelText}>{strings.common.cancel}</Text>
              </Pressable>
              <Pressable
                style={styles.pinConfirm}
                disabled={pinSaving}
                onPress={() => {
                  const b = viewport.current?.bounds;
                  const kind = pinHomeWork;
                  if (!b || !kind) {
                    return;
                  }
                  const centre = {
                    latitude: (b.north + b.south) / 2,
                    longitude: (b.east + b.west) / 2,
                  };
                  setPinSaving(true);
                  const mine = pinSession.current;
                  void addressAt(centre)
                    .catch(() => null)
                    .then((found) => {
                      if (mine !== pinSession.current) {
                        return;
                      }
                      setHomeWork(
                        kind,
                        found ?? {
                          id: -Date.now(),
                          name: kindName(kind),
                          address: '',
                          coordinates: centre,
                        },
                      );
                      setPinSaving(false);
                      setPinHomeWork(null);
                    });
                }}
              >
                {pinSaving ? (
                  <ActivityIndicator size="small" color={theme.onAccent} />
                ) : (
                  <Text style={styles.pinConfirmText}>
                    {pinHomeWork === 'work'
                      ? strings.saved.setWorkHere
                      : pinHomeWork === 'home'
                        ? strings.saved.setHomeHere
                        : strings.labels.setHere}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </>
      ) : null}

      <LabelEditor
        target={labelEditor}
        onClose={() => setLabelEditor(null)}
        onPickPlace={(kind) => setHomeWorkFor(kind)}
      />

      <SavedSheet
        onSetHomeWork={setHomeWorkFor}
        onEditLabel={(kind: HomeWorkKind | null) => setLabelEditor(kind ? { kind } : {})}
        visible={savedVisible}
        favourites={favourites}
        recents={recents}
        onClose={() => setSavedVisible(false)}
        onSelect={(place) => {
          setRouteOrigin(null);
          handleSearchSelect(place);
        }}
        onSelectStop={(stop) => {
          mapRef.current?.recenter(stop.coordinates);
          handleStopPress(stop.id);
        }}
        onSelectLine={handleSelectLine}
        onParkHere={
          hasLocation
            ? () => {
                const aqui = userLocationRef.current;
                if (aqui) {
                  parkCar(aqui);
                }
              }
            : undefined
        }
        onGoToCar={(car) => {
          // To the car is on foot.
          update('travelMode', 'walking');
          setRouteOrigin(null);
          handleSearchSelect(parkedPlace(car.coordinates));
        }}
      />

      <DirectionsSheet
        visible={directionsVisible}
        origin={routeOrigin}
        destination={destination}
        travelMode={settings.travelMode}
        favourites={favourites}
        recents={recents}
        getBounds={getMapBounds}
        onClose={() => setDirectionsVisible(false)}
        onConfirm={(from, to, mode) => {
          setDirectionsVisible(false);
          setRouteOrigin(from);
          if (mode !== settings.travelMode) {
            update('travelMode', mode);
          }
          handleSearchSelect(to);
        }}
      />

      <StepsList
        visible={stepsVisible}
        route={route}
        onClose={() => setStepsVisible(false)}
      />

      {/* "auto" faz a barra de estado acompanhar o tema claro/escuro. */}
      <StatusBar style="auto" />
    </View>
  );
}

/**
 * Keeps the last value that was not null.
 *
 * So a panel can fade off screen: the moment it closes, what it showed no
 * longer exists, and without a copy there was nothing to draw during the exit
 * animation.
 */
function useLastValue<T>(value: T | null): T | null {
  const last = useRef<T | null>(value);
  if (value) {
    last.current = value;
  }
  return last.current;
}

function makeStyles(theme: Theme, insets: EdgeInsets, wide: boolean) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: theme.background,
    },
    /** The search open: the header covers the whole screen. */
    searchBackdrop: {
      bottom: 0,
      backgroundColor: theme.surface,
    },
    /** On a computer's screen the open search keeps the left column. */
    searchBackdropWide: { right: 'auto', width: SIDE_COLUMN_PX },
    topRow: { flexDirection: 'row', alignItems: 'flex-start' },
    searchWide: { width: SIDE_COLUMN_PX },
    searchOpen: { flex: 1 },
    searchOpenWide: { alignSelf: 'stretch' },
    chipsWide: { flexShrink: 1, marginTop: -4 },
    layersWide: { alignSelf: 'flex-start', marginTop: 6, marginLeft: 4 },
    /** The map layers button, right-aligned under the category chips. */
    layersTop: {
      alignSelf: 'flex-end',
      marginRight: 14,
      marginTop: 2,
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.surface,
      elevation: 2,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
      shadowColor: '#000000',
      shadowOpacity: 0.07,
      shadowRadius: 3,
      shadowOffset: { width: 0, height: 3 },
    },
    /** The main action: a larger, filled button on the tab bar's right. */
    directionsFab: {
      position: 'absolute',
      right: 14,
      bottom: insets.bottom + TAB_BAR_HEIGHT + 14,
      width: 56,
      height: 56,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.accent,
      elevation: 2,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
      shadowColor: '#000000',
      shadowOpacity: 0.1,
      shadowRadius: 3,
      shadowOffset: { width: 0, height: 4 },
    },
    top: {
      position: 'absolute',
      top: 0,
      left: 0,
      // On a computer's screen, the search and the chips are a column on the
      // left, as the panels below (`useWideScreen`).
      right: 0,
      // No side padding here on purpose. The search bar wants a margin on both
      // sides; the category buttons want to start aligned with it but run off
      // the right edge, to show there is more to the side. Each handles its own.
      paddingTop: insets.top + 12,
    },
    /** "Back to the trip": the minimised trip, under the search bar. */
    backToTrip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginTop: 8,
      marginHorizontal: 14,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 10,
      backgroundColor: theme.accent,
      elevation: 2,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
      shadowColor: '#000000',
      shadowOpacity: 0.08,
      shadowRadius: 3,
      shadowOffset: { width: 0, height: 3 },
    },
    backToTripTexts: {
      flex: 1,
    },
    backToTripTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: theme.onAccent,
    },
    backToTripDetail: {
      fontSize: 12,
      color: theme.onAccent,
      marginTop: 1,
    },
    notice: {
      marginTop: 8,
      marginLeft: 14,
      marginRight: 14,
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: 10,
      backgroundColor: theme.overlay,
      color: theme.onOverlay,
      fontSize: 13,
    },
    bottom: {
      position: 'absolute',
      left: 0,
      bottom: 0,
      ...(wide ? { width: SIDE_COLUMN_PX } : { right: 0 }),
    },
    hint: {
      alignSelf: 'flex-start',
      marginTop: 8,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 10,
      backgroundColor: theme.overlay,
      color: theme.onOverlay,
      fontSize: 12,
    },
    locateButton: {
      position: 'absolute',
      right: 16,
      // Above the Directions button, which sits on the tab bar.
      bottom: insets.bottom + TAB_BAR_HEIGHT + 16 + 64,
      width: 52,
      height: 52,
      borderRadius: 26,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.surface,
      elevation: 2,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
      shadowColor: '#000000',
      shadowOpacity: 0.07,
      shadowRadius: 3,
      shadowOffset: { width: 0, height: 4 },
    },
    // With a panel open at the bottom, the button moves up so it is not covered.
    /**
     * Touch feedback for the round buttons.
     *
     * Done by hand on purpose. Android's ripple (`android_ripple`) becomes the
     * button's background and wipes the `backgroundColor` — that is how the white
     * circles of these two disappeared and the icons floated loose on the map.
     */
    buttonPressed: {
      transform: [{ scale: 0.92 }],
      opacity: 0.9,
    },
    /** Above the navigation panel, which is lower than the others. */
    locateNavigating: {
      bottom: insets.bottom + 130,
    },
    /** Lit while the camera moves with the person, like the measuring tape button. */
    locateFollowing: {
      backgroundColor: theme.accent,
    },
    // "Choose on map": the icon's tip on the map's centre.
    centrePin: {
      position: 'absolute',
      left: '50%',
      top: '50%',
      marginLeft: -22,
      marginTop: -44,
    },
    pinBar: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      paddingTop: 16,
      paddingHorizontal: 16,
      gap: 12,
      backgroundColor: theme.surface,
      borderTopLeftRadius: 12,
      borderTopRightRadius: 12,
      elevation: 3,
      borderTopWidth: StyleSheet.hairlineWidth,
      // The edge follows the rounded corners down the sides: a top border
      // alone ended square at each corner (author's photo, 10 December 2026).
      borderLeftWidth: StyleSheet.hairlineWidth,
      borderRightWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
      shadowColor: '#000',
      shadowOpacity: 0.07,
      shadowRadius: 3,
      shadowOffset: { width: 0, height: -2 },
    },
    pinHint: { color: theme.textMuted, fontSize: 14, textAlign: 'center' },
    pinButtons: { flexDirection: 'row', gap: 10 },
    pinCancel: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: 13,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
    },
    pinCancelText: { color: theme.text, fontSize: 15, fontWeight: '600' },
    pinConfirm: {
      flex: 2,
      alignItems: 'center',
      paddingVertical: 13,
      borderRadius: 14,
      backgroundColor: theme.accent,
    },
    pinConfirmText: { color: theme.onAccent, fontSize: 15, fontWeight: '600' },
  });
}

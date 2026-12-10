import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import type { GestureResponderHandlers } from 'react-native';

import { useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';

import { TRAVEL_MODES, useEta, useT, useTheme, type TravelMode, TRANSIT_MODE_GROUPS, TRANSIT_SORTS, useSettings, useLearnedPace } from '../settings';
import type { BikeType } from '../services/valhalla';

/** The bicycle choices; the names come from the language table. */
const BIKE_TYPES: { id: BikeType; icon: string }[] = [
  { id: 'road', icon: 'road-variant' },
  { id: 'normal', icon: 'bicycle' },
  { id: 'mtb', icon: 'terrain' },
];
import type { Theme } from '../theme';
import type { Place, Route } from '../types/geo';
import { WALK_DETOUR, WALK_SPEED_MS } from '../services/config';
import { changesOf, type TransitTrip } from '../services/transit';
import type { TransitWhen } from '../services/transitPlan';
import { TransitWhenPicker } from './TransitWhenPicker';
import { fastestTrip } from '../services/transitPlan';
import { leaveKey, toggleLeaveReminder, useReminderKeys } from '../services/arrivalReminders';
import { TripTimeline } from './TripTimeline';
import type { TransitGuide } from '../services/transitGuide';
import { lineColour, rideOperator, textOn, tripOperator } from '../utils/lineColour';

/** Each mode's icon, so trips can be told apart at a glance. */
const MEIOS: Record<string, string> = {
  bus: 'bus',
  train: 'train',
  subway: 'subway-variant',
  light_rail: 'tram',
  boat: 'ferry',
};
import { formatDistance, formatDuration, formatDurationShort } from '../utils/format';
import type { ElevationProfile } from '../utils/elevation';
import { ElevationProfileView } from './ElevationProfileView';
import { sunsetOn } from '../utils/sun';
import type { RainAt } from '../services/weather';
import type { RefuelPreference } from '../services/refuelStops';
import { NAISMITH_SECONDS_PER_M } from '../utils/eta';

interface RoutePanelProps {
  /**
   * The tallest the panel may be: it stops under the search bar and chips
   * instead of sliding behind them (author's photo, 10 December 2026: with
   * four trips listed, the search bar showed above the panel's top edge).
   */
  maxHeight?: number;
  /** Rain likely at the destination around the arrival (`weather.ts`). */
  rain?: RainAt | null;
  /** The chosen walking or cycling route's height profile, when known. */
  elevation?: ElevationProfile | null;
  /** Each option's climb, once known — so every option's time counts it alike. */
  optionElevations?: ReadonlyMap<Route, ElevationProfile>;
  /**
   * The gestures of the handle at the top, so the panel can be shrunk.
   *
   * They come from `DraggableSheet` — see there why they live on the handle
   * only and not on the whole panel.
   */
  dragHandlers?: GestureResponderHandlers;
  /** The same drag on the header (`DraggableSheet`). */
  headerHandlers?: GestureResponderHandlers;
  destination: Place;
  route: Route | null;
  loading: boolean;
  error: string | null;
  onClear: () => void;
  onShowSteps: () => void;
  /** Opens the navigation settings (voice, cameras, tolls, time correction…). */
  onOpenNavSettings?: () => void;
  onStart: () => void;
  favourite: boolean;
  onToggleFavourite: () => void;
  /** Whether the person asked to avoid tolls, in Settings. */
  avoidTollsWanted: boolean;
  /** The travel mode in use, and how to change it. */
  travelMode: TravelMode;
  onChangeTravelMode: (mode: TravelMode) => void;
  /** The kind of bicycle, shown under the modes when cycling. */
  bikeType: BikeType;
  onChangeBikeType: (bike: BikeType) => void;
  /** How long the other modes take, for the time on each chip. `null` = no route. */
  modeTimes?: Partial<
    Record<TravelMode, { distanceMeters: number; durationSeconds: number } | null>
  >;
  /** Where the route starts, as text ("My location" or a place's name). */
  fromLabel?: string;
  /** Opens the Directions screen to change the start or the destination. */
  onOpenDirections?: () => void;
  /** Stops along the way, in the order they are passed. */
  waypoints: Place[];
  onRemoveWaypoint: (index: number) => void;
  /** Add a stop on the way: the search opens to choose it, as in Maps. */
  onAddStop?: () => void;
  /**
   * Stops for fuel or charging on a drive longer than the car's range
   * (`refuelStops.ts`); absent when the car settings are off or it is not a
   * car route.
   */
  refuel?: {
    /** The drive is longer than what is left in the tank. */
    needed: boolean;
    rangeKm: number;
    electric: boolean;
    level: number;
    onLevel: (level: number) => void;
    preference: RefuelPreference;
    onPreference: (preference: RefuelPreference) => void;
    onPlan: () => void;
    busy: boolean;
    /** After planning: what to say (short of a station, nothing needed, failed). */
    note: string | null;
  };
  /**
   * Bus trips, when public transport is the chosen mode.
   *
   * `null` means "not this mode"; an empty list means none was found — and
   * those are different things to say.
   */
  transitTrips: TransitTrip[] | null;
  /** Options left out by the person's preferences (`transitAvoid`). */
  transitHidden?: number;
  transitTripIndex: number;
  onChooseTransitTrip: (index: number) => void;
  /** Starts the chosen transport trip step by step, as Maps does. */
  onStartTransit?: () => void;
  /** Leave now, depart at, arrive by — transport only. */
  transitWhen?: TransitWhen;
  onChangeTransitWhen?: (when: TransitWhen) => void;
  /** Plan the transport trip again: the times shown age (author's report). */
  onRefreshTransit?: () => void;
  /**
   * With nothing found, the bus timetable's size in bytes when downloading it
   * would let the planner change buses several times; the tap downloads it.
   */
  busTimetableBytes?: number | null;
  onGetBusTimetable?: () => void;
  busTimetableBusy?: boolean;
  /** The chosen trip's steps, for its timeline; null while being prepared. */
  transitGuide?: TransitGuide | null;
  /** Alternative routes, and which one is chosen. */
  options: Route[];
  optionIndex: number;
  onChooseOption: (index: number) => void;
}

/** `HH:MM` from seconds since 1970. */
function relogio(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * "Amanhã " or "sex. 22 " before a trip's times when it leaves on another day —
 * the timetable fallback offers tomorrow's bus when none comes today. Empty for
 * today.
 */
function dayLabel(unixSeconds: number, strings: ReturnType<typeof useT>): string {
  const d = new Date(unixSeconds * 1000);
  const now = new Date();
  const days = Math.round(
    (new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() -
      new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) /
      86400000,
  );
  if (days <= 0) {
    return '';
  }
  return days === 1
    ? `${strings.when.tomorrowShort} `
    : `${strings.place.weekdaysShort[(d.getDay() + 6) % 7]} ${d.getDate()} `;
}

/**
 * The walking time for a distance, the same as trip planning uses.
 *
 * Repeated here on purpose rather than imported from the service: the service
 * works in unrounded seconds, this only wants a number to write on screen.
 */
function walkSecondsEntre(meters: number): number {
  return (meters * WALK_DETOUR) / WALK_SPEED_MS;
}

/** The bottom panel with the route's information. */
export function RoutePanel({
  maxHeight,
  destination,
  route,
  loading,
  error,
  onClear,
  onShowSteps,
  onOpenNavSettings,
  onStart,
  favourite,
  onToggleFavourite,
  avoidTollsWanted,
  travelMode,
  onChangeTravelMode,
  bikeType,
  onChangeBikeType,
  modeTimes = {},
  fromLabel,
  onOpenDirections,
  waypoints,
  onRemoveWaypoint,
  onAddStop,
  refuel,
  options,
  optionIndex,
  onChooseOption,
  dragHandlers,
  headerHandlers,
  transitTrips,
  transitHidden = 0,
  transitTripIndex,
  onChooseTransitTrip,
  onStartTransit,
  transitWhen,
  transitGuide,
  onChangeTransitWhen,
  onRefreshTransit,
  busTimetableBytes,
  onGetBusTimetable,
  busTimetableBusy,
  elevation = null,
  optionElevations,
  rain = null,
}: RoutePanelProps) {
  const theme = useTheme();
  const strings = useT();
  const { settings, update } = useSettings();
  const reminded = useReminderKeys();
  const chosenTrip = transitTrips?.[transitTripIndex] ?? null;
  const leaveOn = chosenTrip !== null && reminded.has(leaveKey(chosenTrip.tripId));
  const [leaveNote, setLeaveNote] = useState<string | null>(null);
  const { height: windowHeight } = useWindowDimensions();
  const eta = useEta();
  const { pace: learnt } = useLearnedPace();
  const { settings: current } = useSettings();
  const pace = current.paceLearning ? learnt : {};
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeStyles(theme, insets), [theme, insets]);

  // The climb, on foot: the person's own pace up hills once learnt
  // (`walking-climb`), Naismith's until then — only once the profile came,
  // and only for the chosen route, whose profile it is.
  const climbRate = pace['walking-climb'] ?? NAISMITH_SECONDS_PER_M;
  const climbSeconds = travelMode === 'walking' && elevation ? elevation.ascent * climbRate : 0;
  const climbOf = (op: Route): number => {
    if (travelMode !== 'walking') {
      return 0;
    }
    const profile = op === route ? elevation : optionElevations?.get(op);
    return profile ? profile.ascent * climbRate : 0;
  };
  const optionSeconds = (op: Route): number =>
    eta(op.distanceMeters, op.durationSeconds) + (op.walkToCar?.seconds ?? 0) + climbOf(op);

  // Walking or cycling into the dark: the sun sets on the way (worked out on
  // the phone, `sunsetOn`). Not when it is already dark at the start.
  const sunsetWarning = (() => {
    if (
      !current.routeHints ||
      !route ||
      !destination ||
      (travelMode !== 'walking' && travelMode !== 'cycling')
    ) {
      return null;
    }
    const now = Date.now();
    const total =
      eta(route.distanceMeters, route.durationSeconds) + (route.walkToCar?.seconds ?? 0) + climbSeconds;
    const arrival = now + total * 1000;
    const sunset = sunsetOn(
      new Date(now),
      destination.coordinates.latitude,
      destination.coordinates.longitude,
    );
    if (!sunset || sunset.getTime() <= now || sunset.getTime() >= arrival) {
      return null;
    }
    return strings.route.sunsetNote(
      relogio(sunset.getTime() / 1000),
      relogio(arrival / 1000),
    );
  })();

  /** The time to show on a mode chip, or `null` while it is not known. */
  const timeFor = (mode: TravelMode): string | null => {
    if (mode === travelMode) {
      if (mode === 'transit') {
        // The one arriving first, whatever order the preferences chose; for
        // "arrive by", the first listed.
        const first = fastestTrip(transitTrips ?? [], transitWhen?.kind === 'arrive');
        return first
          ? formatDurationShort(first.reachAt - Math.max(first.leaveAt, Date.now() / 1000))
          : null;
      }
      return route
        ? formatDurationShort(
            eta(route.distanceMeters, route.durationSeconds) + (route.walkToCar?.seconds ?? 0) + climbSeconds,
          )
        : null;
    }
    const known = modeTimes[mode];
    if (mode === 'transit') {
      // Already from now to arriving, walks included: no pace applies.
      return known ? formatDurationShort(known.durationSeconds) : null;
    }
    return known
      ? formatDurationShort(eta(known.distanceMeters, known.durationSeconds, null, mode))
      : null;
  };

  // The fastest alternative gets the tag, whatever OSRM's order.
  // On foot only once every option's climb is known: a flat time beside a
  // climbed one would crown the wrong way.
  const allClimbsKnown =
    travelMode !== 'walking' ||
    options.every((op) => (op === route ? elevation : optionElevations?.get(op)) != null);
  const rankSeconds = (op: Route): number =>
    allClimbsKnown ? optionSeconds(op) : optionSeconds(op) - climbOf(op);
  const fastest = options.reduce(
    (best, op, i) => (rankSeconds(op) < rankSeconds(options[best]) ? i : best),
    0,
  );

  return (
    <View style={[styles.container, maxHeight ? { maxHeight } : null]}>
      <View style={styles.handleZone} {...dragHandlers}>
        <View style={styles.handle} />
      </View>

      <View style={styles.header} {...headerHandlers}>
        <View style={styles.headerText}>
          <Text style={styles.name} numberOfLines={1}>
            {destination.name}
          </Text>
          <Text style={styles.address} numberOfLines={1}>
            {destination.address}
          </Text>
        </View>
        <Pressable onPress={onToggleFavourite} hitSlop={12} style={styles.closeButton}>
          <MaterialCommunityIcons
            name={favourite ? 'star' : 'star-outline'}
            size={20}
            color={favourite ? theme.poi : theme.textMuted}
          />
        </Pressable>
        <Pressable onPress={onClear} hitSlop={12} style={styles.closeButton}>
          <MaterialCommunityIcons name="close" size={20} color={theme.textMuted} />
        </Pressable>
      </View>

      {/*
        The travel mode, right above the route.

        It lives here because this is where the decision is made: one picks the
        destination and only then thinks about walking or driving. Tapping
        recalculates at once — and the choice is kept for next time.
      */}
      {fromLabel ? (
        <Pressable style={styles.fromRow} onPress={onOpenDirections} hitSlop={6}>
          <MaterialCommunityIcons name="circle-outline" size={14} color={theme.textMuted} />
          <Text style={styles.fromText} numberOfLines={1}>
            {strings.directions.fromLabel(fromLabel)}
          </Text>
          <MaterialCommunityIcons name="pencil-outline" size={14} color={theme.textMuted} />
        </Pressable>
      ) : null}

      <View style={styles.modos}>
        {TRAVEL_MODES.map((modo) => {
          const ativo = modo.id === travelMode;
          return (
            <Pressable
              key={modo.id}
              style={[styles.modo, ativo ? styles.modoAtivo : null]}
              onPress={() => onChangeTravelMode(modo.id)}
              accessibilityLabel={strings.settings.travelModes[modo.id]}
            >
              <MaterialCommunityIcons
                name={modo.icon as never}
                size={17}
                color={ativo ? theme.onAccent : theme.textMuted}
              />
              <Text
                style={[styles.modoTexto, ativo ? styles.modoTextoAtivo : null]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
              >
                {timeFor(modo.id) ?? strings.settings.travelModes[modo.id]}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/*
        The kind of bicycle: paved roads only, everyday, or anything goes.
        Valhalla routes each differently — see services/valhalla.ts.
      */}
      {travelMode === 'cycling' ? (
        <View style={styles.bikes}>
          {BIKE_TYPES.map((b) => {
            const ativo = b.id === bikeType;
            return (
              <Pressable
                key={b.id}
                style={[styles.bike, ativo ? styles.bikeAtivo : null]}
                onPress={() => onChangeBikeType(b.id)}
              >
                <MaterialCommunityIcons
                  name={b.icon as never}
                  size={15}
                  color={ativo ? theme.accent : theme.textMuted}
                />
                <Text style={[styles.bikeTexto, ativo ? styles.bikeTextoAtivo : null]}>
                  {strings.route.bikeTypes[b.id]}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {/*
        The stops along the way, in the order they are passed, each removed
        with a tap — otherwise a stop added by mistake meant starting the route
        over.
      */}
      {waypoints.length > 0 ? (
        <View style={styles.paragens}>
          {waypoints.map((w, i) => (
            <View key={`${w.id}-${i}`} style={styles.paragem}>
              <MaterialCommunityIcons name="map-marker-path" size={16} color={theme.textMuted} />
              <Text style={styles.paragemNome} numberOfLines={1}>
                {w.name}
                {/* A fuel stop's price or a charger's power (`refuelStops.ts`). */}
                {w.category && w.refuelStop ? (
                  <Text style={styles.paragemExtra}>{`  ${w.category}`}</Text>
                ) : null}
              </Text>
              <Pressable onPress={() => onRemoveWaypoint(i)} hitSlop={10}>
                <MaterialCommunityIcons name="close" size={16} color={theme.textMuted} />
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}

      {/*
        A drive longer than the car goes: how full it is now, cheapest or on
        the way, and the stops added as waypoints (author's request, December
        2026).
      */}
      {refuel && travelMode === 'driving' && (refuel.needed || refuel.note) ? (
        <View style={styles.refuel}>
          {refuel.needed ? (
            <Text style={styles.refuelText}>{strings.route.refuelNeeded(refuel.rangeKm)}</Text>
          ) : null}
          {refuel.needed ? (
            <>
              <Text style={styles.refuelLabel}>
                {refuel.electric ? strings.route.refuelLevelElectric : strings.route.refuelLevel}
              </Text>
              <View style={styles.refuelChips}>
                {[1, 0.75, 0.5, 0.25].map((l) => (
                  <Pressable
                    key={l}
                    style={[styles.refuelChip, refuel.level === l && styles.refuelChipOn]}
                    onPress={() => refuel.onLevel(l)}
                  >
                    <Text style={[styles.refuelChipText, refuel.level === l && styles.refuelChipTextOn]}>
                      {strings.route.refuelLevels[String(l)]}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <View style={styles.refuelChips}>
                {(['cheapest', 'onTheWay'] as const).map((p) => (
                  <Pressable
                    key={p}
                    style={[styles.refuelChip, refuel.preference === p && styles.refuelChipOn]}
                    onPress={() => refuel.onPreference(p)}
                  >
                    <Text style={[styles.refuelChipText, refuel.preference === p && styles.refuelChipTextOn]}>
                      {p === 'onTheWay'
                        ? strings.route.refuelOnTheWay
                        : refuel.electric
                          ? strings.route.refuelFastest
                          : strings.route.refuelCheapest}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Pressable
                style={styles.addStop}
                onPress={refuel.busy ? undefined : refuel.onPlan}
                accessibilityRole="button"
              >
                <MaterialCommunityIcons
                  name={refuel.electric ? 'ev-station' : 'gas-station'}
                  size={18}
                  color={theme.accent}
                />
                <Text style={styles.addStopText}>
                  {refuel.busy
                    ? strings.route.refuelBusy
                    : refuel.electric
                      ? strings.route.refuelAddElectric
                      : strings.route.refuelAdd}
                </Text>
              </Pressable>
            </>
          ) : null}
          {refuel.note ? <Text style={styles.refuelText}>{refuel.note}</Text> : null}
        </View>
      ) : null}

      {/*
        Add a stop on the way, as in Maps (author's report: "I have no option
        to add a stop" — it only lived on a place's card once a destination was
        chosen). Not by transport: stops are a road route's thing.
      */}
      {onAddStop && travelMode !== 'transit' ? (
        <Pressable style={styles.addStop} onPress={onAddStop} accessibilityRole="button">
          <MaterialCommunityIcons name="map-marker-plus-outline" size={18} color={theme.accent} />
          <Text style={styles.addStopText}>{strings.route.addStop}</Text>
        </Pressable>
      ) : null}

      {/*
        When to travel: a chip that opens its own sheet, above the status so it
        stays put while the trips reload.
      */}
      {travelMode === 'transit' && transitWhen && onChangeTransitWhen ? (
        <View style={styles.whenRow}>
          <TransitWhenPicker when={transitWhen} onChange={onChangeTransitWhen} />
          {onRefreshTransit ? (
            <Pressable
              style={[styles.refresh, loading && styles.refreshBusy]}
              onPress={onRefreshTransit}
              disabled={loading}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={strings.route.refreshTransit}
            >
              <MaterialCommunityIcons name="refresh" size={20} color={theme.accent} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/*
        Trip preferences, as Moovit has them: what to put first, and which
        means to leave out. They reorder the finished plan (`applyTransitPrefs`).
      */}
      {travelMode === 'transit' ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.bikes}>
          {TRANSIT_SORTS.map((id) => {
            const ativo = id === settings.transitSort;
            return (
              <Pressable
                key={id}
                style={[styles.bike, ativo ? styles.bikeAtivo : null]}
                onPress={() => update('transitSort', id)}
              >
                <Text style={[styles.bikeTexto, ativo ? styles.bikeTextoAtivo : null]}>
                  {strings.route.transitSorts[id]}
                </Text>
              </Pressable>
            );
          })}
          {TRANSIT_MODE_GROUPS.map((g) => {
            const fora = settings.transitAvoid.includes(g.id);
            return (
              <Pressable
                key={g.id}
                style={[styles.bike, fora ? null : styles.bikeAtivo]}
                accessibilityLabel={strings.route.transitModes[g.id]}
                accessibilityState={{ selected: !fora }}
                onPress={() =>
                  update(
                    'transitAvoid',
                    fora
                      ? settings.transitAvoid.filter((x) => x !== g.id)
                      : [...settings.transitAvoid, g.id],
                  )
                }
              >
                <MaterialCommunityIcons
                  name={g.icon as never}
                  size={16}
                  color={fora ? theme.textMuted : theme.accent}
                />
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {loading ? (
        <View style={styles.status}>
          <ActivityIndicator size="small" color={theme.accent} />
          <Text style={styles.statusText}>{strings.route.calculating}</Text>
        </View>
      ) : null}

      {error ? (
        <View style={styles.status}>
          <MaterialCommunityIcons name="alert-circle-outline" size={18} color={theme.danger} />
          <Text style={styles.error}>{error}</Text>
        </View>
      ) : null}

      {/*
        The bus trips: a single line, or two with one change — see
        `planBusTrips`.

        The first is the one that arrives earliest and carries the recommended
        mark. That is not an opinion: it gets the person there first, counting
        the walk at both ends.
      */}
      {transitTrips && !loading ? (
        <ScrollView
          // Shrinks first when the panel meets its `maxHeight`.
          style={{ maxHeight: windowHeight * 0.5, flexShrink: 1 }}
          contentContainerStyle={styles.trajetos}
          nestedScrollEnabled
        >
          {transitTrips.length === 0 && !error ? (
            <Text style={styles.avisoTexto}>
              {transitHidden > 0
                ? strings.route.hiddenByPrefs(transitHidden)
                : strings.route.noDirectTransit}
            </Text>
          ) : null}
          {transitTrips.length === 0 && busTimetableBytes && onGetBusTimetable ? (
            <Pressable
              style={styles.busTimetable}
              onPress={onGetBusTimetable}
              disabled={busTimetableBusy}
            >
              {busTimetableBusy ? (
                <ActivityIndicator size="small" color={theme.accent} />
              ) : (
                <MaterialCommunityIcons name="bus-multiple" size={18} color={theme.accent} />
              )}
              <Text style={styles.busTimetableText}>
                {strings.route.getBusTimetable(
                  `${(busTimetableBytes / 1048576).toFixed(1).replace('.', strings.units.decimal)} MB`,
                )}
              </Text>
            </Pressable>
          ) : null}

          {transitTrips.map((t, i) => {
            const ativo = i === transitTripIndex;
            const changes = changesOf(t);
            // The trip in one row, as Maps: 🚶 5 › [3601] › 🚶 1 › [Fertagus] › 🚶 2.
            const pieces: ({ walk: number } | { kind: string; line: string; operator?: string })[] = [];
            if (t.from.meters >= 15) {
              pieces.push({ walk: walkSecondsEntre(t.from.meters) });
            }
            pieces.push({ kind: t.kind, line: t.line, operator: tripOperator(t) });
            changes.forEach((c, k) => {
              if (c.walkMeters >= 15) {
                pieces.push({ walk: walkSecondsEntre(c.walkMeters) });
              }
              pieces.push({
                kind: c.kind ?? (k === 0 ? t.kind : changes[k - 1].kind ?? t.kind),
                line: c.line,
                operator: rideOperator(c.ride),
              });
            });
            if (t.to.meters >= 15) {
              pieces.push({ walk: walkSecondsEntre(t.to.meters) });
            }
            const guideHere = ativo && transitGuide && transitGuide.trip === t ? transitGuide : null;
            return (
              <View key={t.tripId}>
                <Pressable
                  style={[styles.trajeto, ativo ? styles.trajetoAtivo : null]}
                  onPress={() => onChooseTransitTrip(i)}
                >
                  <View style={styles.trajetoTopo}>
                    <Text style={styles.trajetoHoras}>
                      {dayLabel(t.leaveAt, strings)}
                      {relogio(t.leaveAt)} – {relogio(t.reachAt)}
                    </Text>
                    <Text style={styles.trajetoDuracao}>
                      {formatDuration(t.reachAt - Math.max(t.leaveAt, Date.now() / 1000))}
                    </Text>
                  </View>

                  <View style={styles.cadeia}>
                    {pieces.map((piece, k) => (
                      <View key={k} style={styles.cadeiaPeca}>
                        {k > 0 ? (
                          <MaterialCommunityIcons
                            name="chevron-right"
                            size={14}
                            color={theme.textMuted}
                          />
                        ) : null}
                        {'walk' in piece ? (
                          <View style={styles.cadeiaPeca}>
                            <MaterialCommunityIcons name="walk" size={16} color={theme.textMuted} />
                            <Text style={styles.cadeiaMinutos}>
                              {Math.max(1, Math.round(piece.walk / 60))}
                            </Text>
                          </View>
                        ) : (
                          <View style={styles.cadeiaPeca}>
                            <MaterialCommunityIcons
                              name={(MEIOS[piece.kind] ?? 'bus') as never}
                              size={16}
                              color={theme.text}
                            />
                            <View
                              style={[
                                styles.linhaBadge,
                                { backgroundColor: lineColour(piece.kind, piece.line, theme.vehicle, piece.operator) },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.linhaBadgeTexto,
                                  { color: textOn(lineColour(piece.kind, piece.line, theme.vehicle, piece.operator)) },
                                ]}
                              >
                                {piece.line}
                              </Text>
                            </View>
                          </View>
                        )}
                      </View>
                    ))}
                  </View>

                  <View style={styles.trajetoTopo}>
                    <Text style={styles.trajetoDetalhe} numberOfLines={1}>
                      {strings.guide.leavesFrom(relogio(t.departsAt), t.from.name)}
                    </Text>
                    {t.live ? (
                      <Text style={styles.tempoReal}>● {strings.guide.realTime}</Text>
                    ) : null}
                    {i === 0 ? (
                      <View style={styles.melhor}>
                        <Text style={styles.melhorTexto}>
                          {settings.transitSort === 'best'
                            ? strings.route.best
                            : strings.route.transitSorts[settings.transitSort].toLowerCase()}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </Pressable>

                {/*
                  The chosen option's steps, as Maps shows them under it. The
                  same `buildGuide` the trip uses, built as soon as it is chosen.
                */}
                {ativo ? (
                  guideHere ? (
                    <View style={styles.linhaTempo}>
                      <TripTimeline
                        guide={guideHere}
                        originName={fromLabel ?? strings.directions.myLocation}
                        destinationName={destination.name}
                      />
                    </View>
                  ) : (
                    <ActivityIndicator style={styles.linhaTempo} size="small" color={theme.accent} />
                  )
                ) : null}
              </View>
            );
          })}

        </ScrollView>
      ) : null}
      {transitTrips && !loading && transitTrips.length > 0 && onStartTransit ? (
        <>
          {(
            <View style={styles.botoes}>
              <Pressable style={[styles.button, styles.buttonMain]} onPress={onStartTransit}>
                <MaterialCommunityIcons
                  name="navigation-variant"
                  size={19}
                  color={theme.onAccent}
                />
                <Text style={styles.buttonText}>{strings.route.start}</Text>
              </Pressable>
              {/*
                "Time to go": a notification two minutes before one must leave
                for the chosen option — only for one that leaves later.
              */}
              {chosenTrip && chosenTrip.leaveAt - Date.now() / 1000 > 3 * 60 ? (
                <Pressable
                  style={[styles.secondaryButton, styles.buttonSquare, leaveOn && styles.leaveOn]}
                  accessibilityLabel={leaveOn ? strings.transit.leaveOff : strings.transit.leaveSet}
                  accessibilityState={{ selected: leaveOn }}
                  onPress={() => {
                    setLeaveNote(null);
                    toggleLeaveReminder(chosenTrip)
                      .then((ok) => {
                        if (!ok) {
                          setLeaveNote(strings.transit.reminderDenied);
                        }
                      })
                      .catch(() => setLeaveNote(strings.transit.reminderFailed));
                  }}
                >
                  <MaterialCommunityIcons
                    name={leaveOn ? 'bell-ring' : 'bell-outline'}
                    size={20}
                    color={theme.accent}
                  />
                </Pressable>
              ) : null}
            </View>
          )}
          {leaveNote ? <Text style={styles.avisoTexto}>{leaveNote}</Text> : null}
        </>
      ) : null}

      {rain ? (
        <View style={styles.aviso}>
          <MaterialCommunityIcons name="weather-pouring" size={16} color={theme.textMuted} />
          <Text style={styles.avisoTexto}>
            {strings.route.rainNote(relogio(rain.hour), rain.probability)}
          </Text>
        </View>
      ) : null}

      {route ? (
        <>
          {/*
            The routes as a list, as in the maps everyone knows: the time in big
            type, the distance and the main roads underneath. OSRM returns two
            or three for the same destination (with no stops in between — with
            stops it knows only one); the fastest gets the label, and the choice
            is the driver's.
          */}
          <View style={styles.caminhos}>
            {(options.length > 0 ? options : [route]).map((op, i) => {
              const ativo = options.length <= 1 || i === optionIndex;
              return (
                <Pressable
                  key={i}
                  style={[styles.caminho, ativo ? styles.caminhoAtivo : null]}
                  onPress={() => onChooseOption(i)}
                  disabled={options.length <= 1}
                >
                  <View style={styles.caminhoTexto}>
                    <Text style={[styles.caminhoTempo, ativo ? styles.caminhoTempoAtivo : null]}>
                      {formatDuration(optionSeconds(op))}
                    </Text>
                    <Text style={styles.caminhoDetalhe} numberOfLines={1}>
                      {[formatDistance(op.distanceMeters), op.via ? strings.route.via(op.via) : '']
                        .filter(Boolean)
                        .join(', ')}
                    </Text>
                  </View>
                  {options.length > 1 && i === fastest ? (
                    <View style={styles.melhor}>
                      <Text style={styles.melhorTexto}>{strings.route.fastest}</Text>
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>

          {/*
            A route can only start on a road. Asked from inside an airport, a
            shopping centre or the middle of a field, it starts some way off —
            sometimes on the other side of a fence. Better to say so than leave
            the person staring at a gap between them and the line.
          */}
          {elevation && (travelMode === 'walking' || travelMode === 'cycling') ? (
            <ElevationProfileView profile={elevation} />
          ) : null}

          {climbSeconds >= 60 && elevation ? (
            <View style={styles.aviso}>
              <MaterialCommunityIcons name="slope-uphill" size={16} color={theme.textMuted} />
              <Text style={styles.avisoTexto}>
                {strings.route.climbNote(formatDurationShort(climbSeconds), elevation.ascent)}
              </Text>
            </View>
          ) : null}
          {sunsetWarning ? (
            <View style={styles.aviso}>
              <MaterialCommunityIcons name="weather-sunset-down" size={16} color={theme.textMuted} />
              <Text style={styles.avisoTexto}>{sunsetWarning}</Text>
            </View>
          ) : null}

          {/* A car trip from the parked car: the walk is in the time above. */}
          {route.walkToCar ? (
            <View style={styles.aviso}>
              <MaterialCommunityIcons name="walk" size={16} color={theme.textMuted} />
              <Text style={styles.avisoTexto}>
                {strings.parked.includesWalk(
                  formatDurationShort(route.walkToCar.seconds),
                  formatDistance(route.walkToCar.meters),
                )}
              </Text>
            </View>
          ) : null}
          {route.startAwayMeters > 40 ? (
            <View style={styles.aviso}>
              <MaterialCommunityIcons
                name="map-marker-distance"
                size={16}
                color={theme.textMuted}
              />
              <Text style={styles.avisoTexto}>
                {strings.route.startsAway(formatDistance(route.startAwayMeters))}
              </Text>
            </View>
          ) : null}

          {/*
            When "avoid tolls" is on but the server could not honour it, say so.
            **Driving only**: walking and cycling never ask for the exclusion,
            and the notice showed every time. Promising a toll-free route and
            sending the person down a paid motorway was the worst of both.
          */}
          {avoidTollsWanted && travelMode === 'driving' && !route.avoidedTolls ? (
            <View style={styles.aviso}>
              <MaterialCommunityIcons name="cash-remove" size={16} color={theme.textMuted} />
              <Text style={styles.avisoTexto}>{strings.route.tollsNotAvoided}</Text>
            </View>
          ) : null}

          <View style={styles.botoes}>
            <Pressable style={[styles.button, styles.buttonMain]} onPress={onStart}>
              <MaterialCommunityIcons name="navigation-variant" size={19} color={theme.onAccent} />
              <Text style={styles.buttonText}>{strings.route.start}</Text>
            </Pressable>
            {route.steps.length > 0 ? (
              <Pressable style={[styles.secondaryButton, styles.buttonSide]} onPress={onShowSteps}>
                <MaterialCommunityIcons
                  name="format-list-bulleted"
                  size={18}
                  color={theme.accent}
                />
                <Text style={styles.secondaryText}>{strings.route.steps}</Text>
              </Pressable>
            ) : null}
            {onOpenNavSettings ? (
              <Pressable
                style={[styles.secondaryButton, styles.buttonSquare]}
                onPress={onOpenNavSettings}
                accessibilityLabel={strings.settings.navigation}
              >
                <MaterialCommunityIcons name="tune-variant" size={20} color={theme.accent} />
              </Pressable>
            ) : null}
          </View>
        </>
      ) : null}
    </View>
  );
}

function makeStyles(theme: Theme, insets: EdgeInsets) {
  return StyleSheet.create({
    container: {
      backgroundColor: theme.surface,
      borderTopLeftRadius: 14,
      borderTopRightRadius: 14,
      paddingHorizontal: 20,
      paddingTop: 10,
      // Above the system navigation bar.
      paddingBottom: insets.bottom + 24,
      elevation: 3,
      borderTopWidth: StyleSheet.hairlineWidth,
      // The edge follows the rounded corners down the sides: a top border
      // alone ended square at each corner (author's photo, 10 December 2026).
      borderLeftWidth: StyleSheet.hairlineWidth,
      borderRightWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
      shadowColor: '#000000',
      shadowOpacity: 0.07,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: -3 },
    },
    handleZone: {
      // A generous touch area around the handle: the visible target is 4 points
      // tall and nobody hits that with a thumb.
      alignItems: 'center',
      alignSelf: 'stretch',
      paddingTop: 16,
      paddingBottom: 10,
      marginTop: -16,
    },
    handle: {
      alignSelf: 'center',
      width: 40,
      height: 4,
      borderRadius: 2,
      backgroundColor: theme.border,
      marginBottom: 14,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 12,
    },
    headerText: {
      flex: 1,
    },
    name: {
      fontSize: 19,
      fontWeight: '700',
      color: theme.text,
      letterSpacing: -0.3,
    },
    address: {
      fontSize: 13,
      color: theme.textMuted,
      marginTop: 3,
    },
    closeButton: {
      padding: 4,
      borderRadius: 10,
      backgroundColor: theme.surfaceMuted,
    },
    status: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 16,
    },
    statusText: {
      fontSize: 14,
      color: theme.textMuted,
    },
    error: {
      flex: 1,
      fontSize: 14,
      color: theme.danger,
    },
    paragens: {
      marginTop: 12,
      gap: 6,
    },
    paragem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 8,
      backgroundColor: theme.surfaceMuted,
    },
    paragemNome: {
      flex: 1,
      fontSize: 13,
      color: theme.text,
    },
    paragemExtra: {
      color: theme.textMuted,
      fontVariant: ['tabular-nums'],
    },
    refuel: {
      marginTop: 10,
      gap: 8,
    },
    refuelText: {
      fontSize: 13,
      lineHeight: 18,
      color: theme.text,
    },
    refuelLabel: {
      fontSize: 12,
      fontWeight: '600',
      color: theme.textMuted,
    },
    refuelChips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
    },
    refuelChip: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: theme.border,
    },
    refuelChipOn: {
      backgroundColor: theme.accent,
      borderColor: theme.accent,
    },
    refuelChipText: {
      fontSize: 13,
      color: theme.text,
    },
    refuelChipTextOn: {
      color: theme.onAccent,
      fontWeight: '600',
    },
    whenRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
    refresh: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.surfaceMuted,
    },
    refreshBusy: { opacity: 0.4 },
    addStop: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 6,
      marginTop: 10,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
    },
    addStopText: {
      fontSize: 13,
      fontWeight: '600',
      color: theme.accent,
    },
    trajetos: {
      marginTop: 14,
      gap: 8,
    },
    trajeto: {
      paddingHorizontal: 14,
      paddingVertical: 11,
      borderRadius: 10,
      backgroundColor: theme.surfaceMuted,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    trajetoAtivo: {
      borderColor: theme.accent,
      borderWidth: 1.5,
    },
    trajetoTopo: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    linhaBadge: {
      minWidth: 30,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 6,
      alignItems: 'center',
    },
    linhaBadgeTexto: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.accent,
    },
    trajetoDuracao: {
      marginLeft: 'auto',
      fontSize: 14,
      fontWeight: '600',
      color: theme.text,
    },
    cadeia: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      rowGap: 4,
      marginTop: 6,
    },
    cadeiaPeca: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
    },
    cadeiaMinutos: {
      fontSize: 12,
      color: theme.textMuted,
      fontWeight: '600',
    },
    tempoReal: {
      fontSize: 12,
      color: theme.open,
      fontWeight: '600',
    },
    linhaTempo: {
      marginTop: 6,
      paddingHorizontal: 4,
    },
    trajetoDestino: {
      flex: 1,
      fontSize: 13,
      color: theme.text,
    },
    melhor: {
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: 6,
      backgroundColor: theme.accent,
    },
    melhorTexto: {
      fontSize: 11,
      fontWeight: '700',
      color: theme.onAccent,
    },
    trajetoHoras: {
      fontSize: 16,
      fontWeight: '700',
      color: theme.text,
    },
    trajetoDetalhe: {
      fontSize: 12,
      color: theme.textMuted,
      marginTop: 3,
      lineHeight: 17,
    },
    caminhos: {
      marginTop: 14,
      gap: 8,
    },
    caminho: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: theme.border,
    },
    caminhoAtivo: {
      borderColor: theme.accent,
      borderWidth: 2,
    },
    caminhoTexto: {
      flex: 1,
    },
    caminhoTempo: {
      fontSize: 20,
      fontWeight: '700',
      color: theme.text,
      letterSpacing: -0.4,
    },
    caminhoTempoAtivo: {
      color: theme.open,
    },
    caminhoDetalhe: {
      fontSize: 13,
      color: theme.textMuted,
      marginTop: 1,
    },
    modos: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 14,
    },
    modo: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 9,
      paddingHorizontal: 6,
      borderRadius: 8,
      backgroundColor: theme.surfaceMuted,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    modoAtivo: {
      backgroundColor: theme.accent,
      borderColor: theme.accent,
    },
    modoTexto: {
      flexShrink: 1,
      fontSize: 13,
      fontWeight: '600',
      color: theme.textMuted,
    },
    modoTextoAtivo: {
      color: theme.onAccent,
    },
    bikes: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 8,
    },
    bike: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingVertical: 5,
      paddingHorizontal: 12,
      borderRadius: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    bikeAtivo: {
      borderColor: theme.accent,
    },
    bikeTexto: {
      fontSize: 13,
      color: theme.textMuted,
    },
    bikeTextoAtivo: {
      color: theme.accent,
      fontWeight: '600',
    },
    aviso: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      marginTop: 14,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 8,
      backgroundColor: theme.surfaceMuted,
    },
    busTimetable: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 8,
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: theme.accent,
    },
    busTimetableText: { flex: 1, color: theme.accent, fontSize: 14, fontWeight: '600' },
    avisoTexto: {
      flex: 1,
      fontSize: 12,
      lineHeight: 17,
      color: theme.textMuted,
    },
    botoes: {
      flexDirection: 'row',
      gap: 10,
      marginTop: 16,
    },
    buttonMain: {
      flex: 1.5,
    },
    buttonSide: {
      flex: 1,
    },
    buttonSquare: {
      width: 52,
    },
    leaveOn: {
      borderColor: theme.accent,
    },
    button: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: theme.accent,
      borderRadius: 10,
      paddingVertical: 15,
    },
    buttonText: {
      color: theme.onAccent,
      fontSize: 16,
      fontWeight: '700',
    },
    secondaryButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      borderRadius: 10,
      paddingVertical: 13,
      backgroundColor: theme.surfaceMuted,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    secondaryText: {
      color: theme.accent,
      fontSize: 15,
      fontWeight: '700',
    },
    fromRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: 8,
    },
    fromText: {
      flexShrink: 1,
      fontSize: 13,
      color: theme.textMuted,
    },
  });
}

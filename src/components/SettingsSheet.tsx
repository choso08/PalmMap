import { forgetTripHabits, useTripHabits } from '../services/tripHabits';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useEffect, useMemo } from 'react';
import { useState } from 'react';
import {
  Animated,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSwipeToClose } from '../useSwipeToClose';
import { useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';

import { forgetCrash, lastCrash, type CrashReport } from '../services/crash';
import { clearRecents } from '../services/recents';
import { DONATE_URL, MAP_REQUEST_URL, ON_WEB, SERVICE_REQUEST_URL, WEB_URL } from '../services/config';
import { AccountServices } from './AccountServices';
import { Collapsible } from './Collapsible';
import { LearningSettings } from './LearningSettings';
import { PerfCard } from './PerfCard';
import type { Coordinates } from '../types/geo';
import { FeedbackForm } from './FeedbackForm';
import { OfflineMaps } from './OfflineMaps';
import { Schedules } from './Schedules';
import { Updates } from './Updates';
import { usedBytes as offlineUsedBytes } from '../services/offlineMap';
import { usedBytes as timetablesUsedBytes } from '../services/schedules';
import type { UpdateInfo } from '../services/update';
import {
  APPEARANCE_MODES,
  CAR_FUELS,
  CAR_RANGES_KM,
  LANGUAGES,
  SATELLITE_DETAILS,
  STREET_VIEW_SOURCES,
  TRAILS_LAYERS,
  TRAVEL_MODES,
  useLanguage,
  useLearnedPace,
  useSettings,
  useT,
  useTheme,
} from '../settings';
import { useAccountKey } from '../services/accountKeys';
import type { Theme } from '../theme';
import { formatFactor } from '../utils/format';
import { hasRegionVoice } from '../utils/voice';
import {
  chooseBackupFolderWithNotice,
  restoreWithNotice,
  watchBackup,
  type BackupState,
} from '../services/backup';

/** "19/11 21:05": when the copy was written. */
function shortWhen(ms: number): string {
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getDate()}/${d.getMonth() + 1} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** How long "recent destinations forgotten" stays on screen. */
const RECENTS_CLEARED_MS = 4000;

/** The bike types, in the order the route panel shows them. */
const BIKE_TYPE_IDS = ['road', 'normal', 'mtb'] as const;

interface SettingsSheetProps {
  /**
   * Says the recent destinations were forgotten.
   *
   * Without it, clearing them cleaned the phone but not the list the search
   * shows: they all stayed until the app was closed, and the button looked
   * broken.
   */
  onRecentsCleared: () => void;
  /**
   * The new version the automatic check found, if any.
   *
   * It lives in `App.tsx` because it also marks the Settings button with a dot
   * — two copies of the same answer would drift apart.
   */
  update: UpdateInfo | null;
  onUpdateFound: (info: UpdateInfo | null) => void;
  visible: boolean;
  onClose: () => void;
  /**
   * Show only the navigation options, opened from the route panel's shortcut
   * (the author's request): no search, no other sections, the group already
   * open.
   */
  onlyNavigation?: boolean;
  /** A learnt frequent place tapped: close Settings and show it on the map. */
  onShowPlace?: (at: Coordinates) => void;
}

/**
 * A group of options where only one can be chosen.
 *
 * Each option's name comes from outside, through a function. The option lists
 * keep only the `id` and the icon: the language table knows what they are
 * called, and mixing the two meant touching the lists to translate.
 */
function ChoiceRow<T extends string>({
  options,
  label,
  value,
  onChange,
  styles,
  theme,
}: {
  options: { id: T; icon: string }[];
  label: (id: T) => string;
  value: T;
  onChange: (id: T) => void;
  styles: ReturnType<typeof makeStyles>;
  theme: Theme;
}) {
  return (
    <View style={styles.choiceRow}>
      {options.map((option) => {
        const active = option.id === value;
        return (
          <Pressable
            key={option.id}
            style={[styles.choice, active && styles.choiceActive]}
            onPress={() => onChange(option.id)}
          >
            <MaterialCommunityIcons
              name={option.icon as never}
              size={22}
              color={active ? theme.onAccent : theme.textMuted}
            />
            <Text style={[styles.choiceLabel, active && styles.choiceLabelActive]}>
              {label(option.id)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** The Settings screen. */
export function SettingsSheet({
  visible,
  onClose,
  onRecentsCleared,
  update: novaVersao,
  onUpdateFound,
  onlyNavigation = false,
  onShowPlace,
}: SettingsSheetProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeStyles(theme, insets), [theme, insets]);
  const { settings, update } = useSettings();
  const mapillaryKey = useAccountKey('mapillary');
  const strings = useT();
  const s = strings.settings;
  const { pace, forgetPace } = useLearnedPace();
  const learntTrips = useTripHabits();
  const language = useLanguage();
  /** The recents were just forgotten: the button gives way to a line saying so
   * for a few seconds — otherwise the tap looked like it did nothing. */
  const [recentsCleared, setRecentsCleared] = useState(false);
  useEffect(() => {
    if (!recentsCleared) return;
    const timer = setTimeout(() => setRecentsCleared(false), RECENTS_CLEARED_MS);
    return () => clearTimeout(timer);
  }, [recentsCleared]);

  /**
   * The settings search: what is typed hides every option whose name, hint or
   * section does not contain it (accents and case ignored), and opens the
   * groups that hold a match — so nobody has to dig through the groups.
   */
  const [filter, setFilter] = useState('');
  const [backup, setBackup] = useState<BackupState>({ folder: null, writtenAt: null, failed: false });
  useEffect(() => watchBackup(setBackup), []);
  /** What the downloads take up, in MB, read when the screen opens. */
  const storage = useMemo(
    () =>
      visible
        ? {
            maps: Math.round(offlineUsedBytes() / 1e6),
            timetables: Math.round(timetablesUsedBytes() / 1e6),
          }
        : { maps: 0, timetables: 0 },
    [visible],
  );
  const show = useMemo(() => {
    const q = normalise(filter.trim());
    const nav = s.navigation;
    // From the route panel's shortcut, only what mentions the navigation group.
    const has = (...terms: string[]) =>
      onlyNavigation
        ? terms.includes(nav)
        : !q || terms.some((term) => normalise(term).includes(q));
    const result = {
      language: has(s.general, s.language, ...LANGUAGES.map((l) => strings.languages[l.id])),
      time: has(nav, s.timeAdjustment, s.forgetPace, s.paceLearning, strings.learning.title, strings.learning.places),
      appearance: has(s.general, s.appearance, ...Object.values(s.appearanceModes)),
      satellite: has(s.dataUsage, s.satelliteDetail, ...Object.values(s.satelliteDetails)),
      places: has(s.map, s.showPlaces),
      trails: has(s.map, s.trails, ...Object.values(s.trailsModes)),
      streetViewSource: has(s.map, s.streetViewSource, ...Object.values(s.streetViewSources)),
      vehicles: has(s.dataUsage, s.transit, s.showVehicles, s.showVehiclesCost),
      offline: has(s.offlineMaps, s.offlineMapsNote, s.requestMap),
      // On the web timetables are fetched when needed, never kept: no list.
      schedules: !ON_WEB && has(s.transit, s.schedules),
      voice: has(nav, s.voice),
      limit: has(nav, s.speedLimit),
      cameras: has(nav, s.cameras, s.camerasHint),
      tolls: has(nav, s.tolls, s.tollsHint),
      speed: has(nav, s.speed, s.speedNote),
      // On the web the browser decides how often the GPS is read, and there
      // are no country maps to refresh.
      battery: !ON_WEB && has(nav, s.batterySaver, s.batterySaverHint),
      car: has(nav, s.myCar, s.carRange, ...Object.values(s.carFuels)),
      mobileMaps: !ON_WEB && has(s.dataUsage, s.mapsOnMobileData),
      notices: has(
        s.notifications,
        ...(ON_WEB ? [] : [s.notifyDirections, s.notifyGetOff, s.notifyParking, s.notifyUpdates]),
        s.suggestOnOpen,
        s.routeHints,
        s.forgetTrips(0),
      ),
      // Nothing is stored on the web (maps and timetables are online).
      storage: !ON_WEB && has(s.dataUsage, s.storage),
      accounts: has(
        s.accounts,
        s.accountsAll,
        s.requestService,
        s.transferTitle,
        s.keysInBackup,
        'Tankerkönig',
        'Mapillary',
        'Open Charge Map',
        ...Object.values(s.accountCountries),
        ...Object.values(s.accountServices),
      ),
      // A folder kept across reinstalls is an Android thing; the browser keeps
      // its own storage.
      backup: !ON_WEB && has(s.dataUsage, s.backup, s.backupRestore, s.backupChoose),
      feedback: has(s.about, s.feedback, s.feedbackPlaceholder),
      donate: DONATE_URL !== '' && has(s.about, s.donate, s.donateHint),
      recents: has(s.general, s.recents, s.forgetRecents),
      // The web version updates itself when the page is opened.
      updates: !ON_WEB && has(s.about, s.updates),
      about: has(s.about, s.aboutText, s.webVersion, 'OpenStreetMap', 'OSRM', 'Overpass'),
    };
    return {
      ...result,
      searching: q.length > 0 || onlyNavigation,
      general: result.language || result.appearance || result.recents,
      mapSection: result.places || result.trails || result.streetViewSource,
      transit: result.schedules,
      data: result.vehicles || result.satellite || result.mobileMaps || result.storage || result.backup,
      noticesSection: result.notices,
      aboutSection: result.updates || result.feedback || result.donate || result.about,
      navigation:
        result.time ||
        result.voice ||
        result.limit ||
        result.cameras ||
        result.tolls ||
        result.speed ||
        result.battery ||
        result.car,
      nothing: !Object.values(result).some(Boolean),
    };
  }, [filter, s, strings, onlyNavigation]);

  /**
   * The last time the app closed by itself, if it did.
   *
   * **It comes first, on purpose.** Whoever comes here because the app closed
   * does not have to search; whoever never had a crash sees nothing, since the
   * whole section only exists when there is something to show.
   *
   * Read when the screen opens, not at app start: it is information for whoever
   * came looking, and not worth a disk read every time the map opens.
   */
  const [falha, setFalha] = useState<CrashReport | null>(null);
  useEffect(() => {
    if (!visible) {
      return;
    }
    let cancelled = false;
    void lastCrash().then((guardada) => {
      if (!cancelled) {
        setFalha(guardada);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [visible]);

  /**
   * "Car 1.3× · Bike 1.1×", only with the modes where something was measured.
   * Empty when nothing was learnt — and then the whole line is hidden.
   *
   * The order is `TRAVEL_MODES`'s, not the order the values arrived in: a list
   * that reorders itself reads as if its content had changed.
   */
  const ritmo = useMemo(() => {
    // Bikes by type ("Bicicleta BTT 1.4×"); the old shared value only while
    // it is still the one in use for some type.
    const entries: [string, number | undefined][] = TRAVEL_MODES.flatMap((mode) =>
      mode.id === 'cycling'
        ? [
            ...BIKE_TYPE_IDS.map(
              (b): [string, number | undefined] => [
                `${s.travelModes.cycling} ${strings.route.bikeTypes[b]}`,
                pace[`cycling-${b}`],
              ],
            ),
            ...(pace.cycling != null && BIKE_TYPE_IDS.some((b) => pace[`cycling-${b}`] == null)
              ? [[s.travelModes.cycling, pace.cycling] as [string, number]]
              : []),
          ]
        : [[s.travelModes[mode.id], pace[mode.id]] as [string, number | undefined]],
    );
    const climb = pace['walking-climb'];
    return [
      ...entries
        .filter((e): e is [string, number] => e[1] != null)
        .map(([name, factor]) => `${name} ${formatFactor(factor)}`),
      // Seconds per 10 m climbed on foot (Naismith's is 60).
      ...(climb != null ? [s.climbPace(Math.round(climb * 10))] : []),
    ].join(', ');
  }, [pace, s, strings]);

  // Pull the header down to close (`useSwipeToClose`).
  const swipe = useSwipeToClose(onClose, visible);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      // See-through, so pulling the screen down (`useSwipeToClose`) shows the map.
      transparent
      onRequestClose={onClose}
      // Without this, the top margin would depend on whether the screen draws
      // under the status bar, which varies. This way it always does, and our
      // margin is the one that counts.
      statusBarTranslucent
      navigationBarTranslucent
    >
      <Animated.View style={[styles.container, swipe.sheetStyle]}>
        <View style={styles.header} {...swipe.headerHandlers}>
          <Text style={styles.title}>{onlyNavigation ? s.navigation : s.title}</Text>
          <Pressable onPress={onClose} hitSlop={12} style={styles.closeButton}>
            <MaterialCommunityIcons name="close" size={22} color={theme.textMuted} />
          </Pressable>
        </View>

        {onlyNavigation ? null : (
          <View style={styles.searchRow}>
            <MaterialCommunityIcons name="magnify" size={20} color={theme.textMuted} />
            <TextInput
              style={styles.searchInput}
              value={filter}
              onChangeText={setFilter}
              placeholder={s.searchPlaceholder}
              placeholderTextColor={theme.placeholder}
              returnKeyType="search"
            />
            {filter ? (
              <Pressable onPress={() => setFilter('')} hitSlop={10}>
                <MaterialCommunityIcons name="close" size={18} color={theme.textMuted} />
              </Pressable>
            ) : null}
          </View>
        )}

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {show.nothing ? <Text style={styles.note}>{s.searchNothing}</Text> : null}
          {/*
            What closed the app last time, when something did. See
            `src/services/crash.ts`: this does not fix the fault, it fixes the
            report — without the phone at hand, a photographed message saves
            several rounds of guessing.
          */}
          {falha && !onlyNavigation ? (
            <View style={styles.falha}>
              <Text style={styles.falhaTitulo}>{s.lastCrash}</Text>
              <Text style={styles.falhaMensagem} selectable>
                {falha.message}
              </Text>
              {falha.stack ? (
                <Text style={styles.falhaPilha} selectable>
                  {falha.stack}
                </Text>
              ) : null}
              <Pressable
                style={styles.falhaBotao}
                onPress={() => {
                  setFalha(null);
                  void forgetCrash();
                }}
              >
                <Text style={styles.falhaBotaoTexto}>{s.lastCrashForget}</Text>
              </Pressable>
            </View>
          ) : null}

{/*
            Grouped as in Maps' settings (author's request): each group closed,
            the search opens those holding a match. Language stays first: whoever
            cannot read the screen finds it without opening anything else.
          */}
          {show.general ? (
            <Collapsible title={s.general} icon="tune-variant" forceOpen={show.searching}>
              {show.language ? (
            <>
              <Text style={styles.sectionTitle}>{s.language}</Text>
              <ChoiceRow
                options={LANGUAGES}
                label={(id) => strings.languages[id]}
                value={settings.language}
                onChange={(id) => update('language', id)}
                styles={styles}
                theme={theme}
              />
            </>
          ) : null}

          {show.appearance ? (
            <>
              <Text style={styles.sectionTitle}>{s.appearance}</Text>
              <ChoiceRow
                options={APPEARANCE_MODES}
                label={(id) => s.appearanceModes[id]}
                value={settings.appearance}
                onChange={(id) => update('appearance', id)}
                styles={styles}
                theme={theme}
              />
            </>
          ) : null}

          {show.recents ? (
            <>
              <Text style={styles.sectionTitle}>{s.recents}</Text>
              {recentsCleared ? (
                <View style={styles.forgetRow}>
                  <MaterialCommunityIcons name="check-circle" size={19} color={theme.open} />
                  <Text style={[styles.clearText, { color: theme.open }]}>
                    {s.recentsForgotten}
                  </Text>
                </View>
              ) : (
                <Pressable
                  style={styles.forgetRow}
                  onPress={() =>
                    void clearRecents().then(() => {
                      onRecentsCleared();
                      setRecentsCleared(true);
                    })
                  }
                >
                  <MaterialCommunityIcons name="history" size={19} color={theme.danger} />
                  <Text style={styles.clearText}>{s.forgetRecents}</Text>
                </Pressable>
              )}
            </>
          ) : null}
            </Collapsible>
          ) : null}

          {show.mapSection ? (
            <Collapsible title={s.map} icon="map-outline" forceOpen={show.searching}>
          {show.places ? (
            <>
              <View style={styles.switchRow}>
                <View style={styles.switchText}>
                  <Text style={styles.switchLabel}>{s.showPlaces}</Text>
                </View>
                <Switch
                  value={settings.showPlacesOnMap}
                  onValueChange={(next) => update('showPlacesOnMap', next)}
                  trackColor={{ true: theme.accent, false: theme.border }}
                />
              </View>
            </>
          ) : null}
          {show.trails ? (
            <>
              <Text style={styles.sectionTitle}>{s.trails}</Text>
              <ChoiceRow
                options={TRAILS_LAYERS}
                label={(id) => s.trailsModes[id]}
                value={settings.trails}
                onChange={(id) => update('trails', id)}
                styles={styles}
                theme={theme}
              />
            </>
          ) : null}
          {show.streetViewSource ? (
            <>
              <Text style={styles.sectionTitle}>{s.streetViewSource}</Text>
              <ChoiceRow
                options={mapillaryKey ? STREET_VIEW_SOURCES : STREET_VIEW_SOURCES.filter((o) => o.id === 'panoramax')}
                label={(id) => s.streetViewSources[id]}
                value={mapillaryKey ? settings.streetViewSource : 'panoramax'}
                onChange={(id) => update('streetViewSource', id)}
                styles={styles}
                theme={theme}
              />
              {!mapillaryKey ? <Text style={styles.sectionHint}>{s.streetViewNeedsKey}</Text> : null}
            </>
          ) : null}
            </Collapsible>
          ) : null}

          {show.transit ? (
            <Collapsible title={s.transit} icon="bus" forceOpen={show.searching}>
          {show.schedules ? (
            <>
              <Text style={styles.sectionTitle}>{s.schedules}</Text>
              <Schedules />
            </>
          ) : null}
            </Collapsible>
          ) : null}

          {show.offline && !ON_WEB ? (
            <Collapsible title={s.offlineMaps} icon="download-outline" forceOpen={show.searching}>
              <OfflineMaps />
              <Text style={styles.note}>{s.offlineMapsNote}</Text>
              {/* A country missing from the list: ask for it on GitHub. */}
              <Pressable
                style={styles.forgetRow}
                onPress={() => void Linking.openURL(MAP_REQUEST_URL).catch(() => undefined)}
              >
                <MaterialCommunityIcons name="map-plus" size={19} color={theme.accent} />
                <Text style={styles.linkText}>{s.requestMap}</Text>
              </Pressable>
            </Collapsible>
          ) : null}

          {/* Every navigation option in one group, closed by default (author's request). */}
          {show.navigation ? (
            <Collapsible title={s.navigation} icon="navigation-variant-outline" forceOpen={show.searching}>
              {/* The arrival time's pace belongs with the trip (author's request). */}
              {show.time ? (
                <>
                  <Text style={styles.sectionTitle}>{s.timeAdjustment}</Text>
                  {/*
            What the app learnt stays visible and can be forgotten. A value
            learnt in silence that nobody can see or clear is the kind of thing
            that, the day it goes wrong, has no explanation at all.
          */}
                  <View style={styles.switchRow}>
                    <View style={styles.switchText}>
                      <Text style={styles.switchLabel}>{s.paceLearning}</Text>
                    </View>
                    <Switch
                      value={settings.paceLearning}
                      onValueChange={(next) => update('paceLearning', next)}
                      trackColor={{ true: theme.accent, false: theme.border }}
                    />
                  </View>
                  {ritmo && settings.paceLearning ? (
                    <>
                      <Text style={styles.note}>{s.paceNote(ritmo)}</Text>
                      <Pressable style={styles.forgetRow} onPress={forgetPace}>
                        <MaterialCommunityIcons name="speedometer" size={19} color={theme.danger} />
                        <Text style={styles.clearText}>{s.forgetPace}</Text>
                      </Pressable>
                    </>
                  ) : null}
                  {/* Learning needs the Keystore vault and background GPS: Android only. */}
                  {ON_WEB ? null : <LearningSettings onShowPlace={onShowPlace} />}
                </>
              ) : null}
              {show.voice ? (
                <>
                  <View style={styles.switchRow}>
                    <View style={styles.switchText}>
                      <Text style={styles.switchLabel}>{s.voice}</Text>
                      {/*
                  Only when the phone does **not** have the region's voice. The app
                  cannot install voices — that is Android's settings — but it can
                  say why an accent nobody asked for is heard, which otherwise
                  reads as an app fault.
                */}
                      {hasRegionVoice(language) === false ? (
                        <Text style={styles.switchHint}>{s.voiceRegionHint}</Text>
                      ) : null}
                    </View>
                    <Switch
                      value={settings.voiceGuidance}
                      onValueChange={(next) => update('voiceGuidance', next)}
                      trackColor={{ true: theme.accent, false: theme.border }}
                    />
                  </View>
                </>
              ) : null}

              {show.limit ? (
                <>
                  <View style={styles.switchRow}>
                    <View style={styles.switchText}>
                      <Text style={styles.switchLabel}>{s.speedLimit}</Text>
                    </View>
                    <Switch
                      value={settings.speedLimitAlerts}
                      onValueChange={(next) => update('speedLimitAlerts', next)}
                      trackColor={{ true: theme.accent, false: theme.border }}
                    />
                  </View>
                </>
              ) : null}

              {show.cameras ? (
                <>
                  <View style={styles.switchRow}>
                    <View style={styles.switchText}>
                      <Text style={styles.switchLabel}>{s.cameras}</Text>
                      <Text style={styles.switchHint}>{s.camerasHint}</Text>
                    </View>
                    <Switch
                      value={settings.speedCameraAlerts}
                      onValueChange={(next) => update('speedCameraAlerts', next)}
                      trackColor={{ true: theme.accent, false: theme.border }}
                    />
                  </View>
                </>
              ) : null}

              {show.tolls ? (
                <>
                  <View style={styles.switchRow}>
                    <View style={styles.switchText}>
                      <Text style={styles.switchLabel}>{s.tolls}</Text>
                      <Text style={styles.switchHint}>{s.tollsHint}</Text>
                    </View>
                    <Switch
                      value={settings.avoidTolls}
                      onValueChange={(next) => update('avoidTolls', next)}
                      trackColor={{ true: theme.accent, false: theme.border }}
                    />
                  </View>
                </>
              ) : null}

              {show.speed ? (
                <>
                  <View style={styles.switchRow}>
                    <View style={styles.switchText}>
                      <Text style={styles.switchLabel}>{s.speed}</Text>
                    </View>
                    <Switch
                      value={settings.showSpeed}
                      onValueChange={(next) => update('showSpeed', next)}
                      trackColor={{ true: theme.accent, false: theme.border }}
                    />
                  </View>
                  <Text style={styles.note}>{s.speedNote}</Text>
                </>
              ) : null}

              {/*
                The car's fuel and range, for stops on drives longer than it
                goes (`refuelStops.ts`; author's request, December 2026).
              */}
              {show.car ? (
                <>
                  <Text style={styles.sectionTitle}>{s.myCar}</Text>
                  <View style={styles.chipWrap}>
                    {CAR_FUELS.map((fuel) => (
                      <Pressable
                        key={fuel}
                        style={[styles.chip, settings.carFuel === fuel && styles.chipOn]}
                        onPress={() => update('carFuel', fuel)}
                      >
                        <Text style={[styles.chipText, settings.carFuel === fuel && styles.chipTextOn]}>
                          {s.carFuels[fuel]}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  {settings.carFuel !== 'none' ? (
                    <>
                      <Text style={styles.note}>
                        {settings.carFuel === 'electric' ? s.carRangeElectric : s.carRange}
                      </Text>
                      <View style={styles.chipWrap}>
                        {CAR_RANGES_KM.map((km) => (
                          <Pressable
                            key={km}
                            style={[styles.chip, settings.carRangeKm === km && styles.chipOn]}
                            onPress={() => update('carRangeKm', km)}
                          >
                            <Text style={[styles.chipText, settings.carRangeKm === km && styles.chipTextOn]}>
                              {`${km} km`}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    </>
                  ) : null}
                </>
              ) : null}

              {show.battery ? (
                <>
                  <View style={styles.switchRow}>
                    <View style={styles.switchText}>
                      <Text style={styles.switchLabel}>{s.batterySaver}</Text>
                      <Text style={styles.switchHint}>{s.batterySaverHint}</Text>
                    </View>
                    <Switch
                      value={settings.batterySaver}
                      onValueChange={(next) => update('batterySaver', next)}
                      trackColor={{ true: theme.accent, false: theme.border }}
                    />
                  </View>
                </>
              ) : null}
            </Collapsible>
          ) : null}

          {show.noticesSection ? (
            <Collapsible title={s.notifications} icon="bell-outline" forceOpen={show.searching}>
              {(
                [
                  // No notifications on the web: only the two that are not.
                  ...(ON_WEB
                    ? []
                    : ([
                        ['notifyDirections', s.notifyDirections],
                        ['notifyGetOff', s.notifyGetOff],
                        ['notifyParking', s.notifyParking],
                        ['notifyUpdates', s.notifyUpdates],
                      ] as const)),
                  ['suggestOnOpen', s.suggestOnOpen],
                  ['routeHints', s.routeHints],
                ] as const
              ).map(([key, label]) => (
                <View key={key} style={styles.switchRow}>
                  <View style={styles.switchText}>
                    <Text style={styles.switchLabel}>{label}</Text>
                  </View>
                  <Switch
                    value={settings[key]}
                    onValueChange={(next) => update(key, next)}
                    trackColor={{ true: theme.accent, false: theme.border }}
                  />
                </View>
              ))}
              {/*
                What the suggestion learnt — where from, where to, when — seen
                and cleared here, like the learnt pace: nothing kept in silence.
              */}
              {learntTrips.length > 0 ? (
                <Pressable style={styles.forgetRow} onPress={forgetTripHabits}>
                  <MaterialCommunityIcons name="history" size={19} color={theme.danger} />
                  <Text style={styles.clearText}>{s.forgetTrips(learntTrips.length)}</Text>
                </Pressable>
              ) : null}
            </Collapsible>
          ) : null}

          {show.data ? (
            <Collapsible title={s.dataUsage} icon="swap-vertical" forceOpen={show.searching}>
              {show.vehicles ? (
            <>
              <View style={styles.switchRow}>
                <View style={styles.switchText}>
                  <Text style={styles.switchLabel}>{s.showVehicles}</Text>
                  {/*
                The cost has to be written. The service cannot be asked for just
                the area in view — the whole fleet comes every time, by far the
                heaviest request this app makes.
              */}
                  <Text style={styles.switchHint}>{s.showVehiclesCost}</Text>
                </View>
                <Switch
                  value={settings.showVehicles}
                  onValueChange={(next) => update('showVehicles', next)}
                  trackColor={{ true: theme.accent, false: theme.border }}
                />
              </View>
            </>
          ) : null}

              {show.satellite ? (
            <>
              <Text style={styles.sectionTitle}>{s.satelliteDetail}</Text>
              <ChoiceRow
                options={SATELLITE_DETAILS}
                label={(id) => s.satelliteDetails[id]}
                value={settings.satelliteDetail}
                onChange={(id) => update('satelliteDetail', id)}
                styles={styles}
                theme={theme}
              />
              {settings.satelliteDetail === 'alta' ? (
                <Text style={styles.note}>{s.satelliteHighHint}</Text>
              ) : null}
            </>
          ) : null}

              {show.mobileMaps ? (
                <View style={styles.switchRow}>
                  <View style={styles.switchText}>
                    <Text style={styles.switchLabel}>{s.mapsOnMobileData}</Text>
                  </View>
                  <Switch
                    value={settings.mapsOnMobileData}
                    onValueChange={(next) => update('mapsOnMobileData', next)}
                    trackColor={{ true: theme.accent, false: theme.border }}
                  />
                </View>
              ) : null}

              {show.backup ? (
                <>
                  <Text style={styles.sectionTitle}>{s.backup}</Text>
                  {backup.failed || (backup.folder && backup.writtenAt) ? (
                    <Text style={styles.note}>
                      {backup.failed
                        ? s.backupFailed
                        : s.backupWritten(shortWhen(backup.writtenAt ?? 0))}
                    </Text>
                  ) : null}
                  <Pressable
                    style={styles.forgetRow}
                    onPress={() => void chooseBackupFolderWithNotice(shortWhen)}
                  >
                    <MaterialCommunityIcons name="folder-sync-outline" size={19} color={theme.accent} />
                    <Text style={styles.linkText}>
                      {backup.folder && !backup.failed ? s.backupChange : s.backupChoose}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={styles.forgetRow}
                    onPress={() => void restoreWithNotice()}
                  >
                    <MaterialCommunityIcons name="backup-restore" size={19} color={theme.accent} />
                    <Text style={styles.linkText}>{s.backupRestore}</Text>
                  </Pressable>
                </>
              ) : null}

              {show.storage ? (
                <>
                  <Text style={styles.sectionTitle}>{s.storage}</Text>
                  <Text style={styles.note}>
                    {s.storageUsed(storage.maps, storage.timetables)}
                  </Text>
                </>
              ) : null}
            </Collapsible>
          ) : null}

          {/*
            Services that need the person's own account and key (author's
            request): a drop-down per country, one for any country, and a way
            to ask for one that is missing, like the maps.
          */}
          {show.accounts ? (
            <Collapsible title={s.accounts} icon="key-variant" forceOpen={show.searching}>
              <AccountServices forceOpen={show.searching} />
              <Text style={styles.note}>{s.accountsNote}</Text>
              <Pressable
                style={styles.forgetRow}
                onPress={() => void Linking.openURL(SERVICE_REQUEST_URL).catch(() => undefined)}
              >
                <MaterialCommunityIcons name="key-plus" size={19} color={theme.accent} />
                <Text style={styles.linkText}>{s.requestService}</Text>
              </Pressable>
            </Collapsible>
          ) : null}

          {show.aboutSection ? (
            <Collapsible title={s.about} icon="information-outline" forceOpen={show.searching || novaVersao != null}>
              {show.updates ? (
            <>
              <Text style={styles.sectionTitle}>{s.updates}</Text>
              <Updates found={novaVersao} onFound={onUpdateFound} />
            </>
          ) : null}

          {show.feedback ? (
            <>
              <Text style={styles.sectionTitle}>{s.feedback}</Text>
              <FeedbackForm />
            </>
          ) : null}

          {/* Donations, once the author's page exists (`DONATE_URL`). */}
          {show.donate ? (
            <>
              <Pressable
                style={styles.forgetRow}
                onPress={() => void Linking.openURL(DONATE_URL).catch(() => undefined)}
              >
                <MaterialCommunityIcons name="heart-outline" size={19} color={theme.accent} />
                <Text style={styles.linkText}>{s.donate}</Text>
              </Pressable>
              <Text style={styles.note}>{s.donateHint}</Text>
            </>
          ) : null}

          {show.about ? (
            <>
              <Text style={styles.about}>{s.aboutText}</Text>
              {/* The web version, to pass on to someone with an iPhone or a computer. */}
              {ON_WEB ? null : (
                <Pressable
                  style={styles.forgetRow}
                  onPress={() => void Linking.openURL(WEB_URL).catch(() => undefined)}
                >
                  <MaterialCommunityIcons name="web" size={19} color={theme.accent} />
                  <Text style={styles.linkText}>{s.webVersion}</Text>
                </Pressable>
              )}
              <PerfCard visible={visible} />

              {/*
            The credits. Several of these services require attribution by
            licence — not a courtesy, a condition of use. Proper names are not
            translated; what each one does is.
          */}
              <Pressable
                style={styles.creditRow}
                onPress={() => void Linking.openURL('https://www.openstreetmap.org/copyright').catch(() => undefined)}
              >
                <Text style={styles.creditName}>OpenStreetMap</Text>
                <Text style={styles.creditRole}>{s.credits.osm}</Text>
              </Pressable>

              <Pressable
                style={styles.creditRow}
                onPress={() => void Linking.openURL('https://routing.openstreetmap.de/about.html').catch(() => undefined)}
              >
                <Text style={styles.creditName}>OSRM, FOSSGIS</Text>
                <Text style={styles.creditRole}>{s.credits.osrm}</Text>
              </Pressable>

              <View style={styles.creditRow}>
                <Text style={styles.creditName}>Overpass</Text>
                <Text style={styles.creditRole}>{s.credits.overpass}</Text>
              </View>

              {/* CC BY 4.0: the forecast's attribution is a condition of use. */}
              <Pressable
                style={styles.creditRow}
                onPress={() => void Linking.openURL('https://open-meteo.com/').catch(() => undefined)}
              >
                <Text style={styles.creditName}>Open-Meteo</Text>
                <Text style={styles.creditRole}>{s.credits.weather}</Text>
              </Pressable>
            </>
          ) : null}
            </Collapsible>
          ) : null}

          </ScrollView>
      </Animated.View>
    </Modal>
  );
}

/** Lower case, without accents: "Navegação" is found by "navegacao". */
function normalise(text: string): string {
  const lower = text.toLowerCase();
  return typeof lower.normalize === 'function'
    ? lower.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    : lower;
}

function makeStyles(theme: Theme, insets: EdgeInsets) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: theme.surface,
      // Abaixo da barra de estado e da câmara.
      paddingTop: insets.top + 14,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 20,
      paddingBottom: 16,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
    },
    title: {
      fontSize: 24,
      fontWeight: '700',
      color: theme.text,
      letterSpacing: -0.4,
    },
    closeButton: {
      padding: 6,
      borderRadius: 12,
      backgroundColor: theme.surfaceMuted,
    },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginHorizontal: 20,
      marginTop: 12,
      paddingHorizontal: 12,
      borderRadius: 12,
      backgroundColor: theme.surfaceMuted,
    },
    searchInput: {
      flex: 1,
      paddingVertical: 9,
      fontSize: 15,
      color: theme.text,
    },
    content: {
      padding: 20,
      paddingBottom: insets.bottom + 36,
    },
    sectionTitle: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.6,
      marginTop: 26,
    },
    sectionHint: {
      fontSize: 13,
      color: theme.textMuted,
      marginTop: 5,
    },
    chipWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 10,
    },
    chip: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 8,
      backgroundColor: theme.surfaceMuted,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    chipOn: {
      backgroundColor: theme.accent,
      borderColor: theme.accent,
    },
    chipText: {
      fontSize: 13,
      color: theme.text,
    },
    chipTextOn: {
      color: theme.onAccent,
      fontWeight: '600',
    },
    choiceRow: {
      flexDirection: 'row',
      gap: 10,
      marginTop: 12,
    },
    choice: {
      flex: 1,
      alignItems: 'center',
      gap: 6,
      paddingVertical: 14,
      borderRadius: 10,
      backgroundColor: theme.surfaceMuted,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    choiceActive: {
      backgroundColor: theme.accent,
      borderColor: theme.accent,
    },
    choiceLabel: {
      fontSize: 13,
      fontWeight: '600',
      color: theme.text,
    },
    choiceLabelActive: {
      color: theme.onAccent,
    },
    clearButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      marginTop: 14,
      borderRadius: 10,
      paddingVertical: 13,
      backgroundColor: theme.surfaceMuted,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    linkText: {
      color: theme.accent,
      fontSize: 15,
      fontWeight: '700',
    },
    clearText: {
      color: theme.danger,
      fontSize: 15,
      fontWeight: '700',
    },
    note: {
      fontSize: 12,
      color: theme.textMuted,
      marginTop: 10,
      lineHeight: 17,
    },
    /*
     * The last crash. It looks like a notice, not a setting, because it is not
     * one — it is something that happened and can be cleared once read.
     */
    falha: {
      backgroundColor: theme.surface,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: theme.danger,
      padding: 14,
      gap: 8,
      marginBottom: 8,
    },
    falhaTitulo: {
      fontSize: 15,
      fontWeight: '700',
      color: theme.danger,
    },
    falhaHint: {
      fontSize: 12,
      color: theme.textMuted,
      lineHeight: 17,
    },
    falhaMensagem: {
      fontSize: 13,
      fontWeight: '600',
      color: theme.text,
    },
    falhaPilha: {
      fontSize: 10,
      lineHeight: 14,
      color: theme.textMuted,
    },
    falhaBotao: {
      alignSelf: 'flex-start',
      paddingVertical: 8,
      paddingHorizontal: 14,
      borderRadius: 8,
      backgroundColor: theme.background,
    },
    falhaBotaoTexto: {
      fontSize: 13,
      fontWeight: '600',
      color: theme.textMuted,
    },
    forgetRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 13,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
    },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 16,
      marginTop: 14,
    },
    switchText: {
      flex: 1,
    },
    switchLabel: {
      fontSize: 15,
      fontWeight: '600',
      color: theme.text,
    },
    switchHint: {
      fontSize: 12,
      color: theme.textMuted,
      marginTop: 4,
      lineHeight: 17,
    },
    about: {
      fontSize: 13,
      color: theme.textMuted,
      marginTop: 10,
      lineHeight: 19,
    },
    creditRow: {
      marginTop: 14,
    },
    creditName: {
      fontSize: 15,
      fontWeight: '600',
      color: theme.accent,
    },
    creditRole: {
      fontSize: 12,
      color: theme.textMuted,
      marginTop: 2,
    },
  });
}

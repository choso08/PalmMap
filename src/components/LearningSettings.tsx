import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Linking, Platform, Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { setHomeWork } from '../services/homeWork';
import {
  askBackgroundPermission,
  canLearn,
  forgetLearnt,
  guessHomeWork,
  hasBackgroundPermission,
  learningNeedsPermission,
  watchLearnt,
  type FrequentPlace,
  type Learnt,
} from '../services/movementLearning';
import { addressAt } from '../services/nominatim';
import { useSecureScreen } from '../services/screenGuard';
import { useSettings, useT, useTheme } from '../settings';
import type { Theme } from '../theme';
import type { Coordinates, Place } from '../types/geo';

const SHOWN_MAX = 6;

/** Days since the oldest night or working day kept, or null when none is. */
function daysLearnt(learnt: Learnt | null): number | null {
  let oldest: string | null = null;
  for (const place of learnt?.places ?? []) {
    for (const day of [...place.nights, ...place.workdays]) {
      if (oldest === null || day < oldest) {
        oldest = day;
      }
    }
  }
  if (!oldest) {
    return null;
  }
  const at = new Date(`${oldest}T12:00:00`).getTime();
  return Number.isFinite(at) ? Math.max(1, Math.round((Date.now() - at) / 86_400_000)) : null;
}

/**
 * The "Learn from my movements" switch and what it learnt (Settings →
 * Navigation). What is learnt is shown and can be deleted — the same rule as
 * the learnt pace: nothing learnt in silence.
 */
export function LearningSettings({ onShowPlace }: { onShowPlace?: (at: Coordinates) => void }) {
  const theme = useTheme();
  const strings = useT();
  const s = strings.learning;
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { settings, update } = useSettings();
  const [learnt, setLearnt] = useState<Learnt | null>(null);
  useEffect(() => watchLearnt(setLearnt), []);
  /**
   * On, but without "Allow all the time" — a copy restored on a new install
   * brings the switch back on, never the permission: it said nothing and
   * learnt nothing.
   */
  const [needsPermission, setNeedsPermission] = useState(false);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!settings.learnFromMovements) {
      setNeedsPermission(false);
      return;
    }
    let cancelled = false;
    void learningNeedsPermission().then((missing) => {
      if (!cancelled) {
        setNeedsPermission(missing);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [settings.learnFromMovements, asking]);

  const askAgain = async () => {
    if (asking) {
      return;
    }
    setAsking(true);
    try {
      if (!(await askBackgroundPermission())) {
        Alert.alert(s.deniedTitle, s.deniedBody);
      }
    } finally {
      setAsking(false);
    }
  };

  /**
   * Deleting weeks of learning is not one tap away (author, 1 December 2026:
   * "too ordinary for deleting data that took so long"): the first question
   * says what goes — how many places, over how many days — and that it cannot
   * be undone; a second one asks again before anything is deleted. `after`
   * runs whichever way it ends.
   */
  const confirmForget = (after?: () => void) => {
    const count = learnt?.places.length ?? 0;
    const days = daysLearnt(learnt);
    Alert.alert(
      s.forgetTitle,
      s.forgetBody(count, days),
      [
        { text: strings.common.cancel, style: 'cancel', onPress: after },
        {
          text: s.forgetNext,
          style: 'destructive',
          onPress: () =>
            Alert.alert(
              s.forgetSureTitle,
              s.forgetSureBody,
              [
                { text: s.keep, style: 'cancel', onPress: after },
                {
                  text: s.forgetConfirm,
                  style: 'destructive',
                  onPress: () => {
                    void forgetLearnt();
                    after?.();
                  },
                },
              ],
              { cancelable: true, onDismiss: after },
            ),
        },
      ],
      { cancelable: true, onDismiss: after },
    );
  };

  const toggle = async (next: boolean) => {
    if (!next) {
      update('learnFromMovements', false);
      // Turned off, the app no longer reads the position in the background,
      // but Android keeps "Allow all the time" until the person lowers it
      // (an app cannot give a permission back) — so it is said, with the way
      // there (author's report, 1 December 2026: the system's "accessing your
      // location" notice right after turning it off).
      // Only from Android 10: before it, location had no "while using" choice
      // and the background answer is the foreground one.
      const lowerPermission = () =>
        Platform.OS === 'android' &&
        Platform.Version >= 29 &&
        void hasBackgroundPermission().then((granted) => {
          if (granted) {
            Alert.alert(s.permissionTitle, s.permissionBody, [
              { text: s.notNow, style: 'cancel' },
              { text: s.openSettings, onPress: () => void Linking.openSettings() },
            ]);
          }
        });
      // Offered to delete everything at once, not left lying; then the
      // permission, one question at a time.
      if (learnt?.places.length) {
        Alert.alert(
          s.offTitle,
          s.offBody,
          [
            { text: s.keep, style: 'cancel', onPress: lowerPermission },
            { text: s.forget, style: 'destructive', onPress: () => confirmForget(lowerPermission) },
          ],
          { cancelable: true, onDismiss: lowerPermission },
        );
      } else {
        lowerPermission();
      }
      return;
    }
    if (!canLearn() || asking) {
      return;
    }
    // Asked when turned on, never by itself. One request at a time: a second
    // tap while Android's dialog opens would ask twice.
    setAsking(true);
    try {
      if (await askBackgroundPermission()) {
        update('learnFromMovements', true);
      } else {
        Alert.alert(s.deniedTitle, s.deniedBody);
      }
    } finally {
      setAsking(false);
    }
  };

  const places = learnt?.places ?? [];
  // What was learnt (where one sleeps and works) stays out of screenshots
  // and the recent-apps thumbnail while it is on screen.
  useSecureScreen(places.length > 0);
  const guess = guessHomeWork(places);
  const shown = [...places].sort((a, b) => b.minutes - a.minutes).slice(0, SHOWN_MAX);

  const saveAs = async (kind: 'home' | 'work', place: FrequentPlace) => {
    const named = await addressAt(place.coordinates).catch(() => null);
    const value: Place = named ?? {
      id: -Date.now(),
      name: kind === 'home' ? strings.saved.home : strings.saved.work,
      address: `${place.coordinates.latitude.toFixed(5)}, ${place.coordinates.longitude.toFixed(5)}`,
      coordinates: place.coordinates,
    };
    setHomeWork(kind, { ...value, coordinates: place.coordinates });
  };

  return (
    <>
      <View style={styles.switchRow}>
        <View style={styles.switchText}>
          <Text style={styles.switchLabel}>{s.title}</Text>
          <Text style={styles.hint}>{s.hint}</Text>
          <Text style={styles.hint}>{s.privacy}</Text>
        </View>
        <Switch
          value={settings.learnFromMovements}
          onValueChange={(next) => void toggle(next)}
          trackColor={{ true: theme.accent, false: theme.border }}
        />
      </View>
      {needsPermission ? (
        <Pressable onPress={() => void askAgain()} accessibilityRole="button">
          <Text style={styles.warning}>{s.needsPermission}</Text>
        </Pressable>
      ) : null}

      {settings.learnFromMovements || places.length ? (
        <>
          <Text style={styles.section}>{s.places}</Text>
          {shown.length === 0 ? <Text style={styles.hint}>{s.none}</Text> : null}
          {shown.map((place) => {
            const isHome = guess.home === place;
            const isWork = guess.work === place;
            return (
              <View key={place.id} style={styles.place}>
                <Pressable
                  style={styles.placeMain}
                  onPress={() => onShowPlace?.(place.coordinates)}
                  accessibilityLabel={s.show}
                >
                  <MaterialCommunityIcons
                    name={isHome ? 'home-outline' : isWork ? 'briefcase-outline' : 'map-marker-outline'}
                    size={20}
                    color={theme.accent}
                  />
                  <View style={styles.switchText}>
                    <Text style={styles.placeTitle}>
                      {isHome ? s.looksHome : isWork ? s.looksWork : s.show}
                    </Text>
                    <Text style={styles.hint}>
                      {s.visits(place.visits, Math.max(1, Math.round(place.minutes / 60)))}
                    </Text>
                  </View>
                </Pressable>
                {isHome || isWork ? (
                  <Pressable
                    style={styles.chip}
                    onPress={() => void saveAs(isHome ? 'home' : 'work', place)}
                  >
                    <Text style={styles.chipText}>{isHome ? s.setHome : s.setWork}</Text>
                  </Pressable>
                ) : null}
              </View>
            );
          })}
          {places.length ? (
            <Pressable
              style={styles.forgetRow}
              onPress={() => confirmForget()}
            >
              <MaterialCommunityIcons name="delete-outline" size={19} color={theme.danger} />
              <Text style={styles.forgetText}>{s.forget}</Text>
            </Pressable>
          ) : null}
        </>
      ) : null}
    </>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
    switchText: { flex: 1 },
    switchLabel: { fontSize: 15, color: theme.text },
    hint: { fontSize: 12, color: theme.textMuted, marginTop: 2 },
    warning: { fontSize: 13, color: theme.danger, paddingBottom: 8 },
    section: { marginTop: 6, fontSize: 13, fontWeight: '700', color: theme.textMuted },
    place: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
    placeMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
    placeTitle: { fontSize: 14, color: theme.text },
    chip: {
      backgroundColor: theme.accent,
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    chipText: { color: theme.onAccent, fontWeight: '700', fontSize: 13 },
    forgetRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
    forgetText: { fontSize: 14, color: theme.danger },
  });
}

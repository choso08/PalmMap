import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';

import { PanoramaView, type PanoramaEvent, type PanoramaHandle } from './PanoramaView';
import { ON_WEB } from '../services/config';
import { markMapillaryImagesBlocked } from '../services/mapillary';
import { PHOTO_HEADERS } from '../services/photos';
import {
  monthOf,
  openPictureNear,
  otherDates,
  pictureById,
  picturesBySource,
  preloadAround,
  type StreetPicture,
} from '../services/streetView';
import { useLanguage, useT, useTheme } from '../settings';
import type { Theme } from '../theme';
import type { Coordinates } from '../types/geo';

interface Props {
  /** The picture to open with, or null when closed. */
  picture: StreetPicture | null;
  /** Closing: where the last picture shown was, for the map to go there. */
  onClose: (at: Coordinates | null) => void;
}

/**
 * Street view, from Panoramax (and Mapillary with the person's key): one
 * picture at a time, with arrows along the sequence — as walking along the
 * street in Google's.
 *
 * Drawn by a WebGL viewer (`PanoramaView`, `panoramaHtml.ts`): a 360° picture
 * is the true sphere — look all around, up and down, pinch to zoom, a flick
 * keeps turning — and a plain one can be pinched and moved. Each new picture
 * fades in over the last, its small version first, and a 360° one opens
 * facing where one was looking. **Forward is where one faces** (author, 2
 * December 2026: "smarter"): turned round in a 360° picture, the forward arrow
 * walks back along the sequence. If WebGL cannot draw, plain images instead.
 *
 * The credit the licence asks for (CC BY-SA 4.0, the author's name) is always
 * on screen.
 */
export function StreetViewSheet({ picture, onClose }: Props) {
  const theme = useTheme();
  const strings = useT();
  const s = strings.streetView;
  const language = useLanguage();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeStyles(theme, insets), [theme, insets]);

  /** The picture being shown (or arriving). */
  const [shown, setShown] = useState<StreetPicture | null>(picture);
  /** Its big version is drawn (the spinner goes). */
  const [fullFor, setFullFor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  /** The failure was this browser refusing Mapillary: said so, not "could not open". */
  const [blockedHere, setBlockedHere] = useState(false);
  /** WebGL could not draw (no WebGL, or a picture without CORS): plain images instead. */
  const [plain, setPlain] = useState(false);
  /** Whether a 360° picture was turned yet: the hint shows until then. */
  const [turned, setTurned] = useState(false);
  const asking = useRef(0);
  const viewer = useRef<PanoramaHandle>(null);
  /**
   * Which way one is looking, degrees from north: kept from picture to
   * picture, so the next one opens facing the same way, as walking in Google's.
   */
  const looking = useRef<number | null>(null);
  /** Facing against the sequence (looking back in a 360° picture). */
  const [facingBack, setFacingBack] = useState(false);
  /**
   * The other dates at the place tapped, newest first (`otherDates`), as
   * Google's "see more dates"; gone once one walks away from it.
   */
  const [dates, setDates] = useState<StreetPicture[]>(() => (picture ? otherDates(picture.id) : []));
  const [datesOpen, setDatesOpen] = useState(false);
  /** Each service's picture at the place tapped, when both have one: the switch. */
  const [sources, setSources] = useState<Partial<Record<StreetPicture['source'], StreetPicture>>>(() =>
    picture ? picturesBySource(picture.id) : {},
  );

  const present = (next: StreetPicture) => {
    setShown(next);
    setFailed(false);
    setBlockedHere(false);
    const yaw =
      next.spherical && looking.current !== null && next.azimuth !== null
        ? ((((looking.current - next.azimuth) % 360) + 540) % 360) - 180
        : 0;
    setFacingBack(Math.abs(yaw) > 90);
    viewer.current?.show({ uri: next.uri, thumb: next.thumbUri, sphere: next.spherical, yaw });
  };

  // A new picture from outside (another tap on the map) replaces the one shown.
  const [openedWith, setOpenedWith] = useState(picture);
  if (openedWith !== picture) {
    setOpenedWith(picture);
    setShown(picture);
    setFailed(false);
    setLoading(false);
    setTurned(false);
    setFacingBack(false);
    setFullFor(null);
    setPlain(false);
    setDates(picture ? otherDates(picture.id) : []);
    setSources(picture ? picturesBySource(picture.id) : {});
    setDatesOpen(false);
    looking.current = null;
    asking.current += 1;
  }
  useEffect(() => {
    if (picture) {
      present(picture);
      preloadAround(picture, 'next', (uri) => viewer.current?.warm([uri]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picture]);

  /**
   * One step along the street. "Forward" is where one is looking: in a 360°
   * picture turned to face back, it is the picture before in the sequence.
   */
  const go = (way: 'forward' | 'back') => {
    if (!shown) {
      return;
    }
    const ahead: 'next' | 'prev' = facingBack ? 'prev' : 'next';
    const dir: 'next' | 'prev' = way === 'forward' ? ahead : ahead === 'next' ? 'prev' : 'next';
    const id = shown[dir];
    if (!id) {
      return;
    }
    const token = ++asking.current;
    setLoading(true);
    setFailed(false);
    setDates([]);
    setSources({});
    setDatesOpen(false);
    pictureById(id, shown.collection || undefined)
      .then((next) => {
        if (token !== asking.current) {
          return;
        }
        setLoading(false);
        if (next) {
          present(next);
          preloadAround(next, dir, (uri) => viewer.current?.warm([uri]));
        } else {
          setFailed(true);
        }
      })
      .catch(() => {
        if (token === asking.current) {
          setLoading(false);
          setFailed(true);
        }
      });
  };
  /** Another date at the same place. */
  const pickDate = (other: StreetPicture) => {
    const token = ++asking.current;
    setLoading(true);
    setFailed(false);
    pictureById(other.id, other.collection || undefined)
      .then((next) => {
        if (token !== asking.current) {
          return;
        }
        setLoading(false);
        if (next) {
          present(next);
          preloadAround(next, 'next', (uri) => viewer.current?.warm([uri]));
        } else {
          setFailed(true);
        }
      })
      .catch(() => {
        if (token === asking.current) {
          setLoading(false);
          setFailed(true);
        }
      });
  };
  const monthName = (p: StreetPicture) =>
    p.takenAt
      ? new Date(p.takenAt).toLocaleDateString(language === 'en' ? 'en-GB' : 'pt-PT', { month: 'short', year: 'numeric' })
      : '';

  const goRef = useRef(go);
  goRef.current = go;

  /**
   * A picture that will not load. A Mapillary one (Facebook's servers, which
   * some browsers block) gives way to Panoramax's nearest, when there is one
   * within 100 m; otherwise, and for Panoramax's own, it says so.
   */
  const pictureFailed = () => {
    const p = shownRef.current;
    if (p?.source !== 'mapillary') {
      setFailed(true);
      return;
    }
    // In a browser this is its tracking protection or a blocker refusing
    // Facebook's servers: Mapillary is left out here from now on.
    if (ON_WEB) {
      markMapillaryImagesBlocked();
    }
    const token = ++asking.current;
    openPictureNear(p.coordinates, 100)
      .then((other) => {
        if (token !== asking.current) {
          return;
        }
        if (other && other.source !== 'mapillary') {
          present(other);
        } else {
          setBlockedHere(ON_WEB);
          setFailed(true);
        }
      })
      .catch(() => {
        if (token === asking.current) {
          setFailed(true);
        }
      });
  };

  const onViewer = (e: PanoramaEvent) => {
    switch (e.type) {
      case 'loaded':
        setFullFor(shownRef.current?.id ?? null);
        break;
      case 'error':
        if (e.reason === 'load') {
          pictureFailed();
        } else {
          setPlain(true);
        }
        break;
      case 'turned':
        setTurned(true);
        break;
      case 'look': {
        const p = shownRef.current;
        if (p?.azimuth != null) {
          looking.current = (p.azimuth + e.deg + 360) % 360;
        }
        setFacingBack(Math.abs(e.deg) > 90);
        break;
      }
      case 'swipe':
        goRef.current(e.dir === 'next' ? 'forward' : 'back');
        break;
      default:
        break;
    }
  };
  const shownRef = useRef(shown);
  shownRef.current = shown;

  const date = shown?.takenAt
    ? new Date(shown.takenAt).toLocaleDateString(language === 'en' ? 'en-GB' : 'pt-PT', {
        month: 'long',
        year: 'numeric',
      })
    : null;

  // The dates of the service shown: switching service is the switch's job.
  const shownDates = shown ? dates.filter((d) => d.source === shown.source) : [];
  const bothSources = !!sources.panoramax && !!sources.mapillary;

  const ahead = shown ? shown[facingBack ? 'prev' : 'next'] : null;
  const behind = shown ? shown[facingBack ? 'next' : 'prev'] : null;

  return (
    <Modal
      visible={picture !== null}
      animationType="fade"
      onRequestClose={() => onClose(shown?.coordinates ?? null)}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View style={styles.screen}>
        <View style={styles.header}>
          <Pressable
            onPress={() => onClose(shown?.coordinates ?? null)}
            hitSlop={12}
            accessibilityLabel={strings.common.close}
          >
            <MaterialCommunityIcons name="arrow-left" size={24} color={VIEWER.ink} />
          </Pressable>
          <View style={styles.headerTexts}>
            <Text style={styles.title}>{s.title}</Text>
            {date && shownDates.length > 1 ? (
              <Pressable
                style={styles.dateButton}
                onPress={() => setDatesOpen((open) => !open)}
                hitSlop={8}
                accessibilityLabel={s.moreDates}
              >
                <Text style={styles.subtitle}>{s.taken(date)}</Text>
                <MaterialCommunityIcons
                  name={datesOpen ? 'chevron-up' : 'chevron-down'}
                  size={16}
                  color={VIEWER.inkSoft}
                />
              </Pressable>
            ) : date ? (
              <Text style={styles.subtitle}>{s.taken(date)}</Text>
            ) : null}
          </View>
          {bothSources && shown ? (
            <View style={styles.sourceSwitch} accessibilityRole="tablist">
              {(['panoramax', 'mapillary'] as const).map((kind) => {
                const on = shown.source === kind;
                return (
                  <Pressable
                    key={kind}
                    style={[styles.sourceTab, on && styles.sourceTabOn]}
                    onPress={() => {
                      const other = sources[kind];
                      if (!on && other) {
                        setDatesOpen(false);
                        pickDate(other);
                      }
                    }}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[styles.sourceText, on && styles.sourceTextOn]}>
                      {kind === 'panoramax' ? 'Panoramax' : 'Mapillary'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          {loading || (shown && fullFor !== shown.id && !failed) ? (
            <ActivityIndicator color={VIEWER.ink} />
          ) : null}
          {shown?.spherical ? (
            <MaterialCommunityIcons name="panorama-sphere-outline" size={22} color={VIEWER.ink} />
          ) : null}
        </View>

        {datesOpen && shownDates.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dates}>
            {shownDates.map((d) => {
              const on = shown !== null && monthOf(d) === monthOf(shown);
              return (
                <Pressable
                  key={d.id}
                  style={[styles.dateChip, on && styles.dateChipOn]}
                  onPress={() => pickDate(d)}
                >
                  <Text style={[styles.dateText, on && styles.dateTextOn]}>{monthName(d)}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        <View style={styles.picture}>
          {plain ? (
            shown ? (
              <Image
                key={shown.id}
                source={{ uri: shown.uri, headers: PHOTO_HEADERS }}
                style={StyleSheet.absoluteFill}
                resizeMode="contain"
                onLoad={() => setFullFor(shown.id)}
                onError={pictureFailed}
              />
            ) : null
          ) : (
            <PanoramaView ref={viewer} onEvent={onViewer} />
          )}
          {failed ? <Text style={styles.failed}>{blockedHere ? s.mapillaryBlocked : s.failed}</Text> : null}
          {shown?.spherical && !turned && !plain ? (
            <Text style={styles.hint} pointerEvents="none">
              {s.dragHint}
            </Text>
          ) : null}
        </View>

        <View style={styles.footer}>
          <Pressable
            style={[styles.step, !behind && styles.stepOff]}
            disabled={!behind}
            onPress={() => go('back')}
            accessibilityLabel={s.back}
          >
            <MaterialCommunityIcons name="chevron-left" size={30} color={theme.onAccent} />
          </Pressable>
          <Text style={styles.credit} numberOfLines={2}>
            {s.credit(shown?.author ?? null, shown?.source === 'mapillary' ? 'Mapillary' : 'Panoramax')}
          </Text>
          <Pressable
            style={[styles.step, !ahead && styles.stepOff]}
            disabled={!ahead}
            onPress={() => go('forward')}
            accessibilityLabel={s.forward}
          >
            <MaterialCommunityIcons name="chevron-right" size={30} color={theme.onAccent} />
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/**
 * A picture viewer is dark whatever the theme, as every gallery is: the
 * photo's own colours are what matters. These are its only colours not from
 * the theme — the recorded exception, like the map's blue dot.
 */
const VIEWER = {
  ground: '#000000',
  ink: '#FFFFFF',
  inkSoft: 'rgba(255,255,255,0.7)',
  pill: 'rgba(0,0,0,0.5)',
};

function makeStyles(theme: Theme, insets: EdgeInsets) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: VIEWER.ground,
      paddingTop: insets.top + 8,
      paddingBottom: insets.bottom + 8,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 16,
      paddingHorizontal: 16,
      paddingBottom: 8,
    },
    headerTexts: { flex: 1 },
    title: { color: VIEWER.ink, fontSize: 18, fontWeight: '700' },
    subtitle: { color: VIEWER.inkSoft, fontSize: 13 },
    dateButton: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start' },
    dates: { gap: 8, paddingHorizontal: 16, paddingBottom: 10 },
    dateChip: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: VIEWER.inkSoft,
    },
    dateChipOn: { backgroundColor: theme.accent, borderColor: theme.accent },
    dateText: { color: VIEWER.ink, fontSize: 13 },
    dateTextOn: { color: theme.onAccent, fontWeight: '600' },
    sourceSwitch: {
      flexDirection: 'row',
      borderRadius: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: VIEWER.inkSoft,
      overflow: 'hidden',
    },
    sourceTab: { paddingHorizontal: 10, paddingVertical: 5 },
    sourceTabOn: { backgroundColor: theme.accent },
    sourceText: { color: VIEWER.ink, fontSize: 12 },
    sourceTextOn: { color: theme.onAccent, fontWeight: '600' },
    picture: { flex: 1, justifyContent: 'center' },
    failed: {
      position: 'absolute',
      alignSelf: 'center',
      color: VIEWER.ink,
      fontSize: 15,
      paddingHorizontal: 24,
      textAlign: 'center',
    },
    hint: {
      position: 'absolute',
      bottom: 12,
      alignSelf: 'center',
      color: VIEWER.ink,
      fontSize: 13,
      backgroundColor: VIEWER.pill,
      paddingHorizontal: 12,
      paddingVertical: 4,
      borderRadius: 8,
      overflow: 'hidden',
    },
    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 12,
      paddingTop: 8,
    },
    step: {
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: theme.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepOff: { opacity: 0.3 },
    credit: { flex: 1, color: VIEWER.inkSoft, fontSize: 12, textAlign: 'center' },
  });
}

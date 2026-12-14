import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useEffect, useMemo, useState } from 'react';
import { Image, Linking, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import type { GestureResponderHandlers } from 'react-native';

import { useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';

import { fuelPricesAt, type StationPrices } from '../services/fuelPrices';
import { chargerAt, type Charger } from '../services/openChargeMap';
import { PHOTO_HEADERS, placePhotos, type PlacePhoto } from '../services/photos';
import { ReportPlace } from './ReportPlace';
import { useEta, useTheme, useT } from '../settings';
import type { Theme } from '../theme';
import type { Coordinates, Place } from '../types/geo';
import { formatDistance, formatDurationShort } from '../utils/format';
import { distanceMeters } from '../utils/geometry';
import { telLink, webLink } from '../utils/safeLink';
import {
  clock,
  openStatus,
  parseOpeningHours,
  weekdayOf,
  type WeeklyHours,
} from '../utils/openingHours';

const MODE_ICON = { driving: 'car', walking: 'walk', cycling: 'bike' } as const;

interface PlaceSheetProps {
  /**
   * The gestures of the handle at the top, so the sheet can be shrunk. They
   * come from `DraggableSheet` — see there why they stay on the handle only.
   */
  dragHandlers?: GestureResponderHandlers;
  /** The same drag on the header (`DraggableSheet`). */
  headerHandlers?: GestureResponderHandlers;
  place: Place;
  /** Where the person is, for "350 m" next to the category. */
  from?: Coordinates | null;
  favourite: boolean;
  onToggleFavourite: () => void;
  onRoute: () => void;
  /**
   * How long to get there in the chosen travel mode, as Maps puts on the
   * directions button; `null` while unknown (the button then says
   * "Directions").
   */
  travelTime?: {
    mode: 'driving' | 'walking' | 'cycling';
    distanceMeters: number;
    seconds: number;
    /** Extra seconds not paced: the walk to the parked car. */
    extraSeconds: number;
  } | null;
  /**
   * Add this place as a stop on the existing route. Only offered when there is
   * already a destination — before that there is no route to add a stop to.
   */
  onAddStop?: () => void;
  /** "Label": give this place a label of one's own (`LabelEditor`). */
  onLabel?: () => void;
  /** A Panoramax photo tapped: open it in street view (`StreetViewSheet`). */
  onOpenStreetPicture?: (pictureId: string) => void;
  onClose: () => void;
}

/**
 * A place's card, laid out the way the maps apps people know do it.
 *
 * Name, then kind and distance, then **whether it is open now** — the thing
 * people most want to know and the one OpenStreetMap's raw `opening_hours`
 * text hid. Then a row of round action buttons (directions first and filled),
 * then the details. Tapping the hours unfolds the whole week.
 *
 * When the hours cannot be read (`sunrise-sunset`, months, odd syntax), the
 * text is shown as written and there is no status line: a wrong "Open" sends
 * someone to a closed door. See `utils/openingHours.ts`.
 */
export function PlaceSheet({
  place,
  from,
  favourite,
  onToggleFavourite,
  onRoute,
  travelTime = null,
  onAddStop,
  onOpenStreetPicture,
  onLabel,
  onClose,
  dragHandlers,
  headerHandlers,
}: PlaceSheetProps) {
  const theme = useTheme();
  const strings = useT();
  const eta = useEta();
  const s = strings.place;
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeStyles(theme, insets), [theme, insets]);
  const [weekOpen, setWeekOpen] = useState(false);

  const { openingHours } = place.details ?? {};
  // From OpenStreetMap, which anyone edits: only a real web address and a
  // plain phone number are handed to Android (`safeLink.ts`).
  const website = webLink(place.details?.website);
  const tel = telLink(place.details?.phone);
  const phone = tel ? place.details?.phone : undefined;
  const week = useMemo(() => parseOpeningHours(openingHours), [openingHours]);

  // The status changes with the clock; once a minute is plenty.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => setWeekOpen(false), [place.id]);

  /*
    Photos, as in Google's card (author's request) — only from what is open:
    what OpenStreetMap links to, or the street right there (`placePhotos`).
    Asked again when the details arrive, since that is when the photo tags do.
  */
  const [photos, setPhotos] = useState<PlacePhoto[]>([]);
  // The report panel belongs to one place: another place closes it.
  const [reporting, setReporting] = useState(false);
  const [reportFor, setReportFor] = useState(place.id);
  if (reportFor !== place.id) {
    setReportFor(place.id);
    setReporting(false);
  }
  const photoTags = place.details?.photoTags;
  useEffect(() => {
    let cancelled = false;
    setPhotos([]);
    void placePhotos(place.details, place.coordinates).then((found) => {
      if (!cancelled) {
        setPhotos(found);
      }
    });
    return () => {
      cancelled = true;
    };
    // The tags, not the whole place: the card re-renders with the same place.
  }, [place.id, photoTags?.image, photoTags?.commons, photoTags?.wikidata, photoTags?.panoramax]);
  /*
    A fuel station's prices: DGEG in Portugal, Tankerkönig in Germany (with a
    key), each State's service in France, Austria, Slovenia and Croatia.
  */
  const isFuel = place.kindValue === 'fuel';
  const [fuel, setFuel] = useState<StationPrices | null>(null);
  useEffect(() => {
    setFuel(null);
    if (!isFuel) {
      return;
    }
    let cancelled = false;
    fuelPricesAt(place.coordinates)
      .then((found) => {
        if (!cancelled) {
          setFuel(found);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [place.id, isFuel, place.coordinates.latitude, place.coordinates.longitude]);
  /*
    A charger's plugs, power and stated price, from Open Charge Map — only
    with the person's own key (Settings, services with an account).
  */
  const isCharger = place.kindValue === 'charging_station';
  const [charger, setCharger] = useState<Charger | null>(null);
  useEffect(() => {
    setCharger(null);
    if (!isCharger) {
      return;
    }
    let cancelled = false;
    chargerAt(place.coordinates)
      .then((found) => {
        if (!cancelled) {
          setCharger(found);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [place.id, isCharger, place.coordinates.latitude, place.coordinates.longitude]);
  const fuelWhen = fuel?.prices.length
    ? shortStamp(Math.max(...fuel.prices.map((p) => p.updatedAt)))
    : '';
  const photoSources = [
    ...new Set(photos.map((p) => (p.source === 'commons' ? 'Wikimedia Commons' : p.source === 'panoramax' ? 'Panoramax' : ''))),
  ]
    .filter(Boolean)
    .join(', ');

  const status = week ? openStatus(week, now) : null;
  const statusLine = (() => {
    if (!status) {
      return null;
    }
    switch (status.kind) {
      case 'always':
        return { lead: s.open24h, leadColour: theme.open, rest: '' };
      case 'open':
        return status.closesSoon
          ? { lead: s.closesSoon, leadColour: theme.closingSoon, rest: clock(status.closesAt) }
          : { lead: s.openNow, leadColour: theme.open, rest: s.closesAt(clock(status.closesAt)) };
      case 'closed': {
        const time = clock(status.opensAt);
        const rest =
          status.inDays === 0
            ? s.opensAt(time)
            : status.inDays === 1
              ? s.opensTomorrow(time)
              : s.opensOn(s.weekdaysShort[status.weekday], time);
        return { lead: s.closedNow, leadColour: theme.danger, rest };
      }
      case 'closedForGood':
        return { lead: s.closedNow, leadColour: theme.danger, rest: '' };
    }
  })();

  const distance = from ? formatDistance(distanceMeters(from, place.coordinates)) : null;
  const subtitle = [place.category, distance].filter(Boolean).join(', ');

  const share = () => {
    const { latitude, longitude } = place.coordinates;
    const link = `https://www.openstreetmap.org/?mlat=${latitude.toFixed(6)}&mlon=${longitude.toFixed(6)}#map=18/${latitude.toFixed(6)}/${longitude.toFixed(6)}`;
    void Share.share({
      message: [place.name, place.address, link].filter(Boolean).join('\n'),
    }).catch(() => undefined);
  };

  type Action = { key: string; icon: string; label: string; onPress: () => void; primary?: boolean };
  const actions: Action[] = [
    {
      key: 'route',
      icon: travelTime ? MODE_ICON[travelTime.mode] : 'directions',
      label: travelTime
        ? formatDurationShort(
            eta(travelTime.distanceMeters, travelTime.seconds, null, travelTime.mode) +
              travelTime.extraSeconds,
          )
        : s.route,
      onPress: onRoute,
      primary: true,
    },
    ...(phone
      ? [{ key: 'call', icon: 'phone', label: s.call, onPress: () => void Linking.openURL(tel as string).catch(() => undefined) }]
      : []),
    {
      key: 'save',
      icon: favourite ? 'bookmark' : 'bookmark-outline',
      label: favourite ? s.unsave : s.save,
      onPress: onToggleFavourite,
    },
    ...(onLabel ? [{ key: 'label', icon: 'tag-plus-outline', label: strings.labels.label, onPress: onLabel }] : []),
    ...(onAddStop
      ? [{ key: 'stop', icon: 'map-marker-plus-outline', label: s.addWaypoint, onPress: onAddStop }]
      : []),
    { key: 'share', icon: 'share-variant-outline', label: s.share, onPress: share },
    ...(website
      ? [{ key: 'web', icon: 'web', label: s.website, onPress: () => void Linking.openURL(website).catch(() => undefined) }]
      : []),
    // Dropped pins (negative ids) are a point, not a business: nothing to report.
    ...(place.id > 0 || place.kindValue
      ? [{ key: 'report', icon: 'flag-outline', label: s.report, onPress: () => setReporting(true) }]
      : []),
  ];

  return (
    <View style={styles.container}>
      <View style={styles.handleZone} {...dragHandlers}>
        <View style={styles.handle} />
      </View>

      <View style={styles.header} {...headerHandlers}>
        <View style={styles.headerText}>
          <Text style={styles.name} numberOfLines={2}>
            {place.name}
          </Text>
          {subtitle ? (
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
          {statusLine ? (
            <Text style={styles.status} numberOfLines={1}>
              <Text style={{ color: statusLine.leadColour, fontWeight: '700' }}>
                {statusLine.lead}
              </Text>
              {statusLine.rest ? `, ${statusLine.rest}` : ''}
            </Text>
          ) : null}
        </View>
        <Pressable
          onPress={onClose}
          hitSlop={12}
          style={styles.closeButton}
          accessibilityLabel={strings.common.close}
        >
          <MaterialCommunityIcons name="close" size={20} color={theme.textMuted} />
        </Pressable>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.actions}
        style={styles.actionsRow}
      >
        {actions.map((a) => (
          <Pressable
            key={a.key}
            onPress={a.onPress}
            style={({ pressed }) => [
              styles.action,
              a.primary && styles.actionPrimary,
              pressed && styles.pressed,
            ]}
          >
            <MaterialCommunityIcons
              name={a.icon as never}
              size={18}
              color={a.primary ? theme.onAccent : theme.accent}
            />
            <Text style={[styles.actionText, a.primary && styles.actionTextPrimary]}>
              {a.label}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

      {reporting ? <ReportPlace key={place.id} place={place} onDone={() => setReporting(false)} /> : null}

      {photos.length > 0 ? (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.photos}
          >
            {photos.map((p) => (
              <Pressable key={p.uri} onPress={() => {
                  if (p.pictureId && onOpenStreetPicture) {
                    onOpenStreetPicture(p.pictureId);
                    return;
                  }
                  const link = webLink(p.uri);
                  if (link) {
                    void Linking.openURL(link).catch(() => undefined);
                  }
                }}>
                <Image
                  source={{ uri: p.uri, headers: PHOTO_HEADERS }}
                  style={styles.photo}
                  resizeMode="cover"
                />
              </Pressable>
            ))}
          </ScrollView>
          {/* The credit the licences ask for — and, for street pictures, that they are not of the place itself. */}
          <Text style={styles.photoCredit} numberOfLines={1}>
            {photos[0].street ? s.streetView(photoSources) : s.photosCredit(photoSources || 'web')}
          </Text>
        </>
      ) : null}

      <View style={styles.details}>
        {place.address ? (
          <View style={styles.detailRow}>
            <MaterialCommunityIcons name="map-marker-outline" size={19} color={theme.textMuted} />
            <Text style={styles.detailText} numberOfLines={2}>
              {place.address}
            </Text>
          </View>
        ) : null}

        {fuel && fuel.prices.length > 0 ? (
          <View style={styles.detailRow}>
            <MaterialCommunityIcons name="gas-station-outline" size={19} color={theme.textMuted} />
            <View style={styles.detailBody}>
              {fuel.prices.map((p) => (
                <View key={p.fuel} style={styles.fuelRow}>
                  <Text style={styles.detailText} numberOfLines={1}>
                    {s.fuelName(p.fuel)}
                  </Text>
                  <Text style={styles.fuelPrice}>{s.fuelPrice(p.price, p.unit)}</Text>
                </View>
              ))}
              {/* DGEG's and France's terms: name the source and the prices' date and time. */}
              <Text style={styles.fuelSource}>
                {
                  {
                    dgeg: s.fuelSource(fuelWhen),
                    tankerkoenig: s.fuelSourceTankerkoenig,
                    france: s.fuelSourceFrance(fuelWhen),
                    austria: s.fuelSourceAustria,
                    slovenia: s.fuelSourceSlovenia,
                    croatia: s.fuelSourceCroatia,
                  }[fuel.source]
                }
              </Text>
            </View>
          </View>
        ) : null}

        {charger && (charger.plugs.length > 0 || charger.cost) ? (
          <View style={styles.detailRow}>
            <MaterialCommunityIcons name="ev-station" size={19} color={theme.textMuted} />
            <View style={styles.detailBody}>
              {charger.plugs.map((p, i) => (
                <Text key={`${p.type}-${p.kw}-${i}`} style={styles.detailText} numberOfLines={1}>
                  {s.chargerPlug(p.type, p.kw, p.count)}
                </Text>
              ))}
              {charger.cost ? <Text style={styles.detailText}>{s.chargerCost(charger.cost)}</Text> : null}
              <Text style={styles.fuelSource}>{s.chargerSource}</Text>
            </View>
          </View>
        ) : null}

        {openingHours ? (
          <Pressable
            onPress={week ? () => setWeekOpen((v) => !v) : undefined}
            style={styles.detailRow}
          >
            <MaterialCommunityIcons name="clock-outline" size={19} color={theme.textMuted} />
            <View style={styles.detailBody}>
              {week ? (
                weekOpen ? (
                  <WeekTable week={week} today={weekdayOf(now)} styles={styles} names={s.weekdays} closed={s.closedAllDay} />
                ) : (
                  <Text style={styles.detailText} numberOfLines={1}>
                    {todayHours(week, weekdayOf(now), s.closedAllDay)}
                  </Text>
                )
              ) : (
                <Text style={styles.detailText} numberOfLines={3}>
                  {openingHours}
                </Text>
              )}
            </View>
            {week ? (
              <MaterialCommunityIcons
                name={weekOpen ? 'chevron-up' : 'chevron-down'}
                size={20}
                color={theme.textMuted}
              />
            ) : null}
          </Pressable>
        ) : null}

        {phone ? (
          <Pressable onPress={() => void Linking.openURL(tel as string).catch(() => undefined)} style={styles.detailRow}>
            <MaterialCommunityIcons name="phone-outline" size={19} color={theme.textMuted} />
            <Text style={[styles.detailText, styles.link]} numberOfLines={1}>
              {phone}
            </Text>
          </Pressable>
        ) : null}

        {website ? (
          <Pressable onPress={() => void Linking.openURL(website).catch(() => undefined)} style={styles.detailRow}>
            <MaterialCommunityIcons name="web" size={19} color={theme.textMuted} />
            <Text style={[styles.detailText, styles.link]} numberOfLines={1}>
              {website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** "26/11 09:25": when DGEG last heard from the station. */
function shortStamp(ms: number): string {
  if (!ms) {
    return '';
  }
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getDate())}/${two(d.getMonth() + 1)} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

function rangesText(ranges: [number, number][], closed: string): string {
  if (ranges.length === 0) {
    return closed;
  }
  return ranges.map(([a, b]) => `${clock(a)}–${b >= 1440 && b % 1440 === 0 ? '24:00' : clock(b)}`).join(', ');
}

function todayHours(week: WeeklyHours, today: number, closed: string): string {
  return rangesText(week[today], closed);
}

/** The whole week, today in bold. */
function WeekTable({
  week,
  today,
  styles,
  names,
  closed,
}: {
  week: WeeklyHours;
  today: number;
  styles: ReturnType<typeof makeStyles>;
  names: string[];
  closed: string;
}) {
  return (
    <View style={styles.week}>
      {week.map((ranges, day) => (
        <View key={day} style={styles.weekRow}>
          <Text style={[styles.weekDay, day === today && styles.weekToday]}>{names[day]}</Text>
          <Text style={[styles.weekHours, day === today && styles.weekToday]}>
            {rangesText(ranges, closed)}
          </Text>
        </View>
      ))}
    </View>
  );
}

function makeStyles(theme: Theme, insets: EdgeInsets) {
  return StyleSheet.create({
    container: {
      backgroundColor: theme.surface,
      borderTopLeftRadius: 14,
      borderTopRightRadius: 14,
      paddingTop: 10,
      paddingBottom: insets.bottom + 20,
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
      // A generous touch area round the handle: the visible target is four
      // points tall and nobody hits that with a thumb.
      alignItems: 'center',
      alignSelf: 'stretch',
      paddingTop: 16,
      paddingBottom: 10,
      marginTop: -16,
    },
    handle: {
      width: 40,
      height: 4,
      borderRadius: 2,
      backgroundColor: theme.border,
      marginBottom: 12,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 12,
      paddingHorizontal: 20,
    },
    headerText: {
      flex: 1,
      gap: 3,
    },
    name: {
      fontSize: 22,
      fontWeight: '700',
      color: theme.text,
      letterSpacing: -0.3,
    },
    subtitle: {
      fontSize: 14,
      color: theme.textMuted,
    },
    status: {
      fontSize: 14,
      color: theme.textMuted,
    },
    closeButton: {
      padding: 6,
      borderRadius: 10,
      backgroundColor: theme.surfaceMuted,
    },
    actionsRow: {
      marginTop: 14,
      flexGrow: 0,
    },
    actions: {
      gap: 8,
      paddingHorizontal: 20,
    },
    action: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 16,
      paddingVertical: 9,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
    },
    actionPrimary: {
      backgroundColor: theme.accent,
      borderColor: theme.accent,
    },
    pressed: {
      opacity: 0.7,
    },
    actionText: {
      fontSize: 14,
      fontWeight: '600',
      color: theme.accent,
    },
    actionTextPrimary: {
      color: theme.onAccent,
    },
    details: {
      marginTop: 12,
      paddingHorizontal: 20,
    },
    photos: {
      gap: 8,
      paddingHorizontal: 20,
      paddingTop: 14,
    },
    photo: {
      width: 150,
      height: 110,
      borderRadius: 8,
      backgroundColor: theme.surfaceMuted,
    },
    photoCredit: {
      fontSize: 11,
      color: theme.textMuted,
      paddingHorizontal: 20,
      paddingTop: 4,
    },
    detailRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 16,
      paddingVertical: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
    },
    detailBody: {
      flex: 1,
    },
    fuelRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 12,
    },
    fuelPrice: {
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '700',
      color: theme.text,
      fontVariant: ['tabular-nums'],
    },
    fuelSource: {
      marginTop: 4,
      fontSize: 12,
      color: theme.textMuted,
    },
    detailText: {
      flex: 1,
      fontSize: 14,
      lineHeight: 20,
      color: theme.text,
    },
    link: {
      color: theme.accent,
    },
    week: {
      gap: 4,
    },
    weekRow: {
      flexDirection: 'row',
    },
    weekDay: {
      width: 92,
      fontSize: 14,
      color: theme.text,
    },
    weekHours: {
      flex: 1,
      fontSize: 14,
      color: theme.text,
    },
    weekToday: {
      fontWeight: '700',
    },
  });
}

import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useEffect, useMemo } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useT, useTheme } from '../settings';
import type { Theme } from '../theme';
import type { Coordinates } from '../types/geo';

export type MapMenuAction = 'whatsHere' | 'directionsFrom' | 'directionsTo' | 'streetView' | 'measure' | 'copy';

interface Props {
  /** Where on the map, and where on the screen the click was; null: closed. */
  at: { coordinates: Coordinates; x: number; y: number } | null;
  onAction: (action: MapMenuAction, at: Coordinates) => void;
  onClose: () => void;
}

const WIDTH = 248;
const ROW = 40;
const ITEMS: { action: MapMenuAction; icon: string }[] = [
  { action: 'whatsHere', icon: 'map-marker-outline' },
  { action: 'directionsFrom', icon: 'ray-start-arrow' },
  { action: 'directionsTo', icon: 'directions' },
  { action: 'streetView', icon: 'panorama-variant-outline' },
  { action: 'measure', icon: 'ruler' },
];

/**
 * The map's right-click menu on a computer (web), as Google Maps': the
 * coordinates (a click copies them), what is here, directions from or to the
 * point, street view and the measuring tape from it. Opens where the click
 * was, kept inside the window; a click outside, Esc or moving the map closes
 * it.
 */
export function MapContextMenu({ at, onAction, onClose }: Props) {
  const theme = useTheme();
  const s = useT().mapMenu;
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const { width, height } = useWindowDimensions();

  useEffect(() => {
    if (!at || typeof document === 'undefined') {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    // Capture: Esc closes the menu before the app's own Esc closes a panel.
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [at, onClose]);

  if (!at) {
    return null;
  }
  const menuHeight = ROW * (ITEMS.length + 1) + 12;
  const left = Math.max(8, Math.min(at.x, width - WIDTH - 8));
  const top = Math.max(8, at.y + menuHeight > height - 8 ? at.y - menuHeight : at.y);
  const label = `${at.coordinates.latitude.toFixed(5)}, ${at.coordinates.longitude.toFixed(5)}`;
  const text: Record<MapMenuAction, string> = {
    whatsHere: s.whatsHere,
    directionsFrom: s.directionsFrom,
    directionsTo: s.directionsTo,
    streetView: s.streetView,
    measure: s.measure,
    copy: label,
  };

  return (
    <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={s.close}>
      <View style={[styles.menu, { left, top }]} accessibilityRole="menu">
        {[{ action: 'copy' as const, icon: 'content-copy' }, ...ITEMS].map((item) => (
          <Pressable
            key={item.action}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
              styles.row,
              (pressed || hovered) && styles.rowHover,
            ]}
            onPress={() => {
              onClose();
              onAction(item.action, at.coordinates);
            }}
            accessibilityRole="menuitem"
          >
            <MaterialCommunityIcons name={item.icon as never} size={18} color={theme.textMuted} />
            <Text style={[styles.label, item.action === 'copy' && styles.coords]} numberOfLines={1}>
              {text[item.action]}
            </Text>
          </Pressable>
        ))}
      </View>
    </Pressable>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    menu: {
      position: 'absolute',
      width: WIDTH,
      paddingVertical: 6,
      borderRadius: 8,
      backgroundColor: theme.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
      shadowColor: '#000000',
      shadowOpacity: 0.12,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 4 },
    },
    row: {
      height: ROW,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 14,
    },
    rowHover: { backgroundColor: theme.surfaceMuted },
    label: { flex: 1, color: theme.text, fontSize: 14 },
    coords: { color: theme.textMuted, fontVariant: ['tabular-nums'] },
  });
}

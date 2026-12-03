import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useEffect, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT, useTheme } from '../settings';
import type { Theme } from '../theme';

interface Props {
  visible: boolean;
  onClose: () => void;
}

/** The keys, and which line of the language table says what each does. */
export const SHORTCUTS: { keys: string[]; what: 'search' | 'close' | 'zoom' | 'directions' | 'layers' | 'locate' | 'saved' | 'transit' | 'help' }[] = [
  { keys: ['/'], what: 'search' },
  { keys: ['Esc'], what: 'close' },
  { keys: ['+', '−'], what: 'zoom' },
  { keys: ['D'], what: 'directions' },
  { keys: ['M'], what: 'layers' },
  { keys: ['G'], what: 'locate' },
  { keys: ['S'], what: 'saved' },
  { keys: ['T'], what: 'transit' },
  { keys: ['?'], what: 'help' },
];

/**
 * The keyboard shortcuts of the web version on a computer, opened with "?"
 * (or from Settings). A click outside or Esc closes it.
 */
export function KeyboardHelp({ visible, onClose }: Props) {
  const theme = useTheme();
  const s = useT().keys;
  const styles = useMemo(() => makeStyles(theme), [theme]);

  useEffect(() => {
    if (!visible || typeof document === 'undefined') {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === '?') {
        e.stopPropagation();
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [visible, onClose]);

  if (!visible) {
    return null;
  }
  return (
    <Pressable style={[StyleSheet.absoluteFill, styles.backdrop]} onPress={onClose} accessibilityLabel={s.close}>
      <View style={[StyleSheet.absoluteFill, styles.dim]} pointerEvents="none" />
      <Pressable style={styles.card} onPress={() => undefined}>
        <View style={styles.header}>
          <MaterialCommunityIcons name="keyboard-outline" size={22} color={theme.text} />
          <Text style={styles.title}>{s.title}</Text>
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel={s.close}>
            <MaterialCommunityIcons name="close" size={20} color={theme.textMuted} />
          </Pressable>
        </View>
        {SHORTCUTS.map((row) => (
          <View key={row.what} style={styles.row}>
            <View style={styles.keys}>
              {row.keys.map((k) => (
                <Text key={k} style={styles.key}>
                  {k}
                </Text>
              ))}
            </View>
            <Text style={styles.what}>{s[row.what]}</Text>
          </View>
        ))}
      </Pressable>
    </Pressable>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    backdrop: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    dim: { backgroundColor: theme.overlay, opacity: 0.35 },
    card: {
      width: 360,
      maxWidth: '92%',
      padding: 18,
      gap: 10,
      borderRadius: 12,
      backgroundColor: theme.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 4 },
    title: { flex: 1, color: theme.text, fontSize: 17, fontWeight: '700' },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    keys: { width: 76, flexDirection: 'row', gap: 4 },
    key: {
      minWidth: 26,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 5,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surfaceMuted,
      color: theme.text,
      fontSize: 13,
      fontWeight: '600',
      textAlign: 'center',
      overflow: 'hidden',
    },
    what: { flex: 1, color: theme.text, fontSize: 14 },
  });
}

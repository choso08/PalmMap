import qrcode from 'qrcode-generator';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

/**
 * A QR code drawn with plain views, a row of squares per line (no SVG or
 * image library needed). Black on white whatever the theme: a camera reads
 * dark modules on a light ground, with a quiet margin around.
 */
export function QrCode({ value, size = 260 }: { value: string; size?: number }) {
  const rows = useMemo(() => {
    const code = qrcode(0, 'M');
    code.addData(value);
    code.make();
    const n = code.getModuleCount();
    return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => code.isDark(r, c)));
  }, [value]);
  const margin = 4;
  const cell = Math.max(2, Math.floor(size / (rows.length + margin * 2)));
  return (
    <View style={[styles.paper, { padding: cell * margin }]} accessibilityRole="image">
      {rows.map((row, r) => (
        <View key={r} style={styles.row}>
          {row.map((dark, c) => (
            <View key={c} style={{ width: cell, height: cell, backgroundColor: dark ? QR_INK : QR_PAPER }} />
          ))}
        </View>
      ))}
    </View>
  );
}

/** A QR code's own colours, not the theme's: a camera needs dark on light. */
const QR_INK = '#000000';
const QR_PAPER = '#FFFFFF';

const styles = StyleSheet.create({
  paper: { backgroundColor: QR_PAPER, alignSelf: 'center' },
  row: { flexDirection: 'row' },
});

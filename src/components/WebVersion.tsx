import { useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { FROM_HOME_SCREEN, ON_ANDROID_WEB } from '../services/config';
import { latestApkUrl, newerWebVersion, takeWebUpdate, webVersion } from '../services/webUpdate';
import { useT, useTheme } from '../settings';
import type { Theme } from '../theme';

/**
 * About on the web: the version always; checking for a newer one only in an
 * app opened from the home screen (an iPhone's shortcut can stay open for
 * days). A browser tab gets the newest page each time it opens.
 */
export function WebVersion() {
  const theme = useTheme();
  const s = useT().settings;
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [state, setState] = useState<
    { kind: 'idle' } | { kind: 'checking' } | { kind: 'latest' } | { kind: 'newer'; version: string } | { kind: 'failed' }
  >({ kind: 'idle' });
  const [apkBusy, setApkBusy] = useState(false);

  // On an Android browser, the app itself: the newest APK's address, opened
  // by the browser (which downloads it).
  const getApk = () => {
    setApkBusy(true);
    void latestApkUrl()
      .then((url) => Linking.openURL(url))
      .catch(() => undefined)
      .finally(() => setApkBusy(false));
  };

  const check = () => {
    setState({ kind: 'checking' });
    newerWebVersion()
      .then((version) => setState(version ? { kind: 'newer', version } : { kind: 'latest' }))
      .catch(() => setState({ kind: 'failed' }));
  };

  return (
    <View style={styles.box}>
      <Text style={styles.version}>{s.currentVersion(webVersion())}</Text>
      {ON_ANDROID_WEB ? (
        <View style={styles.row}>
          <Pressable style={styles.button} onPress={getApk} disabled={apkBusy}>
            {apkBusy ? (
              <ActivityIndicator size="small" color={theme.onAccent} />
            ) : (
              <Text style={styles.buttonText}>{s.getAndroidApp}</Text>
            )}
          </Pressable>
        </View>
      ) : null}
      {FROM_HOME_SCREEN ? (
        state.kind === 'newer' ? (
          <View style={styles.row}>
            <Text style={styles.note}>{s.updateAvailable(state.version)}</Text>
            <Pressable style={styles.button} onPress={() => void takeWebUpdate()}>
              <Text style={styles.buttonText}>{s.updateNow}</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.row}>
            <Pressable style={styles.button} onPress={check} disabled={state.kind === 'checking'}>
              {state.kind === 'checking' ? (
                <ActivityIndicator size="small" color={theme.onAccent} />
              ) : (
                <Text style={styles.buttonText}>{s.checkUpdates}</Text>
              )}
            </Pressable>
            {state.kind === 'latest' ? <Text style={styles.note}>{s.upToDate}</Text> : null}
            {state.kind === 'failed' ? <Text style={styles.note}>{s.webCheckFailed}</Text> : null}
          </View>
        )
      ) : null}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    box: { gap: 10, marginBottom: 8 },
    version: { color: theme.textMuted, fontSize: 14 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
    note: { color: theme.text, fontSize: 14, flexShrink: 1 },
    button: {
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: 8,
      backgroundColor: theme.accent,
      minWidth: 120,
      alignItems: 'center',
    },
    buttonText: { color: theme.onAccent, fontWeight: '600', fontSize: 14 },
  });
}

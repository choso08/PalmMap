import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';

import { APPLE_DEVICE, FROM_HOME_SCREEN, ON_IPHONE, ON_WEB } from '../services/config';
import { useT, useTheme } from '../settings';
import type { Theme } from '../theme';

/** Set once "Don't show again" is tapped; then the notice never opens again. */
const DISMISSED_KEY = 'palmmap.avisoWebDispensado';

/**
 * Each time the web version opens (in a browser or from the iPhone's home
 * screen), what it cannot do that the Android app does — only what a person
 * would notice, not the internals — with "Don't show again" (author's request,
 * December 2026). Renders nothing outside the web.
 */
export function WebNotice() {
  const theme = useTheme();
  const s = useT().webNotice;
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeStyles(theme, insets), [theme, insets]);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!ON_WEB) {
      return;
    }
    let cancelled = false;
    void AsyncStorage.getItem(DISMISSED_KEY)
      .catch(() => null)
      .then((value) => {
        if (!cancelled && value !== '1') {
          setVisible(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!ON_WEB) {
    return null;
  }

  const neverAgain = () => {
    setVisible(false);
    void AsyncStorage.setItem(DISMISSED_KEY, '1').catch(() => undefined);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.icon}>
            <MaterialCommunityIcons name={ON_IPHONE ? (APPLE_DEVICE === 'iPad' ? 'tablet' : 'cellphone') : 'web'} size={30} color={theme.onAccent} />
          </View>
          <Text style={styles.title}>
            {ON_IPHONE ? (FROM_HOME_SCREEN ? s.iphoneTitle(APPLE_DEVICE) : s.safariTitle) : s.title}
          </Text>
          {/*
            An iPhone hears about the iPhone, not about Android; in Safari, how
            to put it on the home screen too.
          */}
          <Text style={styles.body}>{ON_IPHONE ? s.iphoneBody(APPLE_DEVICE) : s.body}</Text>
          {ON_IPHONE && !FROM_HOME_SCREEN ? <Text style={styles.body}>{s.safariHint}</Text> : null}
          <Pressable style={styles.primary} onPress={() => setVisible(false)}>
            <Text style={styles.primaryText}>{s.ok}</Text>
          </Pressable>
          <Pressable style={styles.secondary} onPress={neverAgain} hitSlop={6}>
            <Text style={styles.secondaryText}>{s.never}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function makeStyles(theme: Theme, insets: EdgeInsets) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.55)',
      justifyContent: 'center',
      paddingHorizontal: 22,
      paddingTop: insets.top,
      paddingBottom: insets.bottom,
    },
    card: {
      backgroundColor: theme.surface,
      borderRadius: 14,
      padding: 24,
      gap: 12,
      alignItems: 'center',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
      maxWidth: 440,
      alignSelf: 'center',
      width: '100%',
    },
    icon: {
      width: 58,
      height: 58,
      borderRadius: 29,
      backgroundColor: theme.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: {
      fontSize: 19,
      fontWeight: '800',
      color: theme.text,
      textAlign: 'center',
    },
    body: {
      alignSelf: 'stretch',
      fontSize: 15,
      lineHeight: 22,
      color: theme.textMuted,
      textAlign: 'center',
    },
    primary: {
      alignSelf: 'stretch',
      backgroundColor: theme.accent,
      borderRadius: 10,
      paddingVertical: 12,
      alignItems: 'center',
      marginTop: 4,
    },
    primaryText: {
      color: theme.onAccent,
      fontSize: 15,
      fontWeight: '700',
    },
    secondary: {
      paddingVertical: 4,
    },
    secondaryText: {
      color: theme.textMuted,
      fontSize: 14,
      fontWeight: '600',
    },
  });
}

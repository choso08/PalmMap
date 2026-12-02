import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Collapsible } from './Collapsible';
import {
  ACCOUNT_SERVICES,
  setAccountKey,
  useAccountKey,
  type AccountService,
} from '../services/accountKeys';
import { useT, useTheme } from '../settings';
import type { Theme } from '../theme';

/**
 * Settings: services that need a person's own account (author's request,
 * December 2026). One drop-down per country for services of one country, one
 * for those that work anywhere; each service with its key field and, on the
 * line under it, the link where the account and key are made.
 */
export function AccountServices({ forceOpen }: { forceOpen: boolean }) {
  const s = useT().settings;
  const groups = useMemo(() => {
    const byCountry = new Map<string | null, AccountService[]>();
    for (const service of ACCOUNT_SERVICES) {
      byCountry.set(service.country, [...(byCountry.get(service.country) ?? []), service]);
    }
    // Countries by name, then "all countries".
    const countries = [...byCountry.keys()]
      .filter((c): c is string => c != null)
      .sort((a, b) => (s.accountCountries[a] ?? a).localeCompare(s.accountCountries[b] ?? b));
    return [
      ...countries.map((c) => ({ id: c, title: s.accountCountries[c] ?? c, services: byCountry.get(c) ?? [] })),
      ...(byCountry.has(null) ? [{ id: 'all', title: s.accountsAll, services: byCountry.get(null) ?? [] }] : []),
    ];
  }, [s]);

  return (
    <>
      {groups.map((group) => (
        <Collapsible key={group.id} title={group.title} forceOpen={forceOpen}>
          {group.services.map((service) => (
            <ServiceKey key={service.id} service={service} />
          ))}
        </Collapsible>
      ))}
    </>
  );
}

const NAMES: Record<AccountService['id'], string> = {
  tankerkoenig: 'Tankerkönig',
  mapillary: 'Mapillary',
  openchargemap: 'Open Charge Map',
};

function ServiceKey({ service }: { service: AccountService }) {
  const theme = useTheme();
  const s = useT().settings;
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const stored = useAccountKey(service.id);
  const [draft, setDraft] = useState(stored ?? '');
  const [visible, setVisible] = useState(false);
  // The stored key arrives after the first render (it is read from storage).
  useEffect(() => {
    setDraft(stored ?? '');
  }, [stored]);

  const [failed, setFailed] = useState(false);
  const save = (text = draft) => {
    if (text.trim() !== (keyNow.current ?? '')) {
      setAccountKey(service.id, text).then(
        () => setFailed(false),
        () => setFailed(true),
      );
    }
  };
  /*
    Closing Settings with the field still focused fires no blur: what was
    typed is saved when the field goes away too.
  */
  const keyNow = useRef(stored);
  keyNow.current = stored;
  const draftNow = useRef(draft);
  draftNow.current = draft;
  const saveNow = useRef(save);
  saveNow.current = save;
  useEffect(() => () => saveNow.current(draftNow.current), []);

  return (
    <View style={styles.service}>
      <View style={styles.titleRow}>
        <Text style={styles.name}>{NAMES[service.id]}</Text>
        {stored ? <MaterialCommunityIcons name="check-circle" size={16} color={theme.open} /> : null}
      </View>
      <Text style={styles.what}>{s.accountServices[service.id]}</Text>
      <View style={styles.field}>
        <TextInput
          style={styles.input}
          value={draft}
          onChangeText={setDraft}
          onBlur={() => save()}
          onSubmitEditing={() => save()}
          placeholder={s.accountKey}
          placeholderTextColor={theme.textMuted}
          secureTextEntry={!visible}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          returnKeyType="done"
        />
        <Pressable
          onPress={() => setVisible((v) => !v)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={s.accountShow}
        >
          <MaterialCommunityIcons name={visible ? 'eye-off-outline' : 'eye-outline'} size={20} color={theme.textMuted} />
        </Pressable>
      </View>
      {failed ? <Text style={styles.failed}>{s.accountNotSaved}</Text> : null}
      <Pressable onPress={() => void Linking.openURL(service.signupUrl).catch(() => undefined)} hitSlop={6}>
        <Text style={styles.link}>{s.accountSignup}</Text>
      </Pressable>
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    service: {
      paddingVertical: 10,
      gap: 4,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    name: {
      fontSize: 15,
      fontWeight: '700',
      color: theme.text,
    },
    what: {
      fontSize: 13,
      color: theme.textMuted,
    },
    field: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 4,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
      borderRadius: 8,
      paddingHorizontal: 10,
      backgroundColor: theme.background,
    },
    input: {
      flex: 1,
      paddingVertical: 8,
      fontSize: 14,
      color: theme.text,
    },
    failed: {
      fontSize: 13,
      color: theme.danger,
    },
    link: {
      fontSize: 13,
      fontWeight: '600',
      color: theme.accent,
      paddingTop: 2,
    },
  });
}

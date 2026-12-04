import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Linking, Platform, Pressable, Share, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { ON_WEB } from '../services/config';
import { Collapsible } from './Collapsible';
import { QrCode } from './QrCode';
import { checkAccountKey, type KeyCheck } from '../services/accountCheck';
import {
  ACCOUNT_SERVICES,
  allAccountKeys,
  hasBuiltInKey,
  keepAccountKeys,
  readTransfer,
  setAccountKey,
  transferLink,
  useAccountKey,
  type AccountService,
} from '../services/accountKeys';
import { useSettings, useT, useTheme } from '../settings';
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
        // The services' names under the group's, so a closed drop-down says what is in it.
        <Collapsible
          key={group.id}
          title={group.title}
          hint={group.services.map((service) => NAMES[service.id]).join(', ')}
          forceOpen={forceOpen}
        >
          {group.services.map((service) => (
            <ServiceKey key={service.id} service={service} />
          ))}
        </Collapsible>
      ))}
      <Collapsible title={s.transferGroup} hint={s.transferGroupHint} forceOpen={forceOpen}>
        <KeysTransfer />
      </Collapsible>
    </>
  );
}

/**
 * The keys to another device (author, 2 December 2026): a QR code and the
 * same text to share, and a box to paste one from elsewhere; and, on
 * Android, whether the automatic copy carries them.
 */
/**
 * Shares the text; on a computer's browser, where there is often no share
 * sheet, copies it instead. True when it was copied.
 */
async function shareText(text: string): Promise<boolean> {
  if (Platform.OS === 'web') {
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    if (nav && typeof nav.share === 'function') {
      try {
        await nav.share({ text });
        return false;
      } catch {
        // Cancelled or refused: copy instead.
      }
    }
    try {
      await nav?.clipboard?.writeText(text);
      return nav?.clipboard != null;
    } catch {
      return false;
    }
  }
  await Share.share({ message: text }).catch(() => undefined);
  return false;
}

/** A yes/no question: Android's dialog, the browser's on the web (whose `Alert` does nothing). */
function confirmed(title: string, message: string, no: string, yes: string): Promise<boolean> {
  if (Platform.OS === 'web') {
    return Promise.resolve(typeof window !== 'undefined' && window.confirm(`${title}\n\n${message}`));
  }
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: no, style: 'cancel', onPress: () => resolve(false) },
      { text: yes, onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

function KeysTransfer() {
  const theme = useTheme();
  const strings = useT();
  const s = strings.settings;
  const c = strings.common;
  const { settings, update } = useSettings();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [link, setLink] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const [pasted, setPasted] = useState('');
  const [note, setNote] = useState<string | null>(null);

  const show = async () => {
    if (shown) {
      setShown(false);
      setLink(null);
      return;
    }
    const made = await transferLink();
    setNote(made ? null : s.transferNone);
    setLink(made);
    setShown(made != null);
  };

  const keep = async () => {
    const given = readTransfer(pasted);
    if (!given) {
      setNote(s.transferInvalid);
      return;
    }
    // A pasted code must not overwrite keys already here without a word.
    const current: Record<string, string | undefined> = await allAccountKeys().catch(() => ({}));
    const replaced = Object.entries(given).filter(
      ([id, value]) => value && current[id] && current[id] !== value,
    ).length;
    if (replaced > 0 && !(await confirmed(s.transferTitle, s.transferReplace(replaced), c.cancel, s.transferImport))) {
      return;
    }
    try {
      const count = await keepAccountKeys(given);
      setPasted('');
      setNote(s.transferDone(count));
    } catch {
      setNote(s.accountNotSaved);
    }
  };

  return (
    <View style={styles.transfer}>
      <Pressable onPress={() => void show()} hitSlop={6}>
        <Text style={styles.link}>{shown ? s.transferHide : s.transferShow}</Text>
      </Pressable>
      {shown && link ? (
        <>
          <QrCode value={link} />
          <Text style={styles.what}>{s.transferHint}</Text>
          {/* Selectable, for a computer with no share sheet. */}
          <Text style={styles.code} selectable numberOfLines={3}>
            {link}
          </Text>
          <Pressable
            onPress={() => {
              void shareText(link).then((copied) => {
                if (copied) {
                  setNote(s.transferCopied);
                }
              });
            }}
            hitSlop={6}
          >
            <Text style={styles.link}>{s.transferShare}</Text>
          </Pressable>
        </>
      ) : null}
      <View style={styles.field}>
        <TextInput
          style={styles.input}
          value={pasted}
          onChangeText={setPasted}
          placeholder={s.transferPaste}
          placeholderTextColor={theme.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
        />
        <Pressable onPress={() => void keep()} hitSlop={8} accessibilityRole="button">
          <Text style={styles.link}>{s.transferImport}</Text>
        </Pressable>
      </View>
      {note ? <Text style={styles.what}>{note}</Text> : null}
      {/* The automatic copy is an Android thing (`backup.ts`). */}
      {Platform.OS !== 'web' ? (
        <View style={styles.switchRow}>
          <View style={styles.switchText}>
            <Text style={styles.name}>{s.keysInBackup}</Text>
            <Text style={styles.what}>{s.keysInBackupHint}</Text>
          </View>
          <Switch
            value={settings.keysInBackup}
            onValueChange={(next) => update('keysInBackup', next)}
            trackColor={{ true: theme.accent, false: theme.border }}
          />
        </View>
      ) : null}
    </View>
  );
}

const NAMES: Record<AccountService['id'], string> = {
  tankerkoenig: 'Tankerkönig',
  mapillary: 'Mapillary',
  openchargemap: 'Open Charge Map',
  metrolisboa: 'Metro de Lisboa',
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
  /*
    Each saved key is tried with its service right away, so a key copied
    wrong says so here instead of the feature silently doing nothing.
  */
  const [check, setCheck] = useState<KeyCheck | 'checking' | null>(null);
  const [checkRun, setCheckRun] = useState(0);
  useEffect(() => {
    if (!stored) {
      setCheck(null);
      return;
    }
    let cancelled = false;
    setCheck('checking');
    void checkAccountKey(service.id, stored, checkRun > 0).then((result) => {
      if (!cancelled) {
        setCheck(result);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [stored, service.id, checkRun]);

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
        {check === 'ok' ? <MaterialCommunityIcons name="check-circle" size={16} color={theme.open} /> : null}
      </View>
      <Text style={styles.what}>{(ON_WEB && s.accountServicesWeb[service.id]) || s.accountServices[service.id]}</Text>
      <View style={styles.field}>
        <TextInput
          style={styles.input}
          value={draft}
          onChangeText={setDraft}
          onBlur={() => save()}
          onSubmitEditing={() => save()}
          placeholder={(ON_WEB && s.accountKeyFormatsWeb[service.id]) || s.accountKeyFormats[service.id] || s.accountKey}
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
      {!stored && hasBuiltInKey(service.id) ? <Text style={styles.what}>{s.keyBuiltIn}</Text> : null}
      {check ? (
        <View style={styles.checkRow}>
          <Text style={check === 'refused' ? styles.failed : check === 'ok' ? styles.okText : styles.what}>
            {check === 'checking'
              ? s.keyChecking
              : check === 'ok'
                ? s.keyOk
                : check === 'refused'
                  ? s.keyRefused
                  : s.keyUnknown}
          </Text>
          {check === 'unknown' || check === 'refused' ? (
            <Pressable onPress={() => setCheckRun((n) => n + 1)} hitSlop={6}>
              <Text style={styles.link}>{s.keyRecheck}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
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
    code: {
      fontSize: 11,
      color: theme.textMuted,
      fontFamily: Platform.OS === 'web' ? 'monospace' : undefined,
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
    checkRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      columnGap: 10,
    },
    okText: {
      fontSize: 13,
      color: theme.open,
    },
    failed: {
      fontSize: 13,
      color: theme.danger,
    },
    transfer: {
      paddingVertical: 12,
      gap: 8,
    },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginTop: 6,
    },
    switchText: {
      flex: 1,
      gap: 2,
    },
    link: {
      fontSize: 13,
      fontWeight: '600',
      color: theme.accent,
      paddingTop: 2,
    },
  });
}

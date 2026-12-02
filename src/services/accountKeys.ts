import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo';
import { useEffect, useState } from 'react';

/**
 * Keys for services that need an account (author's request, December 2026:
 * "if people want a feature behind a key, they make the account and put the
 * key in the app"). PalmMap ships no key of its own — any key inside the APK
 * could be pulled out by anyone — so each person brings their own, typed in
 * Settings, and it only ever goes to the service it belongs to.
 *
 * Stored on the phone **sealed** by the Keystore vault (`PalmMapVault`, the
 * same as the learnt places) where there is one; on the web, and in a build
 * without the vault, in the app's own storage. Never in the automatic copy
 * (`KEPT_KEYS` in `backup.ts` does not list it): a copy in a folder is easy to
 * share by mistake.
 */

export type AccountServiceId = 'tankerkoenig' | 'mapillary' | 'openchargemap';

export interface AccountService {
  id: AccountServiceId;
  /** An ISO country code where the service only covers one country, else null (any country). */
  country: string | null;
  /** Where the person makes the account and gets the key. */
  signupUrl: string;
}

/** The services, in the order Settings lists them. */
export const ACCOUNT_SERVICES: AccountService[] = [
  { id: 'tankerkoenig', country: 'DE', signupUrl: 'https://creativecommons.tankerkoenig.de/' },
  { id: 'mapillary', country: null, signupUrl: 'https://www.mapillary.com/dashboard/developers' },
  { id: 'openchargemap', country: null, signupUrl: 'https://openchargemap.org/site/profile/applications' },
];

const STORE_KEY = 'palmmap.chavesServicos';

const vault = requireOptionalNativeModule<{
  seal(text: string): string;
  open(sealed: string): string | null;
}>('PalmMapVault');

let keys: Partial<Record<AccountServiceId, string>> = {};
let loaded: Promise<void> | null = null;
const listeners = new Set<() => void>();

function load(): Promise<void> {
  if (!loaded) {
    loaded = (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORE_KEY);
        if (!raw) {
          return;
        }
        const stored = JSON.parse(raw) as { sealed?: string; plain?: Record<string, string> };
        let text: string | null = null;
        if (stored.sealed && vault) {
          text = vault.open(stored.sealed);
        }
        const values = text ? (JSON.parse(text) as Record<string, string>) : stored.plain ?? {};
        keys = {};
        for (const service of ACCOUNT_SERVICES) {
          const value = values[service.id];
          if (typeof value === 'string' && value.trim()) {
            keys[service.id] = value.trim();
          }
        }
      } catch {
        keys = {};
      }
    })();
    void loaded.then(() => listeners.forEach((l) => l()));
  }
  return loaded;
}

async function save(): Promise<void> {
  const text = JSON.stringify(keys);
  let stored: { sealed?: string; plain?: Record<string, string> };
  if (vault) {
    try {
      stored = { sealed: vault.seal(text) };
    } catch {
      stored = { plain: { ...keys } as Record<string, string> };
    }
  } else {
    stored = { plain: { ...keys } as Record<string, string> };
  }
  await AsyncStorage.setItem(STORE_KEY, JSON.stringify(stored));
}

/** Waits until the stored keys are read. */
export function accountKeysLoaded(): Promise<void> {
  return load();
}

/** The key the person gave for a service, or null. Waits for the stored keys the first time. */
export async function accountKey(id: AccountServiceId): Promise<string | null> {
  await load();
  return keys[id] ?? null;
}

/** The key as known now, without waiting (null until the stored keys are read). */
export function accountKeyNow(id: AccountServiceId): string | null {
  void load();
  return keys[id] ?? null;
}

/** Sets (or, with an empty text, removes) a service's key. */
export async function setAccountKey(id: AccountServiceId, value: string): Promise<void> {
  await load();
  const clean = value.trim();
  if (clean) {
    keys = { ...keys, [id]: clean };
  } else {
    const { [id]: _gone, ...rest } = keys;
    keys = rest;
  }
  listeners.forEach((l) => l());
  await save().catch(() => undefined);
}

/** A service's key, kept current as it changes. */
export function useAccountKey(id: AccountServiceId): string | null {
  const [value, setValue] = useState<string | null>(() => keys[id] ?? null);
  useEffect(() => {
    const update = () => setValue(keys[id] ?? null);
    listeners.add(update);
    void load().then(update);
    return () => {
      listeners.delete(update);
    };
  }, [id]);
  return value;
}

/**
 * Seals the keys again with a fresh vault key. Deleting what was learnt from
 * one's movements destroys the vault's key (`forgetLearnt`), which would
 * leave these unreadable: they are read first and written again after.
 */
export async function resealAccountKeys(): Promise<void> {
  await load();
  if (Object.keys(keys).length > 0) {
    await save().catch(() => undefined);
  }
}

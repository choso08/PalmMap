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
 * **Except three** (author, 3 December 2026: an account of the app's own for
 * this): Mapillary's client token and Open Charge Map's app key are meant to
 * ship inside apps and web pages; Metro de Lisboa's only opens public data. Their values come from
 * the repository's secrets at build time (`PALMMAP_MAPILLARY_TOKEN`,
 * `PALMMAP_OCM_KEY`, `PALMMAP_METROLISBOA_KEY` → `EXPO_PUBLIC_*` in `build-apk.yml`, inlined into the
 * bundle; never in the repository, nor in the web version). A person's own
 * key wins; Settings, the transfer and the copy only ever see the person's.
 *
 * Stored on the phone **sealed** by the Keystore vault (`PalmMapVault`, the
 * same as the learnt places) where there is one; on the web, and in a build
 * without the vault, in the app's own storage. Never in the automatic copy
 * (`KEPT_KEYS` in `backup.ts` does not list it): a copy in a folder is easy to
 * share by mistake.
 */

export type AccountServiceId = 'tankerkoenig' | 'mapillary' | 'openchargemap' | 'metrolisboa';

export interface AccountService {
  id: AccountServiceId;
  /** An ISO country code where the service only covers one country, else null (any country). */
  country: string | null;
  /** Where the person makes the account and gets the key. */
  signupUrl: string;
}

/** The services, in the order Settings lists them. */
export const ACCOUNT_SERVICES: AccountService[] = [
  { id: 'metrolisboa', country: 'PT', signupUrl: 'https://api.metrolisboa.pt/store/' },
  { id: 'tankerkoenig', country: 'DE', signupUrl: 'https://onboarding.tankerkoenig.de/' },
  { id: 'mapillary', country: null, signupUrl: 'https://www.mapillary.com/dashboard/developers' },
  { id: 'openchargemap', country: null, signupUrl: 'https://openchargemap.org/site/profile/applications' },
];

/**
 * The app's own keys (see above). `process.env.EXPO_PUBLIC_…` must be written
 * out whole: the bundler replaces exactly that text.
 */
const BUILT_IN: Partial<Record<AccountServiceId, string>> = {
  mapillary: process.env.EXPO_PUBLIC_MAPILLARY_TOKEN || undefined,
  openchargemap: process.env.EXPO_PUBLIC_OCM_KEY || undefined,
  // `ConsumerKey:ConsumerSecret`. Tied to the app's account, but it only opens
  // the Metro's public service data (author, 3 December 2026: whoever pulls it
  // out "gains access to the metro's public API"); abused, it gets cut and the
  // station panels go back to the timetable.
  metrolisboa: process.env.EXPO_PUBLIC_METROLISBOA_KEY || undefined,
};

/** Whether this build carries a key of its own for a service. */
export function hasBuiltInKey(id: AccountServiceId): boolean {
  return !!BUILT_IN[id];
}

const STORE_KEY = 'palmmap.chavesServicos';

const vault = requireOptionalNativeModule<{
  seal(text: string): string;
  open(sealed: string): string | null;
}>('PalmMapVault');

let keys: Partial<Record<AccountServiceId, string>> = {};
let loaded: Promise<void> | null = null;
/**
 * The stored keys exist but could not be opened this time (a Keystore
 * hiccup): nothing is written over them, and the next call tries again —
 * otherwise adding one key would replace the others for good.
 */
let unreadable = false;
/**
 * Reads in a row whose sealed keys would not open. The vault's key can be
 * gone for good (destroyed, or Android's Keystore reset): after
 * `GIVE_UP_AFTER` tries what is stored is let go, and new keys can be saved —
 * otherwise the screen refused every key forever (code review, 2 December 2026).
 */
let failedOpens = 0;
const GIVE_UP_AFTER = 3;
const listeners = new Set<() => void>();

function load(): Promise<void> {
  if (!loaded) {
    loaded = (async () => {
      let values: Record<string, string>;
      try {
        const raw = await AsyncStorage.getItem(STORE_KEY);
        if (!raw) {
          unreadable = false;
          return;
        }
        const stored = JSON.parse(raw) as { sealed?: string; plain?: Record<string, string> };
        if (stored.sealed) {
          const text = vault ? vault.open(stored.sealed) : null;
          if (!text) {
            failedOpens += 1;
            if (failedOpens >= GIVE_UP_AFTER) {
              // Lost for good: start afresh (the next save writes over it).
              unreadable = false;
              keys = {};
              return;
            }
            throw new Error('unreadable');
          }
          failedOpens = 0;
          values = JSON.parse(text) as Record<string, string>;
        } else {
          values = stored.plain ?? {};
        }
      } catch {
        unreadable = true;
        // Not remembered: the next ask reads again.
        loaded = null;
        return;
      }
      unreadable = false;
      keys = {};
      for (const service of ACCOUNT_SERVICES) {
        const value = values[service.id];
        if (typeof value === 'string' && value.trim()) {
          keys[service.id] = value.trim();
        }
      }
    })();
    void loaded.then(() => listeners.forEach((l) => l()));
  }
  return loaded;
}

async function save(): Promise<void> {
  if (unreadable) {
    // What is stored could not be read: never written over.
    throw new Error('unreadable');
  }
  const text = JSON.stringify(keys);
  // With the vault, sealed or not at all — never the clear text on a phone
  // that has it. Without it (the web, an older build), plain.
  const stored = vault ? { sealed: vault.seal(text) } : { plain: { ...keys } as Record<string, string> };
  await AsyncStorage.setItem(STORE_KEY, JSON.stringify(stored));
}

/** Waits until the stored keys are read. */
export function accountKeysLoaded(): Promise<void> {
  return load();
}

/**
 * The key to use for a service: the person's, else the app's own, else null.
 * Waits for the stored keys the first time.
 */
export async function accountKey(id: AccountServiceId): Promise<string | null> {
  await load();
  return keys[id] ?? BUILT_IN[id] ?? null;
}

/** The key to use as known now, without waiting (the app's own until the stored keys are read). */
export function accountKeyNow(id: AccountServiceId): string | null {
  void load();
  return keys[id] ?? BUILT_IN[id] ?? null;
}

/**
 * Sets (or, with an empty text, removes) a service's key. Rejects when the
 * stored keys cannot be read, or sealing fails: nothing is then written.
 */
export async function setAccountKey(id: AccountServiceId, value: string): Promise<void> {
  await load();
  if (unreadable) {
    throw new Error('unreadable');
  }
  const clean = value.trim();
  if (clean) {
    keys = { ...keys, [id]: clean };
  } else {
    const { [id]: _gone, ...rest } = keys;
    keys = rest;
  }
  listeners.forEach((l) => l());
  await save();
}

/** The key to use for a service (the person's, else the app's own), kept current. */
export function useServiceKey(id: AccountServiceId): string | null {
  const own = useAccountKey(id);
  return own ?? BUILT_IN[id] ?? null;
}

/** The key the person gave for a service, kept current as it changes (Settings). */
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

/**
 * Passing the keys to another device (author, 2 December 2026: "doing it all
 * for every device is a bit annoying"): every key in one text, shown as a
 * QR code and as text to copy. The text is a link to the web version with the
 * keys after `#` — a fragment never leaves the browser, so GitHub's server
 * does not see it — so scanning it with an iPhone's camera opens the web
 * version, which offers to keep them; the Android app takes the same text
 * pasted. **Not encrypted**: whoever sees the code has the keys, which the
 * screen says.
 */
const TRANSFER_PREFIX = 'PMK1.';
const TRANSFER_URL = 'https://choso08.github.io/PalmMap/#chaves=';

function toBase64Url(text: string): string {
  const bytes = unescape(encodeURIComponent(text));
  return btoa(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(code: string): string {
  const padded = code.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((code.length + 3) % 4);
  return decodeURIComponent(escape(atob(padded)));
}

/** Every key now, by service (for the transfer and the automatic copy). */
export async function allAccountKeys(): Promise<Partial<Record<AccountServiceId, string>>> {
  await load();
  return { ...keys };
}

/** The transfer link for every key, or null when there are none. */
export async function transferLink(): Promise<string | null> {
  const all = await allAccountKeys();
  if (Object.keys(all).length === 0) {
    return null;
  }
  return TRANSFER_URL + TRANSFER_PREFIX + toBase64Url(JSON.stringify(all));
}

/** The keys in a transfer text (the link, or the code alone), or null if it is not one. */
export function readTransfer(text: string): Partial<Record<AccountServiceId, string>> | null {
  const at = text.indexOf(TRANSFER_PREFIX);
  if (at < 0) {
    return null;
  }
  try {
    const code = text.slice(at + TRANSFER_PREFIX.length).trim().split(/[\s&]/)[0];
    const parsed = JSON.parse(fromBase64Url(code)) as Record<string, unknown>;
    const out: Partial<Record<AccountServiceId, string>> = {};
    for (const service of ACCOUNT_SERVICES) {
      const value = parsed[service.id];
      // A key is a short line of printable characters: anything else is not one.
      if (typeof value === 'string' && /^[\x21-\x7E]{4,300}$/.test(value.trim())) {
        out[service.id] = value.trim();
      }
    }
    return Object.keys(out).length > 0 ? out : null;
  } catch {
    return null;
  }
}

/** Keeps the keys given (each one sealed as when typed). Returns how many. */
export async function keepAccountKeys(given: Partial<Record<AccountServiceId, string>>): Promise<number> {
  let count = 0;
  for (const service of ACCOUNT_SERVICES) {
    const value = given[service.id];
    if (value) {
      await setAccountKey(service.id, value);
      count += 1;
    }
  }
  return count;
}

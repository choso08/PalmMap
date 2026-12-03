import axios from 'axios';

import type { AccountServiceId } from './accountKeys';
import { checkMetroCredential } from './metroLisboa';
import { REQUEST_TIMEOUT_MS, UA_HEADERS } from './config';

/**
 * Whether a key works (author, 2 December 2026: "I have no way to know if the
 * keys work — I may type one wrong and it just doesn't work"). One small
 * request to the service, the same kind the app makes with it, at a fixed
 * public point (Berlin for Tankerkönig, Lisbon for the others): nothing about
 * the person goes with it but the key, to its own service.
 *
 * `ok` the service answered with data; `refused` it said the key is wrong;
 * `unknown` it could not be asked (no network, the service down) — that says
 * nothing about the key.
 */
export type KeyCheck = 'ok' | 'refused' | 'unknown';

const client = axios.create({ timeout: REQUEST_TIMEOUT_MS, headers: { ...UA_HEADERS } });

function fromStatus(error: unknown): KeyCheck {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  return status === 400 || status === 401 || status === 403 ? 'refused' : 'unknown';
}

/** Answers kept for the session: opening the list again asks nothing. */
const known = new Map<string, KeyCheck>();

export async function checkAccountKey(id: AccountServiceId, key: string, again = false): Promise<KeyCheck> {
  const id_key = `${id} ${key}`;
  const kept = known.get(id_key);
  if (kept && !again) {
    return kept;
  }
  const result = await ask(id, key);
  if (result !== 'unknown') {
    known.set(id_key, result);
  }
  return result;
}

async function ask(id: AccountServiceId, key: string): Promise<KeyCheck> {
  try {
    switch (id) {
      case 'tankerkoenig': {
        // A wrong key still answers 200, with `ok: false` and why.
        const { data } = await client.get<{ ok?: boolean }>('https://creativecommons.tankerkoenig.de/json/list.php', {
          params: { lat: 52.52, lng: 13.405, rad: 1, sort: 'dist', type: 'all', apikey: key },
        });
        // Anything else (a maintenance page, HTML) says nothing about the key.
        return data?.ok === true ? 'ok' : data?.ok === false ? 'refused' : 'unknown';
      }
      case 'openchargemap': {
        await client.get('https://api.openchargemap.io/v3/poi/', {
          params: { output: 'json', latitude: 38.72, longitude: -9.14, distance: 1, distanceunit: 'KM', maxresults: 1, compact: 'true', key },
        });
        return 'ok';
      }
      case 'metrolisboa': {
        // The key and secret are exchanged for a token (400/401 when wrong),
        // then the API is asked once. On the web the token address sends no
        // CORS header, so a pair fails without a status: "could not check";
        // a bare access token is asked of the API directly, which allows it.
        await checkMetroCredential(key);
        return 'ok';
      }
      case 'mapillary': {
        await client.get('https://graph.mapillary.com/images', {
          params: { fields: 'id', bbox: '-9.142,38.710,-9.136,38.715', limit: 1, access_token: key },
        });
        return 'ok';
      }
    }
  } catch (error) {
    return fromStatus(error);
  }
  return 'unknown';
}

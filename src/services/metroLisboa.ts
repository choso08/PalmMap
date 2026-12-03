import axios from 'axios';

import type { Coordinates } from '../types/geo';
import { distanceMeters } from '../utils/geometry';
import { accountKey } from './accountKeys';
import { REQUEST_TIMEOUT_MS, UA_HEADERS } from './config';

/**
 * Metro de Lisboa's real time, with the person's own key (author, December
 * 2026: "you can also put the metro key for real time"). Metro de Lisboa's
 * API is a WSO2 API Manager (`sondar: metro_api`, 3 December 2026):
 *
 * - the person subscribes an application to `EstadoServicoML` 1.0.1 in its
 *   store (`api.metrolisboa.pt/store/`) and gets a Consumer Key and a
 *   Consumer Secret;
 * - those are exchanged at `api.metrolisboa.pt:8243/token`
 *   (`client_credentials`, HTTP Basic) for an access token, which goes as
 *   `Authorization: Bearer` to `…:8243/estadoServicoML/1.0.1/…` (an ask with
 *   no token is 401 "Missing Credentials", with a wrong one "Invalid
 *   Credentials"; port 443 answers 403 to everything);
 * - the API answers with `Access-Control-Allow-Origin: *`, the token address
 *   without it, so a web page cannot exchange the pair: there the field also
 *   takes an access token generated in the store, used as it is.
 *
 * The field holds `key:secret`, or a bare access token. The answers' shape
 * (`resposta`, `stop_id`, `comboio`, `tempoChegada1..3` in seconds,
 * `destino` an id from `infoDestinos`) is the API's documented one; **not yet
 * tried with a real key** — none in the development environment.
 */

const BASE = 'https://api.metrolisboa.pt:8243';
const API = `${BASE}/estadoServicoML/1.0.1`;

const client = axios.create({ timeout: REQUEST_TIMEOUT_MS, headers: { ...UA_HEADERS } });

/** What is typed in Settings: a key and secret pair, or a ready access token. */
function parseCredential(value: string): { pair: [string, string] } | { token: string } {
  const at = value.indexOf(':');
  return at > 0 ? { pair: [value.slice(0, at).trim(), value.slice(at + 1).trim()] } : { token: value.trim() };
}

function base64(text: string): string {
  if (typeof btoa === 'function') {
    return btoa(text);
  }
  // Hermes has btoa; this is only a fallback for very old engines.
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < text.length; i += 3) {
    const n = (text.charCodeAt(i) << 16) | ((text.charCodeAt(i + 1) || 0) << 8) | (text.charCodeAt(i + 2) || 0);
    out += chars[(n >> 18) & 63] + chars[(n >> 12) & 63];
    out += i + 1 < text.length ? chars[(n >> 6) & 63] : '=';
    out += i + 2 < text.length ? chars[n & 63] : '=';
  }
  return out;
}

interface TokenAnswer {
  access_token?: string;
  expires_in?: number;
}

let kept: { credential: string; token: string; until: number } | null = null;

/** An access token for this credential, kept until a minute before it expires. */
export async function metroToken(credential: string, fresh = false): Promise<string> {
  const parsed = parseCredential(credential);
  if ('token' in parsed) {
    return parsed.token;
  }
  if (!fresh && kept && kept.credential === credential && Date.now() < kept.until) {
    return kept.token;
  }
  const [key, secret] = parsed.pair;
  const { data } = await client.post<TokenAnswer>(`${BASE}/token`, 'grant_type=client_credentials', {
    headers: {
      Authorization: `Basic ${base64(`${key}:${secret}`)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
  });
  if (!data?.access_token) {
    throw new Error('Metro de Lisboa: no token');
  }
  const seconds = typeof data.expires_in === 'number' && data.expires_in > 0 ? data.expires_in : 3600;
  kept = { credential, token: data.access_token, until: Date.now() + Math.max(60, seconds - 60) * 1000 };
  return data.access_token;
}

/** A GET with the token, asking for a fresh token once if the kept one is refused. */
async function metroGet<T>(path: string, credential: string): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await metroToken(credential, attempt > 0);
    try {
      const { data } = await client.get<T>(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
      return data;
    } catch (error) {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      if (status !== 401 || attempt > 0 || 'token' in parseCredential(credential)) {
        throw error;
      }
      kept = null;
    }
  }
  throw new Error('Metro de Lisboa: refused');
}

// The API's answers, as documented.
interface MetroStationRaw {
  stop_id?: string;
  stop_name?: string;
  stop_lat?: string | number;
  stop_lon?: string | number;
  linha?: string;
}
interface MetroDestinationRaw {
  id_destino?: string | number;
  nome_destino?: string;
}
interface MetroWaitRaw {
  stop_id?: string;
  destino?: string | number;
  comboio?: string;
  tempoChegada1?: string | number;
  comboio2?: string;
  tempoChegada2?: string | number;
  comboio3?: string;
  tempoChegada3?: string | number;
}
interface MetroAnswer<T> {
  resposta?: T[] | string;
}

interface MetroStation {
  id: string;
  name: string;
  coordinates: Coordinates;
  /** The lines that call there, lower case ("amarela", "verde"…). */
  lines: string[];
}

/** "[Amarela, Verde]" or "Amarela" → ["amarela", "verde"]. */
function linesOf(text: string | undefined): string[] {
  return (text ?? '')
    .replace(/[[\]]/g, '')
    .split(',')
    .map((l) => l.trim().toLowerCase())
    .filter(Boolean);
}

let stations: Promise<MetroStation[]> | null = null;
let destinations: Promise<Map<string, string>> | null = null;

function listOf<T>(answer: MetroAnswer<T> | undefined): T[] {
  return Array.isArray(answer?.resposta) ? answer.resposta : [];
}

function metroStations(credential: string): Promise<MetroStation[]> {
  if (!stations) {
    stations = metroGet<MetroAnswer<MetroStationRaw>>('/infoEstacao/todos', credential)
      .then((answer) =>
        listOf(answer).flatMap((s) => {
          const latitude = Number(s.stop_lat);
          const longitude = Number(s.stop_lon);
          if (!s.stop_id || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
            return [];
          }
          return [{ id: s.stop_id, name: s.stop_name ?? s.stop_id, coordinates: { latitude, longitude }, lines: linesOf(s.linha) }];
        }),
      )
      .catch((error) => {
        stations = null;
        throw error;
      });
  }
  return stations;
}

function metroDestinations(credential: string): Promise<Map<string, string>> {
  if (!destinations) {
    destinations = metroGet<MetroAnswer<MetroDestinationRaw>>('/infoDestinos/todos', credential)
      .then((answer) => new Map(listOf(answer).map((d) => [String(d.id_destino ?? ''), d.nome_destino ?? ''])))
      .catch((error) => {
        destinations = null;
        throw error;
      });
  }
  return destinations;
}

/** A station of ours is Metro de Lisboa's when one of theirs is this near. */
const SAME_STATION_M = 250;

export interface MetroLiveDeparture {
  key: string;
  /** "Amarela", as the timetable names it, when it can be told. */
  line: string;
  destination: string;
  /** Seconds from now. */
  seconds: number;
}

/**
 * Settings' key check: a fresh token for a key and secret, then one small
 * question with it (a bare token is only known good once the API takes it).
 * Throws the service's refusal (400/401) as it comes.
 */
export async function checkMetroCredential(credential: string): Promise<void> {
  kept = null;
  await metroGet<unknown>('/infoDestinos/todos', credential);
}

/**
 * The next trains at the Metro station at this place, live, with the
 * person's key; null without a key or with no Metro station here. Throws when
 * the service could not be asked (the panel then keeps the timetable).
 */
export async function metroLiveAt(at: Coordinates): Promise<MetroLiveDeparture[] | null> {
  const credential = await accountKey('metrolisboa');
  if (!credential) {
    return null;
  }
  const all = await metroStations(credential);
  let station: MetroStation | null = null;
  let best = SAME_STATION_M;
  for (const s of all) {
    const m = distanceMeters(at, s.coordinates);
    if (m <= best) {
      best = m;
      station = s;
    }
  }
  if (!station) {
    return null;
  }
  const [answer, names] = await Promise.all([
    metroGet<MetroAnswer<MetroWaitRaw>>(`/tempoEspera/Estacao/${encodeURIComponent(station.id)}`, credential),
    metroDestinations(credential).catch(() => new Map<string, string>()),
  ]);
  const byName = new Map(all.map((s) => [s.name.toLowerCase(), s]));
  const out: MetroLiveDeparture[] = [];
  for (const row of listOf(answer)) {
    const destination = names.get(String(row.destino ?? '')) ?? '';
    // The line: the one this station and the destination share (an
    // interchange has two), else this station's only one.
    const there = byName.get(destination.toLowerCase());
    const shared = there ? station.lines.filter((l) => there.lines.includes(l)) : [];
    const line = shared.length === 1 ? shared[0] : station.lines.length === 1 ? station.lines[0] : '';
    const pairs: [string | undefined, string | number | undefined][] = [
      [row.comboio, row.tempoChegada1],
      [row.comboio2, row.tempoChegada2],
      [row.comboio3, row.tempoChegada3],
    ];
    for (const [train, wait] of pairs) {
      const seconds = Number(wait);
      if (wait === undefined || wait === '' || !Number.isFinite(seconds) || seconds < 0) {
        continue;
      }
      out.push({
        key: `${row.destino}-${train ?? ''}-${seconds}`,
        line: line ? line[0].toUpperCase() + line.slice(1) : '',
        destination,
        seconds,
      });
    }
  }
  return out.sort((a, b) => a.seconds - b.seconds);
}

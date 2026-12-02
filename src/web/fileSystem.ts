/**
 * `expo-file-system` for the browser.
 *
 * The phone keeps country maps, business files, timetables and caches as
 * files. `expo-file-system` has no web build — its classes throw as soon as
 * they are made, and several services make them when they load, so the web
 * version opened blank. Here the same classes keep their contents in memory,
 * and whatever is under the documents folder (downloaded timetables, kept
 * settings files) is also written to the browser's IndexedDB, so it is still
 * there on the next visit and with no network. `restoreWebFiles()` reads it
 * back before the app starts (`src/boot.web.ts`): the app's reads are
 * synchronous. The cache folder lives for the visit only. Downloads are a
 * `fetch`; pickers say they are not available.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

const files = new Map<string, Uint8Array>();
const folders = new Set<string>(['memory:/', 'memory:/document/', 'memory:/cache/']);

const DOCUMENTS = 'memory:/document/';
const DB_NAME = 'palmmap-files';
const STORE = 'files';

let db: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (!db) {
    db = new Promise((resolve) => {
      try {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
      } catch {
        resolve(null); // private mode, or storage blocked: memory only
      }
    });
  }
  return db;
}

/** Writes (or, with no data, deletes) one stored file; failures are ignored. */
function persist(uri: string, data: Uint8Array | null) {
  if (!uri.startsWith(DOCUMENTS)) {
    return;
  }
  void openDb().then((database) => {
    if (!database) {
      return;
    }
    try {
      const store = database.transaction(STORE, 'readwrite').objectStore(STORE);
      if (data) {
        store.put(data, uri);
      } else {
        store.delete(uri);
      }
    } catch {
      // quota or a closed database: the copy in memory still answers
    }
  });
}

/** Reads every stored file into memory. Called once, before the app starts. */
export async function restoreWebFiles(): Promise<void> {
  const database = await openDb();
  if (!database) {
    return;
  }
  await new Promise<void>((resolve) => {
    try {
      const request = database.transaction(STORE, 'readonly').objectStore(STORE).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) {
          resolve();
          return;
        }
        const uri = String(cursor.key);
        files.set(uri, new Uint8Array(cursor.value as ArrayBuffer));
        // Every folder above it exists too.
        for (let i = uri.indexOf('/', DOCUMENTS.length); i > 0; i = uri.indexOf('/', i + 1)) {
          folders.add(uri.slice(0, i + 1));
        }
        cursor.continue();
      };
      request.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  // Ask the browser not to clear these when space runs short.
  void navigator.storage?.persist?.().catch(() => undefined);
}

function store(uri: string, data: Uint8Array) {
  files.set(uri, data);
  persist(uri, data);
}

function drop(uri: string) {
  files.delete(uri);
  persist(uri, null);
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function join(parts: any[]): string {
  const text = parts
    .map((p) => (typeof p === 'string' ? p : p?.uri ?? ''))
    .filter(Boolean)
    .join('/');
  return text.replace(/([^:])\/{2,}/g, '$1/');
}

class NotOnWeb extends Error {
  constructor(what: string) {
    super(`${what}: not available in the browser`);
  }
}

export class File {
  uri: string;
  constructor(...parts: any[]) {
    this.uri = join(parts).replace(/\/$/, '');
  }
  get name(): string {
    return this.uri.split('/').pop() ?? '';
  }
  get exists(): boolean {
    return files.has(this.uri);
  }
  get size(): number {
    return files.get(this.uri)?.length ?? 0;
  }
  get parentDirectory(): Directory {
    return new Directory(this.uri.slice(0, this.uri.lastIndexOf('/') + 1));
  }
  info() {
    return { exists: this.exists, size: this.size, uri: this.uri, modificationTime: Date.now() };
  }
  create() {
    if (!files.has(this.uri)) {
      store(this.uri, new Uint8Array());
    }
  }
  write(content: string | Uint8Array) {
    store(this.uri, typeof content === 'string' ? encoder.encode(content) : content);
  }
  textSync(): string {
    const data = files.get(this.uri);
    if (!data) {
      throw new Error(`${this.uri} does not exist`);
    }
    return decoder.decode(data);
  }
  async text(): Promise<string> {
    return this.textSync();
  }
  bytesSync(): Uint8Array {
    const data = files.get(this.uri);
    if (!data) {
      throw new Error(`${this.uri} does not exist`);
    }
    return data;
  }
  async bytes(): Promise<Uint8Array> {
    return this.bytesSync();
  }
  async base64(): Promise<string> {
    let s = '';
    for (const b of this.bytesSync()) {
      s += String.fromCharCode(b);
    }
    return btoa(s);
  }
  delete() {
    drop(this.uri);
  }
  async move(to: File | Directory) {
    const target = to instanceof Directory ? new File(to, this.name) : to;
    const data = files.get(this.uri);
    if (data) {
      store(target.uri, data);
      drop(this.uri);
    }
    this.uri = target.uri;
  }
  async copy(to: File | Directory) {
    const target = to instanceof Directory ? new File(to, this.name) : to;
    const data = files.get(this.uri);
    if (data) {
      store(target.uri, data);
    }
  }
  open(): never {
    throw new NotOnWeb('File.open');
  }
  /** A plain `fetch`; the server must let this page read the answer. */
  static async downloadFileAsync(url: string, to: File | Directory): Promise<File> {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const name = url.split('?')[0].split('/').pop() ?? 'download';
    const target = to instanceof Directory ? new File(to, name) : to;
    target.write(new Uint8Array(await response.arrayBuffer()));
    return target;
  }
  static async pickFileAsync(): Promise<File> {
    throw new NotOnWeb('Picking a file');
  }
}

export class Directory {
  uri: string;
  constructor(...parts: any[]) {
    const uri = join(parts);
    this.uri = uri.endsWith('/') ? uri : `${uri}/`;
  }
  get name(): string {
    return this.uri.replace(/\/$/, '').split('/').pop() ?? '';
  }
  get exists(): boolean {
    return folders.has(this.uri);
  }
  get size(): number {
    let total = 0;
    for (const [uri, data] of files) {
      if (uri.startsWith(this.uri)) {
        total += data.length;
      }
    }
    return total;
  }
  info() {
    return { exists: this.exists, size: this.size, uri: this.uri };
  }
  create() {
    folders.add(this.uri);
  }
  delete() {
    folders.delete(this.uri);
    for (const uri of [...files.keys()]) {
      if (uri.startsWith(this.uri)) {
        drop(uri);
      }
    }
  }
  list(): (File | Directory)[] {
    const out: (File | Directory)[] = [];
    for (const uri of files.keys()) {
      const rest = uri.slice(this.uri.length);
      if (uri.startsWith(this.uri) && rest && !rest.includes('/')) {
        out.push(new File(uri));
      }
    }
    for (const uri of folders) {
      const rest = uri.slice(this.uri.length).replace(/\/$/, '');
      if (uri.startsWith(this.uri) && rest && !rest.includes('/')) {
        out.push(new Directory(uri));
      }
    }
    return out;
  }
  static async pickDirectoryAsync(): Promise<Directory> {
    throw new NotOnWeb('Picking a folder');
  }
}

export const Paths = {
  document: new Directory('memory:/document/'),
  cache: new Directory('memory:/cache/'),
  bundle: new Directory('memory:/bundle/'),
  get availableDiskSpace() {
    return 0;
  },
  get totalDiskSpace() {
    return 0;
  },
};

// expo-file-system/legacy, as far as the app uses it.
export async function getContentUriAsync(): Promise<string> {
  throw new NotOnWeb('Content addresses');
}
export const documentDirectory = 'memory:/document/';
export const cacheDirectory = 'memory:/cache/';

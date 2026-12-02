/**
 * `expo-file-system` for the browser.
 *
 * The phone keeps country maps, business files, timetables and caches as
 * files. `expo-file-system` has no web build — its classes throw as soon as
 * they are made, and several services make them when they load, so the web
 * version opened blank. Here the same classes keep their contents in memory
 * for the visit: what is written can be read back, nothing survives a
 * reload, and downloads and pickers say they are not available. The app's
 * own fallbacks then do what they do on a phone without those files: ask the
 * network.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

const files = new Map<string, Uint8Array>();
const folders = new Set<string>(['memory:/', 'memory:/document/', 'memory:/cache/']);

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
      files.set(this.uri, new Uint8Array());
    }
  }
  write(content: string | Uint8Array) {
    files.set(this.uri, typeof content === 'string' ? encoder.encode(content) : content);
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
    files.delete(this.uri);
  }
  async move(to: File | Directory) {
    const target = to instanceof Directory ? new File(to, this.name) : to;
    const data = files.get(this.uri);
    if (data) {
      files.set(target.uri, data);
      files.delete(this.uri);
    }
    this.uri = target.uri;
  }
  async copy(to: File | Directory) {
    const target = to instanceof Directory ? new File(to, this.name) : to;
    const data = files.get(this.uri);
    if (data) {
      files.set(target.uri, data);
    }
  }
  open(): never {
    throw new NotOnWeb('File.open');
  }
  static async downloadFileAsync(): Promise<File> {
    throw new NotOnWeb('Downloads');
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
        files.delete(uri);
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

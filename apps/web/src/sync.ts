import { counter, desktopId, manifest, openPacket, openParts, readLimited, record, sealRefresh, type Snapshot } from './snapshot';

interface BrowserKey {
  id: string;
  browser: string;
  desktop: string;
  epoch: string;
  key: CryptoKey;
  revision: string | null;
}

export interface RefreshState {
  requestedAtMs: number;
  claimedAtMs: number | null;
  result: 'ran' | 'deferred' | null;
}

interface Desktop {
  desktopId: string;
  keyEpoch: string;
  revision: string | null;
  receivedAtMs: number | null;
  refresh?: RefreshState | null;
}

export interface WorkspaceDevice extends Desktop {
  snapshot?: Snapshot;
  status: 'ready' | 'waiting' | 'relink' | 'unavailable';
}

const API = '/api/browsers';
const STORE = 'keys';
const headers = { 'content-type': 'application/json' };
const options = { credentials: 'same-origin', cache: 'no-store', redirect: 'error' } as const;
const request = (path: string, init?: RequestInit) =>
  fetch(path, { ...options, signal: AbortSignal.timeout(10_000), ...init });
export class Unlinked extends Error {}

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('openusage-browser', 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'id' });
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

async function transaction<T>(mode: IDBTransactionMode, use: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const operation = use(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(operation.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

export function keys(): Promise<BrowserKey[]> { return transaction('readonly', store => store.getAll()); }
const keyId = (browser: string, desktop: string) => `${browser}/${desktop}`;

async function remember(key: BrowserKey, revision: string) {
  const db = await database();
  try {
    return await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const get = store.get(key.id);
      get.onsuccess = () => {
        const saved: BrowserKey | undefined = get.result;
        if (!saved || saved.epoch !== key.epoch || (saved.revision && BigInt(saved.revision) > BigInt(revision))) {
          tx.abort();
        } else if (revision !== saved.revision) {
          store.put({ ...saved, revision });
        }
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('Snapshot no longer matches browser key'));
    });
  } finally { db.close(); }
}

// Remove the fragment before parsing or starting any request. Only the code goes to the Worker.
export function takeLink() {
  const fragment = location.hash.slice(1);
  if (location.hash) history.replaceState(null, '', location.pathname);
  return fragment;
}

export async function link(fragment: string) {
  const [format, desktop, epoch, encoded, ...parts] = fragment.split('.');
  const code = parts.join('.');
  if (format !== 'ou1' || !desktopId(desktop) || !counter(epoch) || !encoded || !/^[A-Za-z0-9_-]{43}$/.test(encoded)
    || !/^ou1\.[1-9][0-9]{0,15}\.[A-Za-z0-9_-]{43}$/.test(code)) throw new Error('Invalid link');

  const bytes = Uint8Array.from(atob(encoded.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
  bytes.fill(0);
  // Open the key store before spending the one-time offer.
  await keys();
  const response = await request(API, { method: 'POST', headers, body: JSON.stringify({ code }) });
  if (!response.ok) throw new Error('Link failed');
  const data: unknown = await response.json();
  if (!record(data) || !desktopId(data.browserId) || data.desktopId !== desktop || data.keyEpoch !== epoch) {
    throw new Error('Unexpected link reply');
  }
  const browser = data.browserId;
  const id = keyId(browser, desktop);
  await transaction('readwrite', store => store.put({ id, browser, desktop, epoch, key, revision: null } satisfies BrowserKey));
}

const millis = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 8_640_000_000_000_000;
function isRefresh(value: unknown): value is RefreshState | null | undefined {
  return value === undefined || value === null || record(value) && millis(value.requestedAtMs)
    && (value.claimedAtMs === null || millis(value.claimedAtMs))
    && (value.result === null || value.result === 'ran' || value.result === 'deferred');
}

function isDesktop(value: unknown): value is Desktop {
  return record(value) && desktopId(value.desktopId) && counter(value.keyEpoch) && isRefresh(value.refresh)
    && (value.revision === null ? value.receivedAtMs === null : counter(value.revision)
      && typeof value.receivedAtMs === 'number' && Number.isSafeInteger(value.receivedAtMs)
      && value.receivedAtMs >= 0 && value.receivedAtMs <= 8_640_000_000_000_000);
}

async function readSnapshot({ key }: BrowserKey, id: string, epoch: string, expected: string) {
  const path = `/api/desktops/${id}/snapshot`;
  const response = await request(path);
  if (response.status === 401 || response.status === 404) return null;
  if (!response.ok) throw new Error('Snapshot unavailable');
  if (!response.headers.get('content-type')?.startsWith('application/json')) return openPacket(response.body, key, id, epoch);
  const json: unknown = JSON.parse(new TextDecoder().decode(await readLimited(response.body, 4096)));
  const parts = manifest(json, epoch, expected);
  return openParts(async index => {
    const part = await request(`${path}/revisions/${expected}/parts/${index}`);
    if (!part.ok) throw new Error('Snapshot part unavailable');
    return part.body;
  }, key, id, parts);
}

// A browser can keep an old key beside a new one, so the current session and epoch choose the key.
async function readSession() {
  const saved = await keys();
  if (!saved.length) throw new Unlinked();
  const response = await request(`${API}/session`);
  if (response.status === 401) throw new Unlinked();
  if (!response.ok) throw new Error('Workspace unavailable');
  const data: unknown = await response.json();
  if (!record(data) || !desktopId(data.browserId) || !Array.isArray(data.desktops)
    || data.desktops.length > 5 || !data.desktops.every(isDesktop)) throw new Error('Unexpected desktop list');

  const browser = data.browserId;
  return data.desktops.map(desktop => ({
    desktop, key: saved.find(entry => entry.browser === browser && entry.desktop === desktop.desktopId && entry.epoch === desktop.keyEpoch),
  }));
}

export async function readWorkspace(previous: readonly WorkspaceDevice[]): Promise<WorkspaceDevice[]> {
  return Promise.all((await readSession()).map(async ({ desktop, key }): Promise<WorkspaceDevice> => {
    if (!key) return { ...desktop, status: 'relink' };
    if (!desktop.revision) return { ...desktop, status: 'waiting' };

    const past = previous.find(item => item.desktopId === desktop.desktopId && item.keyEpoch === desktop.keyEpoch && item.snapshot);
    if (past?.revision === desktop.revision && past.status === 'ready') return { ...past, refresh: desktop.refresh ?? null };
    if (key.revision && BigInt(desktop.revision) < BigInt(key.revision)) return { ...desktop, status: 'unavailable' };
    try {
      const opened = await readSnapshot(key, desktop.desktopId, desktop.keyEpoch, desktop.revision);
      if (!opened) return { ...desktop, status: 'unavailable' };
      const { revision, snapshot } = opened;
      if (revision !== desktop.revision) throw new Error('Snapshot changed while reading');
      await remember(key, revision);
      return { ...desktop, snapshot, status: 'ready' };
    } catch {
      return past ? { ...past, status: 'unavailable' } : { ...desktop, status: 'unavailable' };
    }
  }));
}

// Asks the linked desktop to collect now (OU-SYNC-017). The proof shows the desktop that the service did not make the request (OU-SYNC-018).
export async function requestRefresh(desktop: string) {
  if (!desktopId(desktop)) throw new Error('Invalid desktop');
  const key = (await readSession()).find(entry => entry.desktop.desktopId === desktop)?.key;
  if (!key) throw new Error('No key for this desktop');
  const proof = await sealRefresh(key.key, desktop, key.epoch, Date.now());
  const response = await request(`/api/desktops/${desktop}/refresh`, { method: 'POST', headers, body: JSON.stringify({ proof }) });
  if (response.status === 429) return 'rate_limited' as const;
  if (!response.ok) throw new Error('Refresh unavailable');
  return 'requested' as const;
}

export async function forget() {
  await transaction('readwrite', store => store.clear());
  const response = await request(`${API}/session`, { method: 'DELETE' });
  return response.ok || response.status === 401;
}

export function workspaceUpdates() {
  const url = new URL(`${API}/updates`, location.href);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return new WebSocket(url);
}

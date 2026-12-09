// The album library: local copy in IndexedDB, synced with library.json in Google Drive.
// Merge rule: per album, the newest updatedAt wins. Deletions are kept as tombstones.
import { kv, images } from './db.js';
import * as drive from './drive.js';

const listeners = new Set();
const state = {
  albums: [],
  status: 'local', // local | syncing | synced | error | needs-auth
  statusDetail: '',
  lastSync: null,
};

export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() { listeners.forEach((fn) => fn(state)); }

export function getState() { return state; }
export function all() { return state.albums.filter((a) => !a.deleted && !a.trashedAt); }
export function get(id) { return state.albums.find((a) => a.id === id && !a.deleted && !a.trashedAt); }
export function trashed() { return state.albums.filter((a) => !a.deleted && a.trashedAt).sort((x, y) => y.trashedAt.localeCompare(x.trashedAt)); }
export function findByBarcode(code) {
  const c = normBarcode(code);
  if (!c) return [];
  return all().filter((a) => normBarcode(a.barcode) === c);
}

export function normBarcode(code) {
  const d = String(code || '').replace(/\D/g, '');
  if (!d) return '';
  // UPC-A (12) and EAN-13 with a leading 0 are the same code.
  return d.length === 13 && d.startsWith('0') ? d.slice(1) : d;
}

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

export async function load() {
  state.albums = (await kv.get('albums')) || [];
  state.lastSync = (await kv.get('lastSync')) || null;
  emit();
  // Items stay in the trash for 30 days.
  const cutoff = new Date(Date.now() - 30 * 864e5).toISOString();
  for (const a of trashed()) if (a.trashedAt < cutoff) await purge(a.id);
}

// When a different Google account signs in on this device, drop the previous
// person's local copy so libraries never mix. Returns true if data was cleared.
export async function useAccount(email) {
  const prev = await kv.get('account');
  await kv.set('account', email);
  if (!prev || prev === email) return false;
  state.albums = [];
  state.lastSync = null;
  await persist();
  await kv.del('lastSync');
  await kv.del('driveFolders');
  await kv.del('bulk');
  await images.clear();
  urlCache.forEach((u) => URL.revokeObjectURL(u));
  urlCache.clear();
  emit();
  return true;
}

export const account = () => kv.get('account');

async function persist() {
  await kv.set('albums', state.albums);
}

let syncTimer = null;
function scheduleSync(delay = 1500) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => sync(), delay);
}

export async function save(album) {
  const now = new Date().toISOString();
  const existing = state.albums.findIndex((a) => a.id === album.id);
  const rec = { ...album, updatedAt: now };
  if (!rec.addedAt) rec.addedAt = now;
  if (existing >= 0) state.albums[existing] = rec; else state.albums.push(rec);
  await persist();
  emit();
  scheduleSync();
  return rec;
}

// Delete = move to AART's trash. Restorable for 30 days, on every device.
export async function remove(id) {
  const a = state.albums.find((x) => x.id === id);
  if (a) await save({ ...a, trashedAt: new Date().toISOString() });
}

export async function restore(id) {
  const a = state.albums.find((x) => x.id === id);
  if (a?.trashedAt) { const { trashedAt, ...rest } = a; await save(rest); }
}

// Gone for good: tombstone the entry and send its images to the Drive trash.
export async function purge(id) {
  const i = state.albums.findIndex((a) => a.id === id);
  if (i < 0) return;
  const old = state.albums[i];
  state.albums[i] = { id, deleted: true, updatedAt: new Date().toISOString() };
  await persist();
  emit();
  // Move its images to the Drive trash (best effort; recoverable for 30 days).
  for (const ref of [old.cover, ...(old.photos || [])]) {
    if (ref && !ref.startsWith('local:') && drive.isConnected()) drive.trashFile(ref).catch(() => {});
  }
  scheduleSync();
}

// Store a new image blob locally; it is uploaded to Drive on the next sync.
export async function addImage(blob) {
  const ref = 'local:' + uid();
  await images.set(ref, blob);
  return ref;
}

// --- image display ---
const urlCache = new Map();
const inflight = new Map();

export async function imageUrl(ref) {
  if (!ref) return null;
  if (urlCache.has(ref)) return urlCache.get(ref);
  if (inflight.has(ref)) return inflight.get(ref);
  const p = (async () => {
    let blob = await images.get(ref);
    if (!blob && !ref.startsWith('local:') && drive.isConnected()) {
      try {
        blob = await driveQueue(() => drive.downloadImage(ref));
        await images.set(ref, blob);
      } catch { blob = null; }
    }
    const url = blob ? URL.createObjectURL(blob) : null;
    if (url) urlCache.set(ref, url);
    inflight.delete(ref);
    return url;
  })();
  inflight.set(ref, p);
  return p;
}

// Limit parallel Drive downloads so a 1,000-album grid doesn't flood the API.
let active = 0;
const waiting = [];
function driveQueue(fn) {
  return new Promise((resolve, reject) => {
    const run = async () => {
      active++;
      try { resolve(await fn()); } catch (e) { reject(e); }
      finally { active--; waiting.shift()?.(); }
    };
    if (active < 6) run(); else waiting.push(run);
  });
}

// --- sync ---
function merge(local, remote) {
  const map = new Map();
  for (const a of remote) map.set(a.id, a);
  for (const a of local) {
    const r = map.get(a.id);
    if (!r || (a.updatedAt || '') > (r.updatedAt || '')) map.set(a.id, a);
  }
  return [...map.values()];
}

function fingerprint(list) {
  return list.map((a) => a.id + '@' + a.updatedAt).sort().join('|');
}

async function uploadPendingImages() {
  let changed = false;
  for (const album of state.albums) {
    if (album.deleted) continue;
    const refs = [['cover', album.cover], ...(album.photos || []).map((p, i) => ['photo', p, i])];
    for (const [kind, ref, idx] of refs) {
      if (!ref || !ref.startsWith('local:')) continue;
      const blob = await images.get(ref);
      if (!blob) continue;
      const name = `${slug(album.artist)}-${slug(album.title)}-${kind}-${ref.slice(6, 14)}.jpg`;
      const fileId = await drive.uploadImage(blob, kind, name);
      await images.set(fileId, blob);
      await images.del(ref);
      if (urlCache.has(ref)) urlCache.set(fileId, urlCache.get(ref));
      if (kind === 'cover') album.cover = fileId;
      else album.photos[idx] = fileId;
      album.updatedAt = new Date().toISOString();
      changed = true;
    }
  }
  if (changed) await persist();
}

const slug = (s) => String(s || 'unknown').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

let syncing = false;
let again = false;

export async function sync() {
  if (!drive.isConnected()) {
    state.status = drive.hasEverConnected() ? 'needs-auth' : 'local';
    emit();
    return;
  }
  if (syncing) { again = true; return; }
  syncing = true;
  state.status = 'syncing';
  emit();
  try {
    await uploadPendingImages();
    const { data, fileId } = await drive.readLibrary();
    const remote = Array.isArray(data?.albums) ? data.albums : [];
    const merged = merge(state.albums, remote);
    state.albums = merged;
    await persist();
    if (!fileId || fingerprint(remote) !== fingerprint(merged)) {
      await drive.writeLibrary({ app: 'aart', version: 1, updatedAt: new Date().toISOString(), albums: merged }, fileId);
    }
    state.lastSync = new Date().toISOString();
    await kv.set('lastSync', state.lastSync);
    state.status = 'synced';
    state.statusDetail = '';
  } catch (e) {
    if (e instanceof drive.NotConnectedError) state.status = 'needs-auth';
    else { state.status = 'error'; state.statusDetail = e.message; console.error(e); }
  } finally {
    syncing = false;
    emit();
    if (again) { again = false; scheduleSync(300); }
  }
}

// Export a backup file of everything (album data only).
export function exportJson() {
  return JSON.stringify({ app: 'aart', version: 1, exportedAt: new Date().toISOString(), albums: all() }, null, 2);
}

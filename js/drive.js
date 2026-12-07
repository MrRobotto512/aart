// Google Drive access through Google Identity Services (browser-only OAuth token).
// Scope drive.file: the app can only see files it created itself.
import { kv } from './db.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const TOKEN_KEY = 'aart.driveToken';
const FOLDER_NAME = 'AART';

let tokenClient = null;
let gisLoading = null;
let pendingResolve = null;
let pendingReject = null;

function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!gisLoading) {
    gisLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => { gisLoading = null; reject(new Error('Could not load Google sign-in')); };
      document.head.appendChild(s);
    });
  }
  return gisLoading;
}

function storedToken() {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null');
    if (t && t.expires_at > Date.now() + 60_000) return t;
  } catch { /* ignore */ }
  return null;
}

export function isConnected() {
  return !!storedToken();
}

export function hasEverConnected() {
  return localStorage.getItem('aart.driveEverConnected') === '1';
}

export async function prepare(clientId) {
  if (!clientId) return;
  await loadGis();
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: SCOPE,
    callback: (resp) => {
      if (resp.error) {
        pendingReject?.(new Error(resp.error_description || resp.error));
      } else {
        const tok = { access_token: resp.access_token, expires_at: Date.now() + (resp.expires_in - 30) * 1000 };
        localStorage.setItem(TOKEN_KEY, JSON.stringify(tok));
        localStorage.setItem('aart.driveEverConnected', '1');
        pendingResolve?.(tok);
      }
      pendingResolve = pendingReject = null;
    },
    error_callback: (err) => {
      pendingReject?.(new Error(err?.message || err?.type || 'Sign-in was closed'));
      pendingResolve = pendingReject = null;
    },
  });
}

// Must be called from a click/tap handler (it may open a Google popup).
export function connect() {
  if (!tokenClient) return Promise.reject(new Error('Add your Google Client ID in Settings first'));
  return new Promise((resolve, reject) => {
    pendingResolve = resolve;
    pendingReject = reject;
    tokenClient.requestAccessToken({ prompt: hasEverConnected() ? '' : 'consent' });
  });
}

export function disconnect() {
  const t = storedToken();
  if (t && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(t.access_token, () => {});
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem('aart.driveEverConnected');
}

async function api(url, opts = {}) {
  const t = storedToken();
  if (!t) throw new NotConnectedError();
  const res = await fetch(url, {
    ...opts,
    headers: { ...(opts.headers || {}), Authorization: `Bearer ${t.access_token}` },
  });
  if (res.status === 401) {
    localStorage.removeItem(TOKEN_KEY);
    throw new NotConnectedError();
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Google Drive error ${res.status}: ${text.slice(0, 200)}`);
  }
  return res;
}

export class NotConnectedError extends Error {
  constructor() { super('Google Drive is not connected'); this.name = 'NotConnectedError'; }
}

// The signed-in Google account, used to keep libraries of different people apart.
export async function whoami() {
  const res = await api(`${API}/about?fields=user(emailAddress,displayName)`);
  return (await res.json()).user || {};
}

const q = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

async function findOne(query) {
  const url = `${API}/files?q=${encodeURIComponent(query + ' and trashed=false')}&fields=files(id,name,modifiedTime,version)&spaces=drive&pageSize=10`;
  const data = await (await api(url)).json();
  return data.files?.[0] || null;
}

async function createFolder(name, parent) {
  const res = await api(`${API}/files?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: parent ? [parent] : undefined }),
  });
  return (await res.json()).id;
}

async function ensureFolder(name, parent) {
  const parentClause = parent ? ` and '${q(parent)}' in parents` : ` and 'root' in parents`;
  const found = await findOne(`name='${q(name)}' and mimeType='application/vnd.google-apps.folder'${parentClause}`);
  return found ? found.id : createFolder(name, parent);
}

// Returns { root, covers, photos } folder ids, cached locally.
export async function folders() {
  const cached = await kv.get('driveFolders');
  if (cached) {
    try {
      await api(`${API}/files/${cached.root}?fields=id,trashed`).then((r) => r.json()).then((f) => {
        if (f.trashed) throw new Error('trashed');
      });
      return cached;
    } catch (e) {
      if (e instanceof NotConnectedError) throw e;
    }
  }
  const root = await ensureFolder(FOLDER_NAME, null);
  const covers = await ensureFolder('covers', root);
  const photos = await ensureFolder('photos', root);
  const f = { root, covers, photos };
  await kv.set('driveFolders', f);
  return f;
}

function multipart(metadata, blob) {
  const boundary = 'aart' + Math.random().toString(36).slice(2);
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
    JSON.stringify(metadata),
    `\r\n--${boundary}\r\nContent-Type: ${blob.type || 'application/octet-stream'}\r\n\r\n`,
    blob,
    `\r\n--${boundary}--`,
  ]);
  return { body, contentType: `multipart/related; boundary=${boundary}` };
}

// JSON files in the AART folder: returns { data, fileId } or { data: null }.
export async function readJson(name) {
  const f = await folders();
  const file = await findOne(`name='${q(name)}' and '${q(f.root)}' in parents`);
  if (!file) return { data: null, fileId: null };
  const res = await api(`${API}/files/${file.id}?alt=media`);
  return { data: await res.json(), fileId: file.id };
}

export const readLibrary = () => readJson('library.json');
export const writeLibrary = (data, fileId) => writeJson('library.json', data, fileId);

export async function writeJson(name, data, fileId) {
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  if (fileId) {
    await api(`${UPLOAD}/files/${fileId}?uploadType=media&fields=id`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: blob,
    });
    return fileId;
  }
  const f = await folders();
  const { body, contentType } = multipart({ name, parents: [f.root], mimeType: 'application/json' }, blob);
  const res = await api(`${UPLOAD}/files?uploadType=multipart&fields=id`, {
    method: 'POST', headers: { 'Content-Type': contentType }, body,
  });
  return (await res.json()).id;
}

export async function uploadImage(blob, kind, name) {
  const f = await folders();
  const parent = kind === 'photo' ? f.photos : f.covers;
  const { body, contentType } = multipart({ name, parents: [parent] }, blob);
  const res = await api(`${UPLOAD}/files?uploadType=multipart&fields=id`, {
    method: 'POST', headers: { 'Content-Type': contentType }, body,
  });
  return (await res.json()).id;
}

export async function downloadImage(fileId) {
  const res = await api(`${API}/files/${fileId}?alt=media`);
  return res.blob();
}

export async function trashFile(fileId) {
  await api(`${API}/files/${fileId}?fields=id`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: true }),
  });
}

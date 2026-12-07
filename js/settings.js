// App settings. Stored on this device; the API keys are also kept in
// AART/settings.json in Google Drive so your other devices pick them up after sign-in.
import { GOOGLE_CLIENT_ID } from './config.js';
import * as drive from './drive.js';

const KEY = 'aart.settings';
const SHARED = ['geminiKey', 'geminiModel', 'discogsToken'];

const defaults = {
  clientId: GOOGLE_CLIENT_ID,
  geminiKey: '',
  geminiModel: 'gemini-flash-latest',
  discogsToken: '',
  cameraId: '',
  autoCamera: true,
  defaultFormat: 'Vinyl',
};

let current = { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
if (!current.clientId) current.clientId = GOOGLE_CLIENT_ID;

export const get = () => current;

export function set(patch, { share = true } = {}) {
  current = { ...current, ...patch };
  localStorage.setItem(KEY, JSON.stringify(current));
  if (share && SHARED.some((k) => k in patch)) pushShared().catch(() => {});
}

let sharedFileId = null;

// Forget the previous person's keys when someone else signs in on this device.
export function resetShared() {
  sharedFileId = null;
  set(Object.fromEntries(SHARED.filter((k) => k !== 'geminiModel').map((k) => [k, ''])), { share: false });
}

async function pushShared() {
  if (!drive.isConnected()) return;
  const data = Object.fromEntries(SHARED.map((k) => [k, current[k]]));
  sharedFileId = await drive.writeJson('settings.json', data, sharedFileId || (await drive.readJson('settings.json')).fileId);
}

// Fill in any keys this device is missing from the copy in Drive.
export async function pullShared() {
  if (!drive.isConnected()) return;
  const { data, fileId } = await drive.readJson('settings.json');
  sharedFileId = fileId;
  if (!data) { if (SHARED.some((k) => current[k])) await pushShared(); return; }
  const patch = {};
  for (const k of SHARED) if (!current[k] && data[k]) patch[k] = data[k];
  if (Object.keys(patch).length) set(patch, { share: false });
}

import * as lib from './library.js';
import * as drive from './drive.js';
import * as settings from './settings.js';
import * as lookup from './lookup.js';
import * as gemini from './gemini.js';
import * as scanner from './scanner.js';
import * as flow3d from './flow3d.js';
import { icon } from './icons.js';
import { kv } from './db.js';
import { VERSION } from './version.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const view = $('#view');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isTouch = matchMedia('(pointer: coarse)').matches;
const { FORMATS, isVideo } = lookup;
const FMT_CLASS = { Vinyl: 'vinyl', CD: 'cd', Cassette: 'cass', DVD: 'dvd', 'Blu-ray': 'bd', '4K Blu-ray': 'uhd' };
const fmtClass = (f) => FMT_CLASS[f] || '';
const creatorLabel = (f) => (isVideo(f) ? 'Director' : 'Artist');
const fmtOptions = (selected, anyLabel) => (anyLabel !== undefined ? `<option value="">${anyLabel}</option>` : '')
  + FORMATS.map((f) => `<option ${f === selected ? 'selected' : ''}>${f}</option>`).join('');
const badge = (f) => (f ? `<span class="badge ${fmtClass(f)}">${esc(f)}</span>` : '');
// Storage locations ("Living room shelf 2", "Box 3"). The last one used sticks, so a whole shelf can be scanned in a row.
const NO_LOC = '__none';
const locations = () => [...new Set(lib.all().map((a) => (a.location || '').trim()).filter(Boolean))].sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));
const stickyLocation = () => localStorage.getItem('aart.location') || '';
const setStickyLocation = (v) => localStorage.setItem('aart.location', (v || '').trim());
const locDatalist = () => `<datalist id="locList">${locations().map((l) => `<option value="${esc(l)}">`).join('')}</datalist>`;
const CONDITIONS = ['', 'Mint (M)', 'Near Mint (NM)', 'Very Good Plus (VG+)', 'Very Good (VG)', 'Good (G)', 'Poor (P)', 'Sealed'];

// ---------- toasts ----------
function toast(msg, kind = '') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.innerHTML = `${kind === 'err' ? icon('alert') : kind === 'ok' ? icon('check') : ''}<span>${esc(msg)}</span>`;
  $('#toasts').appendChild(t);
  setTimeout(() => t.classList.add('out'), 3200);
  setTimeout(() => t.remove(), 3700);
}

// ---------- routing ----------
let cleanup = [];
function onLeave(fn) { cleanup.push(fn); }

function route() {
  cleanup.forEach((fn) => { try { fn(); } catch { /* ignore */ } });
  cleanup = [];
  const hash = location.hash.replace(/^#\/?/, '');
  const [name, arg] = hash.split('/');
  $$('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.route === (name || 'library')));
  window.scrollTo(0, name ? 0 : libScroll);
  switch (name) {
    case 'add': return renderAdd();
    case 'confirm': return renderConfirm();
    case 'album': return renderDetail(arg);
    case 'edit': return renderEdit(arg);
    case 'bulk': return renderBulk();
    case 'settings': return renderSettings();
    default: return renderLibrary();
  }
}
const go = (path) => { location.hash = path; };

// ---------- sync pill ----------
function renderSync(state) {
  const el = $('#sync');
  const map = {
    local: ['Drive not connected', 'off'],
    'needs-auth': ['Reconnect Drive', 'warn'],
    syncing: ['Syncing…', 'busy'],
    synced: ['Synced', 'ok'],
    error: ['Sync error', 'err'],
  };
  const [label, cls] = map[state.status] || map.local;
  el.textContent = label;
  el.className = `sync ${cls}`;
  el.title = state.statusDetail || (state.lastSync ? `Last synced ${new Date(state.lastSync).toLocaleString()}` : '');
}

async function connectDrive() {
  try {
    await drive.connect();
    const me = await drive.whoami();
    if (await lib.useAccount(me.emailAddress)) {
      settings.resetShared();
      bulk = { rows: [], running: false, format: '', location: '' };
    }
    toast(`Connected as ${me.emailAddress}`, 'ok');
    await settings.pullShared().catch(() => {});
    await lib.sync();
    if (missingKeys().length) { sessionStorage.setItem('aart.focusKeys', '1'); go('/settings/keys'); }
    if (location.hash.startsWith('#/settings')) renderSettings();
  } catch (e) {
    toast(e.message, 'err');
  }
}

$('#sync').addEventListener('click', () => {
  const st = lib.getState().status;
  if (st === 'needs-auth') connectDrive();
  else if (st === 'local') go('/settings');
  else if (st === 'error') { toast(lib.getState().statusDetail || 'Sync failed', 'err'); lib.sync(); }
  else lib.sync();
});

// ---------- images ----------
const io = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    io.unobserve(e.target);
    loadImg(e.target);
  }
}, { rootMargin: '400px' });

async function loadImg(img) {
  const ref = img.dataset.ref;
  const remote = img.dataset.remote;
  const url = (ref && (await lib.imageUrl(ref))) || remote;
  if (url) {
    img.src = url;
    img.onload = () => img.classList.add('loaded');
    img.onerror = () => { if (remote && img.src !== remote) img.src = remote; };
  }
}

function coverHtml(a, cls = '') {
  const initials = esc(((a.artist || '?')[0] || '?') + ((a.title || '')[0] || ''));
  return `<div class="cover ${cls}"><span class="ph">${initials}</span>
    <img alt="" data-ref="${esc(a.cover || '')}" data-remote="${esc(a.coverRemote || '')}"></div>`;
}

function observeImages(root = view) { $$('img[data-ref],img[data-remote]', root).forEach((img) => io.observe(img)); }

// ---------- library ----------
const libState = { q: '', format: '', loc: '', sort: 'artist', view: localStorage.getItem('aart.view') || 'grid' };
let libScroll = 0;

function sortKey(s) { return String(s || '').toLowerCase().replace(/^the\s+/, ''); }

function filtered() {
  const terms = libState.q.toLowerCase().split(/\s+/).filter(Boolean);
  let list = lib.all();
  if (libState.format) list = list.filter((a) => a.format === libState.format);
  if (libState.loc === NO_LOC) list = list.filter((a) => !(a.location || '').trim());
  else if (libState.loc) list = list.filter((a) => (a.location || '').trim() === libState.loc);
  if (terms.length) {
    list = list.filter((a) => {
      const hay = [a.artist, a.title, a.label, a.catno, a.barcode, a.year, a.notes, a.pressing, a.country, a.format, a.location].join(' ').toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }
  const by = {
    artist: (x, y) => sortKey(x.artist).localeCompare(sortKey(y.artist)) || (x.year || '').localeCompare(y.year || '') || sortKey(x.title).localeCompare(sortKey(y.title)),
    title: (x, y) => sortKey(x.title).localeCompare(sortKey(y.title)),
    year: (x, y) => (y.year || '').localeCompare(x.year || ''),
    added: (x, y) => (y.addedAt || '').localeCompare(x.addedAt || ''),
    location: (x, y) => (x.location ? 0 : 1) - (y.location ? 0 : 1)
      || (x.location || '').localeCompare(y.location || '', undefined, { numeric: true })
      || sortKey(x.artist).localeCompare(sortKey(y.artist)) || sortKey(x.title).localeCompare(sortKey(y.title)),
  }[libState.sort];
  return list.sort(by);
}

function renderLibrary() {
  const chipsHtml = () => {
    const all = lib.all();
    const counts = Object.fromEntries(FORMATS.map((f) => [f, all.filter((a) => a.format === f).length]));
    const shown = FORMATS.filter((f) => counts[f] || libState.format === f);
    return `<button data-f="" class="${libState.format === '' ? 'on' : ''}">All <b>${all.length}</b></button>
        ${shown.map((f) => `<button data-f="${f}" class="${libState.format === f ? 'on' : ''}">${f} <b>${counts[f]}</b></button>`).join('')}`;
  };
  const missing = missingKeys();
  const nudge = missing.length && !localStorage.getItem('aart.keysNudgeDismissed');
  view.innerHTML = `
    ${nudge ? `<div class="notice setup"><span>Finish setup: add your free ${missing.map((d) => d.title).join(' and ')} (about 2 minutes).</span>
      <a class="btn small primary" href="#/settings/keys">Set up</a><button class="btn small ghost" id="nudgeX" aria-label="Dismiss">Later</button></div>` : ''}
    <div class="lib-controls">
      <input id="q" type="search" placeholder="Search title, artist, director, label, barcode…" value="${esc(libState.q)}" autocomplete="off">
      <div class="chips" role="group" aria-label="Format">${chipsHtml()}</div>
      <div class="row">
        <div class="seg-mini" role="group" aria-label="View">
          <button data-v="grid" class="${libState.view === 'grid' ? 'on' : ''}">${icon('grid')}Grid</button>
          <button data-v="3d" class="${libState.view === '3d' ? 'on' : ''}">${icon('shelf')}3D shelf</button>
        </div>
        <select id="sort" aria-label="Sort">
          <option value="artist">Artist / director</option><option value="title">Title</option>
          <option value="year">Year (newest)</option><option value="added">Recently added</option><option value="location">Location</option>
        </select>
        <select id="loc" aria-label="Location" hidden></select>
      </div>
    </div>
    <div id="grid" class="${libState.view === '3d' ? '' : 'grid'}"></div>`;
  $('#sort').value = libState.sort;
  $('#nudgeX')?.addEventListener('click', (e) => { localStorage.setItem('aart.keysNudgeDismissed', '1'); e.target.closest('.notice').remove(); });
  const drawLocs = () => {
    const sel = $('#loc');
    if (!sel) return;
    const locs = locations();
    if (libState.loc && libState.loc !== NO_LOC && !locs.includes(libState.loc)) libState.loc = '';
    sel.hidden = !locs.length;
    sel.innerHTML = `<option value="">All locations</option>${locs.map((l) => `<option value="${esc(l)}">${esc(l)}</option>`).join('')}<option value="${NO_LOC}">No location set</option>`;
    sel.value = libState.loc;
  };
  const drawChips = () => {
    drawLocs();
    const box = $('.chips');
    if (!box) return;
    box.innerHTML = chipsHtml();
    $$('button', box).forEach((b) => b.addEventListener('click', () => { libState.format = b.dataset.f; drawChips(); draw(); }));
  };
  const draw = () => {
    const list = filtered();
    const grid = $('#grid');
    if (!grid) return;
    if (!lib.all().length) {
      grid.innerHTML = `<div class="empty"><h2>Your shelf is empty</h2>
        <p>Scan a barcode, snap a cover, or search to add your first record, tape or film.</p>
        <a class="btn primary" href="#/add">Add something</a> <a class="btn" href="#/bulk">Bulk add barcodes</a></div>`;
      return;
    }
    if (libState.view === '3d') { flow3d.show(grid, list); return; }
    grid.innerHTML = list.length ? list.map((a) => `
      <a class="card" href="#/album/${esc(a.id)}">
        ${coverHtml(a)}
        <div class="meta"><div class="t">${esc(a.title)}</div><div class="a">${esc(a.artist)}</div>
        <div class="s">${badge(a.format)}${esc(a.year || '')}</div>
        ${a.location && !libState.loc ? `<div class="l">${icon('pin')}${esc(a.location)}</div>` : ''}</div>
      </a>`).join('') : `<p class="muted">Nothing matches${libState.q ? ` “${esc(libState.q)}”` : ' these filters'}.</p>`;
    observeImages(grid);
  };
  draw();
  let t;
  $('#q').addEventListener('input', (e) => { libState.q = e.target.value; clearTimeout(t); t = setTimeout(draw, 80); });
  $('#sort').addEventListener('change', (e) => { libState.sort = e.target.value; draw(); });
  $('#loc').addEventListener('change', (e) => { libState.loc = e.target.value; draw(); });
  drawChips();
  $$('.seg-mini button').forEach((b) => b.addEventListener('click', () => {
    libState.view = b.dataset.v;
    localStorage.setItem('aart.view', libState.view);
    $$('.seg-mini button').forEach((x) => x.classList.toggle('on', x === b));
    flow3d.hide();
    $('#grid').className = libState.view === '3d' ? '' : 'grid';
    draw();
  }));
  onLeave(() => flow3d.hide());
  if (!isTouch && !libState.q && libState.view !== '3d') $('#q').focus({ preventScroll: true });
  const unsub = lib.onChange(() => { if (lib.getState().status !== 'syncing') { drawChips(); draw(); } });
  const saveScroll = () => { libScroll = window.scrollY; };
  window.addEventListener('scroll', saveScroll, { passive: true });
  onLeave(() => { unsub(); window.removeEventListener('scroll', saveScroll); });
}

// ---------- add ----------
const addState = { mode: 'barcode', barcode: '', artist: '', title: '', format: '', candidates: null, errors: [], busy: '', photo: null, photoUrl: null, from: null };

function resetAdd(mode = addState.mode) {
  if (addState.photoUrl) URL.revokeObjectURL(addState.photoUrl);
  Object.assign(addState, { mode, barcode: '', artist: '', title: '', format: '', candidates: null, errors: [], busy: '', photo: null, photoUrl: null, from: null });
}

function renderAdd() {
  const s = addState;
  const dupes = s.barcode ? lib.findByBarcode(s.barcode) : [];
  view.innerHTML = `
    <h1>Add to your library</h1>
    <div class="tabs">
      <button data-mode="barcode" class="${s.mode === 'barcode' ? 'on' : ''}">Barcode</button>
      <button data-mode="photo" class="${s.mode === 'photo' ? 'on' : ''}">Cover photo</button>
      <button data-mode="text" class="${s.mode === 'text' ? 'on' : ''}">Search</button>
    </div>
    <section class="panel">
      ${s.mode === 'barcode' ? `
        <form id="bcForm" class="inline">
          <input id="bc" inputmode="numeric" autocomplete="off" placeholder="Scan or type barcode" value="${esc(s.barcode)}">
          <button class="btn primary">Look up</button>
        </form>
        <button id="camScan" class="btn wide">${icon('barcode')}Scan with camera</button>
        <p class="hint">${isTouch ? 'Point your camera at the barcode on the back.' : 'Your USB/Bluetooth scanner works anywhere in the app — just scan.'}</p>` : ''}
      ${s.mode === 'photo' && !settings.get().geminiKey ? `
        <p>Cover recognition needs your free Gemini key. It takes about a minute to set up.</p>
        <a class="btn primary wide" href="#/settings/keys">Set up Gemini key</a>` : ''}
      ${s.mode === 'photo' && settings.get().geminiKey ? `
        <div class="photo-pick">
          ${s.photoUrl ? `<img class="snap" src="${s.photoUrl}" alt="Your photo">` : ''}
          <button id="snap" class="btn primary wide">${icon('camera')}${s.photoUrl ? 'Retake photo' : 'Photograph the cover'}</button>
          <label class="btn wide">Choose an existing photo<input id="pickFile" type="file" accept="image/*" hidden></label>
          <p class="hint">Works for records, CDs, tapes, DVDs, Blu-rays and 4K discs: Gemini reads the cover, then we look it up.</p>
        </div>` : ''}
      ${s.mode === 'text' || (s.mode === 'photo' && (s.artist || s.title)) ? `
        <form id="txtForm" class="stack">
          <select id="fmt" aria-label="Format">${fmtOptions(s.format, 'Music, any format')}</select>
          <input id="title" placeholder="${isVideo(s.format) ? 'Movie or show title' : 'Album title'}" value="${esc(s.title)}" autocomplete="off">
          <input id="artist" placeholder="${isVideo(s.format) ? 'Director (optional)' : 'Artist'}" value="${esc(s.artist)}" autocomplete="off">
          <button class="btn primary">Search</button>
        </form>` : ''}
      <label class="loc-pick"><span class="lbl">${icon('pin')}Putting these on</span><input id="addLoc" list="locList" placeholder="Location, e.g. Shelf 2 (optional)" value="${esc(stickyLocation())}" autocomplete="off"></label>${locDatalist()}
    </section>
    ${dupes.length ? `<div class="notice warn"><span>You already have this: ${dupes.map((d) => `<a href="#/album/${esc(d.id)}">${esc(d.artist)} — ${esc(d.title)}</a>${d.location ? ` <b class="where">${icon('pin')}${esc(d.location)}</b>` : ''}`).join(', ')}. You can still add another copy.</span></div>` : ''}
    ${s.busy ? `<div class="notice busy"><span class="spinner"></span>${esc(s.busy)}</div>` : ''}
    ${s.errors.length ? `<div class="notice err">${s.errors.map(esc).join('<br>')}</div>` : ''}
    <div id="results">${renderCandidates()}</div>`;

  $$('.tabs button').forEach((b) => b.addEventListener('click', () => { const code = addState.barcode; resetAdd(b.dataset.mode); addState.barcode = code; renderAdd(); }));
  $('#addLoc')?.addEventListener('change', (e) => setStickyLocation(e.target.value));
  $('#bcForm')?.addEventListener('submit', (e) => { e.preventDefault(); lookupBarcode($('#bc').value); });
  $('#camScan')?.addEventListener('click', async () => {
    const code = await openCamera('scan');
    if (code) lookupBarcode(code);
  });
  $('#snap')?.addEventListener('click', async () => {
    if (isTouch) { $('#pickFile').setAttribute('capture', 'environment'); $('#pickFile').click(); $('#pickFile').removeAttribute('capture'); return; }
    const blob = await openCamera('photo');
    if (blob) identifyPhoto(blob);
  });
  $('#pickFile')?.addEventListener('change', (e) => { const f = e.target.files[0]; if (f) identifyPhoto(f); });
  $('#txtForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    localStorage.setItem('aart.lastSearchFormat', $('#fmt').value);
    textSearch({ artist: $('#artist').value.trim(), title: $('#title').value.trim(), format: $('#fmt').value });
  });
  $$('#results [data-pick]').forEach((b) => b.addEventListener('click', () => pickCandidate(s.candidates[+b.dataset.pick])));
  $('#manual')?.addEventListener('click', () => pickCandidate(null));
  $$('[data-switch]').forEach((b) => b.addEventListener('click', () => {
    // Films rarely match by barcode; reuse the last format searched (handy when shelving a stack of 4K discs).
    Object.assign(addState, { mode: b.dataset.switch, candidates: null, errors: [], format: addState.format || localStorage.getItem('aart.lastSearchFormat') || '' });
    renderAdd();
    if (b.dataset.switch === 'photo') $('#snap')?.click();
  }));
  $('#fmt')?.addEventListener('change', (e) => {
    const v = isVideo(e.target.value);
    $('#title').placeholder = v ? 'Movie or show title' : 'Album title';
    $('#artist').placeholder = v ? 'Director (optional)' : 'Artist';
  });
  $$('#results img[data-src]').forEach((img) => { img.src = img.dataset.src; img.onerror = () => { if (img.dataset.alt && img.src !== img.dataset.alt) img.src = img.dataset.alt; else img.remove(); }; });
  if (s.mode === 'barcode' && !isTouch && !s.candidates) $('#bc')?.focus();
}

function renderCandidates() {
  const s = addState;
  if (!s.candidates) return '';
  const head = s.candidates.length
    ? `<h2>${s.candidates.length} match${s.candidates.length > 1 ? 'es' : ''} — pick your edition</h2>`
    : `<h2>No matches found</h2>${s.mode === 'barcode' && s.barcode ? `<p class="muted">Films and some tapes aren't in the free barcode databases. Snap the cover or search by title instead; the barcode ${esc(s.barcode)} is kept with it.</p>
      <div class="inline wrap"><button class="btn primary" data-switch="photo">${icon('camera')}Photograph the cover</button><button class="btn" data-switch="text">Search by title</button></div>` : ''}`;
  return `${head}<div class="cands">${s.candidates.map((c, i) => `
    <button class="cand" data-pick="${i}">
      <div class="thumb"><img alt="" data-src="${esc(c.coverUrl ? c.coverUrl.replace('front-500', 'front-250') : '')}" data-alt="${esc(c.coverFallbackUrl || '')}"></div>
      <div class="info">
        <div class="t">${esc(c.title)}</div>
        <div class="a">${esc(c.artist)}</div>
        <div class="d">${[c.year, c.country, c.formatText, c.label, c.catno].filter(Boolean).map(esc).join(' · ')}</div>
        ${c.note ? `<div class="d">${esc(c.note)}</div>` : ''}
      </div>
      <span class="src">${{ discogs: 'Discogs', wikipedia: 'Wikipedia' }[c.source] || 'MusicBrainz'}</span>
    </button>`).join('')}</div>
    <button id="manual" class="btn wide">${s.candidates.length ? 'None of these — enter details by hand' : 'Enter details by hand'}</button>`;
}

async function lookupBarcode(raw) {
  const code = String(raw || '').replace(/\D/g, '');
  if (code.length < 8) { toast('That doesn’t look like a barcode', 'err'); return; }
  if (location.hash !== '#/add') { resetAdd('barcode'); go('/add'); }
  Object.assign(addState, { mode: 'barcode', barcode: code, candidates: null, errors: [], busy: `Looking up ${code}…` });
  renderAdd();
  const { candidates, errors } = await lookup.byBarcode(code, { discogsToken: settings.get().discogsToken });
  if (addState.barcode !== code) return;
  Object.assign(addState, { candidates, errors, busy: '' });
  if (!candidates.length && !settings.get().discogsToken) addState.errors.push('Not found on MusicBrainz. Add a Discogs token in Settings to also search Discogs.');
  // A single, unambiguous match goes straight to the confirm screen.
  if (candidates.length === 1 && !lib.findByBarcode(code).length) return pickCandidate(candidates[0]);
  renderAdd();
}

async function textSearch(q) {
  if (!q.artist && !q.title) { toast('Enter a title or artist', 'err'); return; }
  Object.assign(addState, { ...q, candidates: null, errors: [], busy: 'Searching…' });
  renderAdd();
  const { candidates, errors } = await lookup.search(q, { discogsToken: settings.get().discogsToken });
  Object.assign(addState, { candidates: rankCandidates(candidates, q), errors, busy: '' });
  renderAdd();
}

function rankCandidates(list, q) {
  // Prefer the requested format, then exact title matches; keep API order otherwise.
  const t = (q.title || '').toLowerCase();
  return list.map((c, i) => ({ c, i, s: (q.format && c.format === q.format ? 2 : 0) + (t && c.title.toLowerCase() === t ? 1 : 0) }))
    .sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.c);
}

async function identifyPhoto(file) {
  const small = await scanner.resizeImage(file, 1280, 0.85);
  if (addState.photoUrl) URL.revokeObjectURL(addState.photoUrl);
  Object.assign(addState, { mode: 'photo', photo: small, photoUrl: URL.createObjectURL(small), candidates: null, errors: [], busy: 'Reading the cover with Gemini…' });
  renderAdd();
  try {
    const st = settings.get();
    const r = await gemini.identify(small, { apiKey: st.geminiKey, model: st.geminiModel });
    if (r.barcode && /^\d{8,14}$/.test(r.barcode.replace(/\s/g, ''))) addState.barcode = r.barcode.replace(/\s/g, '');
    Object.assign(addState, { artist: r.artist || '', title: r.title || '', format: r.format || '' });
    toast(`Looks like ${r.artist} — ${r.title}${r.confidence === 'low' ? ' (not sure)' : ''}`);
    await textSearch({ artist: addState.artist, title: addState.title, format: addState.format });
  } catch (e) {
    Object.assign(addState, { busy: '', errors: [e.message] });
    renderAdd();
  }
}

// ---------- confirm / edit ----------
let draft = null;

function pickCandidate(c) {
  const st = settings.get();
  const base = c || { artist: addState.artist, title: addState.title, barcode: addState.barcode, format: addState.format };
  draft = {
    album: {
      id: lib.uid(),
      artist: base.artist || '', title: base.title || '',
      format: base.format || addState.format || st.defaultFormat,
      year: base.year || '', label: base.label || '', catno: base.catno || '',
      barcode: base.barcode || addState.barcode || '', country: base.country || '',
      pressing: c?.formatText || '', condition: '', notes: '', location: stickyLocation(),
      mbid: c?.mbid || null, discogsId: c?.discogsId || null, wikiTitle: c?.wikiTitle || null,
      coverRemote: c?.coverUrl || null, cover: null, photos: [],
    },
    candidate: c,
    coverBlob: null, coverState: c?.coverUrl ? 'loading' : 'none',
    photoBlob: addState.photo || null, // the cover photo used for recognition doubles as "your copy"
    useMine: false,
    isNew: true,
    returnTo: addState.from || '/add',
  };
  if (c) {
    lookup.fetchCover(c).then((blob) => {
      if (!draft || draft.candidate !== c) return;
      draft.coverBlob = blob;
      // Discogs images can't be downloaded from a browser, but they can be shown by link.
      if (!blob && c.source === 'discogs' && c.coverUrl) { draft.coverState = 'remote'; draft.album.coverRemote = c.coverUrl; }
      else { draft.coverState = blob ? 'ok' : 'none'; if (!blob) draft.album.coverRemote = null; }
      if (location.hash === '#/confirm') updateConfirmCovers();
    });
  }
  go('/confirm');
}

function renderEdit(id) {
  const a = lib.get(id);
  if (!a) return go('/');
  draft = { album: { ...a, photos: [...(a.photos || [])] }, candidate: null, coverBlob: null, coverState: 'existing', photoBlob: null, useMine: false, isNew: false, returnTo: `/album/${id}` };
  go('/confirm');
}

function renderConfirm() {
  if (!draft) return go('/add');
  const a = draft.album;
  const camOk = !isTouch && settings.get().autoCamera && !draft.photoBlob;
  view.innerHTML = `
    <h1>${draft.isNew ? 'Confirm & save' : 'Edit'}</h1>
    <div class="confirm">
      <div class="covers">
        <figure><figcaption>Official artwork</figcaption><div id="official" class="cover big"></div></figure>
        <figure><figcaption>Your copy</figcaption>
          <div id="mine" class="cover big"></div>
          <div class="cam-actions">
            ${isTouch ? `<label class="btn">${icon('camera')}Take photo<input id="mineFile" type="file" accept="image/*" capture="environment" hidden></label>`
              : `<button id="mineCam" class="btn">${camOk ? `${icon('camera')}Capture <kbd>Space</kbd>` : `${icon('camera')}Use camera`}</button>
                 <label class="btn">Upload<input id="mineFile" type="file" accept="image/*" hidden></label>`}
            <button id="mineClear" class="btn ghost" ${draft.photoBlob ? '' : 'hidden'}>Remove</button>
          </div>
          <label class="check" id="useMineWrap" ${draft.photoBlob ? '' : 'hidden'}><input type="checkbox" id="useMine" ${draft.useMine ? 'checked' : ''}> Use my photo as the cover</label>
        </figure>
      </div>
      <form id="albumForm" class="fields">
        <div class="seg five" role="radiogroup" aria-label="Format">
          ${FORMATS.map((f) => `<label><input type="radio" name="format" value="${f}" ${a.format === f ? 'checked' : ''}><span>${f}</span></label>`).join('')}
        </div>
        <label><span id="creatorLbl">${creatorLabel(a.format)}</span><input name="artist" ${isVideo(a.format) ? '' : 'required'} value="${esc(a.artist)}"></label>
        <label>Title<input name="title" required value="${esc(a.title)}"></label>
        <div class="two">
          <label>Year<input name="year" inputmode="numeric" value="${esc(a.year)}"></label>
          <label>Country<input name="country" value="${esc(a.country)}"></label>
        </div>
        <div class="two">
          <label><span id="labelLbl">${isVideo(a.format) ? 'Studio' : 'Label'}</span><input name="label" value="${esc(a.label)}"></label>
          <label>Catalog #<input name="catno" value="${esc(a.catno)}"></label>
        </div>
        <div class="two">
          <label>Barcode<input name="barcode" inputmode="numeric" value="${esc(a.barcode)}"></label>
          <label>Condition<select name="condition">${CONDITIONS.map((c) => `<option value="${esc(c)}" ${a.condition === c ? 'selected' : ''}>${c || '—'}</option>`).join('')}</select></label>
        </div>
        <label><span class="lbl">${icon('pin')}Location</span><input name="location" list="locList" placeholder="Where it lives, e.g. Living room shelf 2, Box 3" value="${esc(a.location || '')}" autocomplete="off"></label>${locDatalist()}
        <label>Edition<input name="pressing" placeholder='e.g. 180g reissue, Criterion, steelbook, 4K + Blu-ray' value="${esc(a.pressing)}"></label>
        <label>Notes<textarea name="notes" rows="3">${esc(a.notes)}</textarea></label>
        <div class="actions">
          <button type="button" id="cancel" class="btn ghost">Cancel</button>
          <button class="btn primary" id="saveBtn">Save <kbd>${navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'}↵</kbd></button>
        </div>
      </form>
    </div>`;

  updateConfirmCovers();
  const form = $('#albumForm');
  form.addEventListener('submit', (e) => { e.preventDefault(); saveDraft(); });
  $$('input[name=format]', form).forEach((r) => r.addEventListener('change', () => {
    $('#creatorLbl').textContent = creatorLabel(r.value);
    $('#labelLbl').textContent = isVideo(r.value) ? 'Studio' : 'Label';
    form.artist.required = !isVideo(r.value);
  }));
  $('#cancel').addEventListener('click', () => { const r = draft.returnTo; draft = null; go(r); });
  const setPhoto = (blob) => {
    draft.photoBlob = blob;
    $('#mineClear').hidden = !blob;
    $('#useMineWrap').hidden = !blob;
    if (blob && draft.coverState === 'none') { draft.useMine = true; $('#useMine').checked = true; }
    stopInline?.();
    stopInline = null;
    $('#mine').innerHTML = '';
    if ($('#mineCam')) $('#mineCam').innerHTML = `${icon('camera')}${blob ? 'Retake' : 'Use camera'}`;
    updateConfirmCovers();
  };
  $('#mineFile').addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) setPhoto(await scanner.resizeImage(f, 1600, 0.85)); });
  $('#mineClear').addEventListener('click', () => { setPhoto(null); draft.useMine = false; });
  $('#useMine').addEventListener('change', (e) => { draft.useMine = e.target.checked; });

  // Desktop: live camera preview in the "Your copy" box. Space captures.
  let stopInline = null;
  const startInline = async () => {
    const box = $('#mine');
    box.innerHTML = '<video autoplay muted playsinline></video>';
    try {
      stopInline = await scanner.startCamera($('video', box), { deviceId: settings.get().cameraId, highRes: true });
      $('#mineCam').innerHTML = `${icon('camera')}Capture <kbd>Space</kbd>`;
    } catch (e) {
      const msg = e.name === 'NotFoundError' ? 'No camera found. Use Upload instead.'
        : e.name === 'NotAllowedError' ? 'Camera access is blocked. Allow it in your browser, or use Upload.' : e.message;
      box.innerHTML = `<span class="ph small" data-keep>${esc(msg)}</span>`;
    }
  };
  $('#mineCam')?.addEventListener('click', async () => {
    const video = $('#mine video');
    if (video && stopInline) setPhoto(await scanner.resizeImage(await scanner.captureFrame(video), 1600, 0.85));
    else startInline();
  });
  if (camOk) startInline();
  const keys = (e) => {
    const inField = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); saveDraft(); }
    else if (e.key === ' ' && !inField && stopInline) { e.preventDefault(); $('#mineCam').click(); }
  };
  window.addEventListener('keydown', keys);
  onLeave(() => { stopInline?.(); window.removeEventListener('keydown', keys); });
}

const draftUrls = [];
function blobUrl(b) { const u = URL.createObjectURL(b); draftUrls.push(u); return u; }

function updateConfirmCovers() {
  const off = $('#official');
  const mine = $('#mine');
  if (!off || !draft) return;
  const a = draft.album;
  if (draft.coverBlob) off.innerHTML = `<img class="loaded" src="${blobUrl(draft.coverBlob)}" alt="">`;
  else if (draft.coverState === 'existing' && (a.cover || a.coverRemote)) { off.innerHTML = `<img alt="" data-ref="${esc(a.cover || '')}" data-remote="${esc(a.coverRemote || '')}">`; observeImages(off); }
  else if (draft.coverState === 'remote') off.innerHTML = `<img class="loaded" src="${esc(a.coverRemote)}" alt="">`;
  else if (draft.coverState === 'loading') off.innerHTML = '<span class="ph small"><span class="spinner"></span> Fetching artwork…</span>';
  else off.innerHTML = '<span class="ph small">No official artwork found.<br>Take a photo of your copy and use it as the cover.</span>';
  if (!mine.querySelector('video, [data-keep]')) {
    if (draft.photoBlob) mine.innerHTML = `<img class="loaded" src="${blobUrl(draft.photoBlob)}" alt="">`;
    else if (!draft.isNew && a.photos?.[0]) { mine.innerHTML = `<img alt="" data-ref="${esc(a.photos[0])}">`; observeImages(mine); }
    else mine.innerHTML = '<span class="ph small">No photo yet</span>';
  }
}

async function saveDraft() {
  const form = $('#albumForm');
  if (!form.reportValidity()) return;
  const fd = new FormData(form);
  const a = { ...draft.album };
  for (const k of ['artist', 'title', 'format', 'year', 'country', 'label', 'catno', 'barcode', 'condition', 'pressing', 'notes', 'location']) a[k] = String(fd.get(k) ?? '').trim();
  $('#saveBtn').disabled = true;
  try {
    if (draft.useMine && draft.photoBlob) a.cover = await lib.addImage(await scanner.resizeImage(draft.photoBlob, 600, 0.85));
    else if (draft.coverBlob) a.cover = await lib.addImage(await scanner.resizeImage(draft.coverBlob, 600, 0.85));
    if (draft.photoBlob) a.photos = [...(a.photos || []), await lib.addImage(draft.photoBlob)];
    await lib.save(a);
    if (draft.isNew && a.location) setStickyLocation(a.location);
    toast(`Saved ${a.artist} — ${a.title}${a.location ? ` · ${a.location}` : ''}`, 'ok');
    const r = draft.returnTo;
    if (draft.isNew && r === '/add') resetAdd(addState.mode);
    if (r === '/bulk') bulkResolved(a.barcode);
    draft = null;
    draftUrls.splice(0).forEach((u) => URL.revokeObjectURL(u));
    go(r);
  } catch (e) {
    toast(e.message, 'err');
    $('#saveBtn').disabled = false;
  }
}

// ---------- detail ----------
function renderDetail(id) {
  const a = lib.get(id);
  if (!a) { view.innerHTML = '<p class="muted">Not found.</p><a class="btn" href="#/">Back</a>'; return; }
  const rows = [['Format', a.format], ['Year', a.year], [isVideo(a.format) ? 'Studio' : 'Label', a.label], ['Catalog #', a.catno], ['Country', a.country],
    ['Edition', a.pressing], ['Condition', a.condition], ['Barcode', a.barcode], ['Location', a.location], ['Added', a.addedAt && new Date(a.addedAt).toLocaleDateString()]];
  view.innerHTML = `
    <a class="back" href="#/">${icon('back')}Library</a>
    <div class="detail">
      ${coverHtml(a, isVideo(a.format) ? 'big tall' : 'big')}
      <div>
        <h1>${esc(a.title)}</h1>
        <h2 class="artist">${a.artist && isVideo(a.format) ? '<span class="muted small">Directed by</span> ' : ''}${esc(a.artist)}</h2>
        <dl>${rows.filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${k === 'Location' ? `<a href="#/" data-loc="${esc(v)}">${icon('pin')}${esc(v)}</a>` : esc(v)}</dd>`).join('')}</dl>
        ${a.notes ? `<p class="notes">${esc(a.notes)}</p>` : ''}
        <div class="links">
          ${a.mbid ? `<a target="_blank" rel="noopener" href="https://musicbrainz.org/release/${esc(a.mbid)}">MusicBrainz${icon('external')}</a>` : ''}
          ${a.wikiTitle ? `<a target="_blank" rel="noopener" href="https://en.wikipedia.org/wiki/${encodeURIComponent(a.wikiTitle.replace(/ /g, '_'))}">Wikipedia${icon('external')}</a>` : ''}
          ${a.discogsId ? `<a target="_blank" rel="noopener" href="https://www.discogs.com/release/${esc(a.discogsId)}">Discogs${icon('external')}</a>` : ''}
        </div>
        <div class="actions">
          <a class="btn" href="#/edit/${esc(a.id)}">Edit</a>
          <button id="del" class="btn danger">Delete</button>
        </div>
      </div>
    </div>
    ${a.photos?.length ? `<h2>Your copy</h2><div class="photos">${a.photos.map((p) => `<img alt="" data-ref="${esc(p)}">`).join('')}</div>` : ''}`;
  observeImages();
  $('[data-loc]')?.addEventListener('click', (e) => { libState.loc = e.currentTarget.dataset.loc; libState.q = ''; libState.format = ''; });
  $('#del').addEventListener('click', async () => {
    if (!confirm(`Delete “${a.title}” from your library? Its images go to the Google Drive trash.`)) return;
    await lib.remove(a.id);
    toast('Deleted');
    go('/');
  });
}

// ---------- bulk ----------
// rows: { code, status: queued|working|added|review|missing|owned|error, note, candidates }
let bulk = { rows: [], running: false, format: '', location: '' };

async function saveBulk() { await kv.set('bulk', { rows: bulk.rows.map(({ candidates, ...r }) => r), format: bulk.format, location: bulk.location }); }

function addBulkCodes(text) {
  const have = new Set(bulk.rows.map((r) => r.code));
  const codes = (text.match(/\d[\d -]{6,}\d/g) || []).map((c) => c.replace(/\D/g, '')).filter((c) => c.length >= 8 && c.length <= 14);
  let n = 0;
  for (const code of codes) {
    if (have.has(code)) continue;
    have.add(code);
    bulk.rows.push({ code, status: 'queued', note: '' });
    n++;
  }
  saveBulk();
  return n;
}

function bulkResolved(code) {
  const row = bulk.rows.find((r) => lib.normBarcode(r.code) === lib.normBarcode(code));
  if (row) { row.status = 'added'; row.note = 'Added after review'; saveBulk(); }
}

function renderBulk() {
  const counts = bulk.rows.reduce((m, r) => (m[r.status] = (m[r.status] || 0) + 1, m), {});
  const labels = { queued: 'Waiting', working: 'Looking up…', added: 'Added', review: 'Needs review', missing: 'Not found', owned: 'Already owned', error: 'Error' };
  view.innerHTML = `
    <h1>Bulk add by barcode</h1>
    <section class="panel">
      <p class="hint">Scan barcodes one after another (each scan joins the list), or paste a batch from your scanner’s inventory mode. Clear single matches are added automatically; anything unclear waits for you below.</p>
      <textarea id="codes" rows="4" placeholder="Paste barcodes here, one per line"></textarea>
      <div class="inline">
        <button id="addCodes" class="btn">Add to list</button>
        <label class="muted">If format is unknown:
          <select id="bfmt">${fmtOptions(bulk.format, 'Ask me')}</select></label>
        <label class="muted"><span class="lbl">${icon('pin')}Location</span><input id="bloc" list="locList" placeholder="optional" value="${esc(bulk.location || '')}" autocomplete="off"></label>${locDatalist()}
        <button id="run" class="btn primary" ${bulk.running ? 'disabled' : ''}>${bulk.running ? 'Running…' : 'Start lookups'}</button>
        <button id="clearDone" class="btn ghost">Clear finished</button>
      </div>
      <p class="muted small">${bulk.rows.length} barcodes · ${Object.entries(counts).map(([k, v]) => `${labels[k]} ${v}`).join(' · ')}${bulk.running ? ' · about 1–2 seconds each' : ''}</p>
    </section>
    <table class="bulk">
      ${bulk.rows.map((r, i) => `<tr class="st-${r.status}">
        <td class="mono">${esc(r.code)}</td>
        <td><span class="pill">${labels[r.status]}</span></td>
        <td>${esc(r.note || '')}</td>
        <td>${['review', 'missing', 'error'].includes(r.status) ? `<button class="btn small" data-fix="${i}">${r.status === 'review' ? 'Choose' : 'Fix'}</button>` : ''}
            <button class="btn small ghost" data-rm="${i}" title="Remove" aria-label="Remove">${icon('close')}</button></td></tr>`).join('')}
    </table>`;
  $('#addCodes').addEventListener('click', () => {
    const n = addBulkCodes($('#codes').value);
    toast(`${n} barcode${n === 1 ? '' : 's'} added to the list`);
    renderBulk();
  });
  $('#bfmt').addEventListener('change', (e) => { bulk.format = e.target.value; saveBulk(); });
  $('#bloc').addEventListener('change', (e) => { bulk.location = e.target.value.trim(); saveBulk(); });
  $('#run').addEventListener('click', runBulk);
  $('#clearDone').addEventListener('click', () => { bulk.rows = bulk.rows.filter((r) => !['added', 'owned'].includes(r.status)); saveBulk(); renderBulk(); });
  $$('[data-rm]').forEach((b) => b.addEventListener('click', () => { bulk.rows.splice(+b.dataset.rm, 1); saveBulk(); renderBulk(); }));
  $$('[data-fix]').forEach((b) => b.addEventListener('click', async () => {
    const row = bulk.rows[+b.dataset.fix];
    resetAdd('barcode');
    addState.from = '/bulk';
    go('/add');
    await new Promise((r) => setTimeout(r, 0));
    Object.assign(addState, { barcode: row.code, candidates: row.candidates || null, busy: row.candidates ? '' : `Looking up ${row.code}…` });
    renderAdd();
    if (!row.candidates) {
      const { candidates, errors } = await lookup.byBarcode(row.code, { discogsToken: settings.get().discogsToken });
      Object.assign(addState, { candidates, errors, busy: '' });
      if (!candidates.length) { addState.mode = 'text'; }
      renderAdd();
    }
  }));
}

async function runBulk() {
  if (bulk.running) return;
  bulk.running = true;
  if (location.hash === '#/bulk') renderBulk();
  const token = settings.get().discogsToken;
  try {
    for (const row of bulk.rows) {
      if (row.status !== 'queued') continue;
      if (lib.findByBarcode(row.code).length) { row.status = 'owned'; row.note = lib.findByBarcode(row.code).map((a) => `${a.artist} — ${a.title}`).join(', '); continue; }
      row.status = 'working';
      if (location.hash === '#/bulk') renderBulk();
      try {
        const { candidates, errors } = await lookup.byBarcode(row.code, { discogsToken: token });
        row.candidates = candidates;
        const keyOf = (c) => `${c.artist}|${c.title}`.toLowerCase();
        const distinct = new Set(candidates.map(keyOf));
        const pick = candidates[0];
        const format = pick?.format || bulk.format;
        // Clear winner: one album, or the top (official) album is at least 3/4 of the matches.
        const share = pick ? candidates.filter((c) => keyOf(c) === keyOf(pick)).length / candidates.length : 0;
        if (!candidates.length) { row.status = errors.length ? 'error' : 'missing'; row.note = errors.join('; ') || 'No match on MusicBrainz' + (token ? ' or Discogs' : ''); }
        else if ((distinct.size === 1 || (pick.official && share >= 0.75)) && format) {
          const cover = await lookup.fetchCover(pick);
          await lib.save({
            id: lib.uid(), artist: pick.artist, title: pick.title, format, year: pick.year, label: pick.label, catno: pick.catno,
            barcode: pick.barcode || row.code, country: pick.country, pressing: pick.formatText, condition: '', notes: '', location: bulk.location || '',
            mbid: pick.mbid || null, discogsId: pick.discogsId || null, coverRemote: cover || pick.source === 'discogs' ? pick.coverUrl : null,
            cover: cover ? await lib.addImage(await scanner.resizeImage(cover, 600, 0.85)) : null, photos: [],
          });
          row.status = 'added';
          row.note = `${pick.artist} — ${pick.title}${candidates.length > 1 ? ` (${candidates.length} pressings; picked ${pick.country || 'first'} ${pick.year || ''})` : ''}`;
        } else {
          row.status = 'review';
          row.note = distinct.size > 1 ? `${distinct.size} different albums share this barcode` : `${pick.artist} — ${pick.title}: format unknown`;
        }
      } catch (e) { row.status = 'error'; row.note = e.message; }
      await saveBulk();
      if (location.hash === '#/bulk') renderBulk();
    }
  } finally {
    bulk.running = false;
    await saveBulk();
    if (location.hash === '#/bulk') renderBulk();
  }
}

// ---------- settings ----------
async function renderSettings() {
  const st = settings.get();
  const connected = drive.isConnected();
  const cams = await scanner.listCameras().catch(() => []);
  const state = lib.getState();
  const acct = await lib.account();
  if (!location.hash.startsWith('#/settings')) return; // the user moved on while we were loading
  view.innerHTML = `
    <h1>Settings</h1>
    <section class="panel">
      <h2>Google Drive</h2>
      <p class="muted">${connected ? `Connected${acct ? ` as <b>${esc(acct)}</b>` : ''}. Your library lives in the <b>AART</b> folder in your My Drive.${state.lastSync ? ` Last synced ${new Date(state.lastSync).toLocaleString()}.` : ''}` : 'Not connected — your library is only saved on this device until you connect.'}</p>
      <div class="inline">
        ${connected ? '<button id="syncNow" class="btn">Sync now</button><button id="disc" class="btn ghost">Disconnect / switch account</button>' : '<button id="conn" class="btn primary">Connect Google Drive</button>'}
      </div>
    </section>
    <section class="panel" id="keys">
      <h2>Free keys <span class="muted small">· about 2 minutes, one time</span></h2>
      <p class="muted small">Both are free and personal to you. They're saved in your own Drive, so you only do this once and your other devices pick them up.</p>
      ${KEY_DEFS.map((d) => keyCardHtml(d, st[d.field])).join('')}
      <details class="small"><summary class="muted">Advanced</summary>
        <label>Gemini model<input id="gm" value="${esc(st.geminiModel)}" autocomplete="off"></label>
        <label>Google OAuth Client ID<input id="clientId" value="${esc(st.clientId)}" placeholder="xxxxxxxx.apps.googleusercontent.com" autocomplete="off"></label>
      </details>
    </section>
    <section class="panel">
      <h2>This device</h2>
      <label>Camera<select id="cam"><option value="">Default${isTouch ? ' (back camera)' : ''}</option>
        ${cams.map((c, i) => `<option value="${esc(c.deviceId)}" ${c.deviceId === st.cameraId ? 'selected' : ''}>${esc(c.label || `Camera ${i + 1}`)}</option>`).join('')}</select></label>
      ${cams.length && !cams[0].label ? '<p class="muted small">Camera names appear after you allow camera access once.</p>' : ''}
      <label class="check"><input type="checkbox" id="auto" ${st.autoCamera ? 'checked' : ''}> Start the camera automatically on the confirm screen (computer only)</label>
      <label>Default format<select id="df">${fmtOptions(st.defaultFormat)}</select></label>
    </section>
    <section class="panel">
      <h2>Locations</h2>
      ${locations().length ? `<p class="muted small">Rename a location to move everything in it. Clear the name to remove it from those items.</p>
        <ul class="loclist">${locations().map((l) => `<li><span class="lbl">${icon('pin')}${esc(l)} <span class="muted">· ${lib.all().filter((a) => (a.location || '').trim() === l).length}</span></span>
          <button class="btn small ghost" data-rename="${esc(l)}">Rename</button></li>`).join('')}</ul>`
        : '<p class="muted small">No locations yet. Set one on the Add screen (it sticks while you scan a whole shelf) or when editing an item.</p>'}
    </section>
    <section class="panel">
      <h2>Backup</h2>
      <p class="muted">${lib.all().length} items.</p>
      <button id="exp" class="btn">Download library.json</button>
    </section>
    <p class="muted small">AART ${esc(VERSION)} · <a href="https://github.com/MrRobotto512/aart/blob/main/FRIENDS.md" target="_blank" rel="noopener">Getting started</a> · <a href="https://github.com/MrRobotto512/aart/releases" target="_blank" rel="noopener">What’s new</a></p>`;
  const saveField = (id, key) => $(id).addEventListener('change', (e) => settings.set({ [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value.trim() }));
  saveField('#gm', 'geminiModel');
  KEY_DEFS.forEach(wireKeyCard);
  if (location.hash.includes('keys') || sessionStorage.getItem('aart.focusKeys')) {
    sessionStorage.removeItem('aart.focusKeys');
    $('#keys').scrollIntoView({ block: 'start' });
  }
  $$('[data-rename]').forEach((b) => b.addEventListener('click', async () => {
    const from = b.dataset.rename;
    const to = prompt(`Rename “${from}” to:`, from);
    if (to === null || to.trim() === from) return;
    const items = lib.all().filter((a) => (a.location || '').trim() === from);
    for (const a of items) await lib.save({ ...a, location: to.trim() });
    if (stickyLocation() === from) setStickyLocation(to);
    toast(to.trim() ? `Moved ${items.length} to “${to.trim()}”` : `Cleared the location from ${items.length}`, 'ok');
    renderSettings();
  }));
  saveField('#cam', 'cameraId'); saveField('#auto', 'autoCamera'); saveField('#df', 'defaultFormat');
  $('#clientId').addEventListener('change', async (e) => {
    settings.set({ clientId: e.target.value.trim() });
    await drive.prepare(settings.get().clientId).catch((err) => toast(err.message, 'err'));
  });
  $('#conn')?.addEventListener('click', connectDrive);
  $('#syncNow')?.addEventListener('click', () => lib.sync());
  $('#disc')?.addEventListener('click', () => { drive.disconnect(); lib.sync(); renderSettings(); });
  $('#exp').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lib.exportJson()], { type: 'application/json' }));
    a.download = `aart-library-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  });
}

// ---------- key setup ----------
const KEY_DEFS = [
  {
    id: 'gemini', field: 'geminiKey', title: 'Gemini key', why: 'Recognise albums from a photo of the cover.',
    url: 'https://aistudio.google.com/apikey', urlLabel: 'Get a Gemini key',
    steps: ['Tap <b>Get a Gemini key</b> and sign in with your Google account.', 'Tap <b>Create API key</b>, then copy it.', 'Come back here and tap <b>Paste</b>.'],
    check: (v) => gemini.checkKey(v, settings.get().geminiModel),
  },
  {
    id: 'discogs', field: 'discogsToken', title: 'Discogs token', why: 'Finds barcodes that MusicBrainz doesn’t know.',
    url: 'https://www.discogs.com/settings/developers', urlLabel: 'Get a Discogs token',
    steps: ['Tap <b>Get a Discogs token</b> (create a free Discogs account first if you need one).', 'Tap <b>Generate new token</b>, then copy it.', 'Come back here and tap <b>Paste</b>.'],
    check: (v) => lookup.discogsCheck(v),
  },
];

function keyCardHtml(d, value) {
  return `<div class="keycard" data-key="${d.id}">
    <div class="kc-head"><h3>${d.title}</h3><span class="kc-status ${value ? 'set' : ''}">${value ? 'Saved' : 'Not set'}</span></div>
    <p class="muted small">${d.why}</p>
    <ol class="kc-steps small">${d.steps.map((s) => `<li>${s}</li>`).join('')}</ol>
    <div class="inline">
      <a class="btn primary" href="${d.url}" target="_blank" rel="noopener">${d.urlLabel}${icon('external')}</a>
      <button class="btn kc-paste" type="button">Paste</button>
      ${value ? '<button class="btn ghost kc-test" type="button">Test</button><button class="btn ghost kc-clear" type="button">Remove</button>' : ''}
    </div>
    <input class="kc-input" type="password" placeholder="…or paste it here" autocomplete="off" value="${esc(value || '')}">
    <p class="kc-msg small muted"></p>
  </div>`;
}

function wireKeyCard(d) {
  const card = $(`.keycard[data-key="${d.id}"]`);
  const input = $('.kc-input', card);
  const msg = $('.kc-msg', card);
  const status = $('.kc-status', card);
  const show = (text, cls) => { msg.textContent = text; msg.className = `kc-msg small ${cls}`; };
  const apply = async (raw) => {
    const v = String(raw || '').trim().replace(/^["']|["']$/g, '');
    if (!v) { show('Nothing to paste — copy the key first.', 'err'); return; }
    input.value = v;
    show('Checking…', 'muted');
    const r = await d.check(v);
    if (r.ok) {
      settings.set({ [d.field]: v });
      status.textContent = 'Working'; status.className = 'kc-status ok';
      show(`${r.detail}. Saved${drive.isConnected() ? ' to your Drive' : ' on this device'}.`, 'ok');
      toast(`${d.title} saved`, 'ok');
    } else {
      status.textContent = 'Problem'; status.className = 'kc-status bad';
      show(r.detail, 'err');
    }
  };
  $('.kc-paste', card).addEventListener('click', async () => {
    try { await apply(await navigator.clipboard.readText()); }
    catch { input.focus(); show('Your browser blocked Paste. Long-press the box below and choose Paste.', 'err'); }
  });
  input.addEventListener('change', () => apply(input.value));
  $('.kc-test', card)?.addEventListener('click', () => apply(settings.get()[d.field]));
  $('.kc-clear', card)?.addEventListener('click', () => { settings.set({ [d.field]: '' }); renderSettings(); });
}

function missingKeys() {
  const st = settings.get();
  return KEY_DEFS.filter((d) => !st[d.field]);
}

// ---------- camera dialog ----------
function openCamera(mode) {
  const dlg = $('#camDialog');
  const video = $('video', dlg);
  const sel = $('#camSelect');
  const shot = $('#camShot');
  $('#camTitle').textContent = mode === 'scan' ? 'Scan a barcode' : 'Photograph the cover';
  $('#camHint').textContent = mode === 'scan' ? 'Hold the barcode steady inside the frame.' : 'Fill the frame with the cover, avoid glare.';
  shot.hidden = mode === 'scan';
  dlg.classList.toggle('scan', mode === 'scan');
  return new Promise((resolve) => {
    let stop = null; let stopScan = null; let done = false;
    const finish = (val) => {
      if (done) return; done = true;
      stopScan?.(); stop?.();
      dlg.close();
      shot.onclick = sel.onchange = dlg.onclose = null;
      resolve(val);
    };
    const start = async () => {
      stopScan?.(); stop?.();
      try {
        stop = await scanner.startCamera(video, { deviceId: sel.value || settings.get().cameraId, highRes: mode !== 'scan' });
        if (mode === 'scan') stopScan = scanner.scanVideo(video, (code) => { navigator.vibrate?.(60); finish(code); });
        const cams = await scanner.listCameras();
        if (cams.length > 1 && sel.options.length !== cams.length) {
          sel.innerHTML = cams.map((c, i) => `<option value="${esc(c.deviceId)}">${esc(c.label || `Camera ${i + 1}`)}</option>`).join('');
          const cur = stop && video.srcObject?.getVideoTracks()[0]?.getSettings().deviceId;
          if (cur) sel.value = cur;
        }
        sel.hidden = cams.length < 2;
      } catch (e) {
        toast(e.name === 'NotAllowedError' ? 'Camera access was blocked — allow it in your browser settings' : e.message, 'err');
        finish(null);
      }
    };
    sel.onchange = () => { settings.set({ cameraId: sel.value }, { share: false }); start(); };
    shot.onclick = async () => finish(await scanner.captureFrame(video));
    dlg.onclose = () => finish(null);
    dlg.showModal();
    start();
  });
}
$('#camClose').addEventListener('click', () => $('#camDialog').close());

// ---------- boot ----------
async function boot() {
  await lib.load();
  const saved = await kv.get('bulk');
  if (saved) bulk = { ...bulk, ...saved, rows: saved.rows.map((r) => (r.status === 'working' ? { ...r, status: 'queued' } : r)) };
  lib.onChange(renderSync);
  renderSync(lib.getState());
  window.addEventListener('hashchange', route);
  route();

  // Hardware scanner: scans go to the bulk list on the bulk page, otherwise straight to lookup.
  scanner.listenForScanner((code) => {
    if (location.hash === '#/bulk') { const n = addBulkCodes(code); toast(n ? `Queued ${code}` : `${code} is already in the list`); renderBulk(); }
    else if (location.hash === '#/confirm') toast('Save or cancel this album before scanning the next one');
    else lookupBarcode(code);
  });

  const clientId = settings.get().clientId;
  if (clientId) await drive.prepare(clientId).catch((e) => console.warn(e));
  if (drive.isConnected()) {
    // Older installs didn't record the account; note it now.
    if (!(await lib.account())) await drive.whoami().then((me) => lib.useAccount(me.emailAddress)).catch(() => {});
    settings.pullShared().catch(() => {});
    lib.sync();
  }
  else lib.sync(); // sets the right status
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && drive.isConnected()) { settings.pullShared().catch(() => {}); lib.sync(); } });
  window.addEventListener('online', () => lib.sync());

  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}

boot();

// Metadata lookups. Music: MusicBrainz (+ Cover Art Archive) first, Discogs as fallback.
// Films (DVD / Blu-ray): Wikipedia, which needs no key and has posters.
// Every lookup returns "candidates" in one shared shape.

const MB = 'https://musicbrainz.org/ws/2';
const DISCOGS = 'https://api.discogs.com';

// MusicBrainz allows about one request per second.
let mbChain = Promise.resolve();
let mbLast = 0;
function mbFetch(url) {
  const run = mbChain.then(async () => {
    const wait = Math.max(0, mbLast + 1100 - Date.now());
    if (wait) await new Promise((r) => setTimeout(r, wait));
    mbLast = Date.now();
    let res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (res.status === 503) { // rate limited: wait and retry once
      await new Promise((r) => setTimeout(r, 2500));
      mbLast = Date.now();
      res = await fetch(url, { headers: { Accept: 'application/json' } });
    }
    if (!res.ok) throw new Error(`MusicBrainz error ${res.status}`);
    return res.json();
  });
  mbChain = run.catch(() => {});
  return run;
}

export const FORMATS = ['Vinyl', 'CD', 'Cassette', 'DVD', 'Blu-ray', '4K Blu-ray'];
export const isVideo = (format) => format === 'DVD' || format === 'Blu-ray' || format === '4K Blu-ray';

export function guessFormat(text) {
  const t = String(text || '').toLowerCase();
  if (/\b4k\b|uhd|ultra hd/.test(t)) return '4K Blu-ray';
  if (/blu-?ray|\bbd\b/.test(t)) return 'Blu-ray';
  if (/\bdvd/.test(t)) return 'DVD';
  if (/vinyl|\blp\b|12"|7"|10"/.test(t)) return 'Vinyl';
  if (/cassette|\bcass\b|\bmc\b/.test(t)) return 'Cassette';
  if (/\bcd\b|compact disc|sacd|hdcd/.test(t)) return 'CD';
  return '';
}

function mbCandidate(r) {
  const artist = (r['artist-credit'] || []).map((c) => (c.name || c.artist?.name || '') + (c.joinphrase || '')).join('').trim();
  const media = r.media || [];
  const formatRaw = media.map((m) => m.format).filter(Boolean);
  const fmtSummary = summarizeFormats(formatRaw, media.length);
  const li = r['label-info'] || [];
  return {
    source: 'musicbrainz',
    mbid: r.id,
    releaseGroupId: r['release-group']?.id || null,
    artist,
    title: r.title,
    year: (r.date || '').slice(0, 4),
    country: r.country || '',
    label: li.map((l) => l.label?.name).filter(Boolean)[0] || '',
    catno: li.map((l) => l['catalog-number']).filter(Boolean)[0] || '',
    barcode: r.barcode || '',
    formatText: fmtSummary,
    format: guessFormat(formatRaw.join(' ')),
    tracks: r['track-count'] || media.reduce((n, m) => n + (m['track-count'] || 0), 0) || null,
    note: [r.status && r.status !== 'Official' ? r.status : '', r.disambiguation].filter(Boolean).join(' · '),
    official: r.status === 'Official' ? 1 : 0,
    coverUrl: `https://coverartarchive.org/release/${r.id}/front-500`,
    coverFallbackUrl: r['release-group']?.id ? `https://coverartarchive.org/release-group/${r['release-group'].id}/front-500` : null,
    score: r.score ?? null,
  };
}

function summarizeFormats(list, count) {
  if (!list.length) return '';
  const uniq = [...new Set(list)];
  return (count > 1 ? `${count}× ` : '') + uniq.join(' + ');
}

const luceneEscape = (s) => String(s).replace(/([+\-!(){}[\]^"~*?:\\/]|&&|\|\|)/g, '\\$1');

export async function mbByBarcode(code) {
  const variants = barcodeVariants(code);
  const query = variants.map((v) => `barcode:${v}`).join(' OR ');
  const data = await mbFetch(`${MB}/release/?query=${encodeURIComponent(query)}&fmt=json&limit=25`);
  // The search is fuzzy; keep only releases whose barcode really matches.
  const wanted = new Set(variants);
  return (data.releases || []).filter((r) => wanted.has(String(r.barcode || '').replace(/\D/g, ''))).map(mbCandidate);
}

export async function mbSearch({ artist, title, format }) {
  const parts = [];
  if (title) parts.push(`release:(${luceneEscape(title)})`);
  if (artist) parts.push(`artist:(${luceneEscape(artist)})`);
  if (format === 'Vinyl') parts.push('format:("12\\" Vinyl" OR Vinyl OR "7\\" Vinyl" OR "10\\" Vinyl")');
  if (format === 'CD') parts.push('format:CD');
  if (format === 'Cassette') parts.push('format:Cassette');
  if (format === 'DVD') parts.push('format:"DVD-Video"');
  if (format === 'Blu-ray' || format === '4K Blu-ray') parts.push('format:Blu-ray');
  if (!parts.length) return [];
  const data = await mbFetch(`${MB}/release/?query=${encodeURIComponent(parts.join(' AND '))}&fmt=json&limit=20`);
  return (data.releases || []).map(mbCandidate);
}

function barcodeVariants(code) {
  const d = String(code).replace(/\D/g, '');
  const out = new Set([d]);
  if (d.length === 12) out.add('0' + d);
  if (d.length === 13 && d.startsWith('0')) out.add(d.slice(1));
  return [...out];
}

// --- Discogs ---
function discogsCandidate(r) {
  const [artist, ...rest] = String(r.title || '').split(' - ');
  const formats = r.format || [];
  return {
    source: 'discogs',
    discogsId: r.id,
    artist: rest.length ? artist.replace(/\s*\(\d+\)$/, '') : '',
    title: rest.length ? rest.join(' - ') : r.title,
    year: r.year ? String(r.year) : '',
    country: r.country || '',
    label: (r.label || [])[0] || '',
    catno: r.catno && r.catno !== 'none' ? r.catno : '',
    barcode: (r.barcode || []).find((b) => /^\d[\d\s]{7,}$/.test(b))?.replace(/\s/g, '') || '',
    formatText: formats.join(', '),
    format: guessFormat(formats.join(' ')),
    tracks: null,
    note: '',
    official: 1,
    coverUrl: r.cover_image && !/spacer\.gif/.test(r.cover_image) ? r.cover_image : null,
    coverFallbackUrl: r.thumb || null,
  };
}

async function discogsFetch(path, token) {
  const sep = path.includes('?') ? '&' : '?';
  const res = await fetch(`${DISCOGS}${path}${sep}token=${encodeURIComponent(token)}`);
  if (res.status === 401) throw new Error('Discogs token was rejected — check it in Settings');
  if (!res.ok) throw new Error(`Discogs error ${res.status}`);
  return res.json();
}

// --- Extra details, fetched on demand: tracklists, running times, market value ---
const clock = (sec) => (sec ? `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}` : '');
const toSec = (dur) => { const p = String(dur || '').split(':').map(Number); return p.some(isNaN) || !dur ? 0 : p.reduce((t, n) => t * 60 + n, 0); };

// Tracklist from a MusicBrainz release. Returns { tracks: [{ side, n, title, len }], runtime (minutes) }.
export async function mbTracks(mbid) {
  const r = await mbFetch(`${MB}/release/${encodeURIComponent(mbid)}?inc=recordings&fmt=json`);
  const media = r.media || [];
  let total = 0;
  const tracks = media.flatMap((m, i) => (m.tracks || []).map((t) => {
    total += (t.length || 0) / 1000;
    return { side: media.length > 1 ? `${m.format || 'Disc'} ${m.position || i + 1}` : '', n: t.number || String(t.position), title: t.title, len: clock((t.length || 0) / 1000) };
  }));
  return { tracks, runtime: total ? Math.round(total / 60) : null };
}

// Tracklist from a Discogs release (a token is optional here).
export async function discogsTracks(id, token) {
  const res = await fetch(`${DISCOGS}/releases/${encodeURIComponent(id)}${token ? `?token=${encodeURIComponent(token)}` : ''}`);
  if (!res.ok) throw new Error(`Discogs error ${res.status}`);
  const r = await res.json();
  let total = 0;
  let side = '';
  const tracks = [];
  for (const t of r.tracklist || []) {
    if (t.type_ === 'heading') { side = t.title; continue; }
    if (t.type_ !== 'track') continue;
    total += toSec(t.duration);
    tracks.push({ side, n: t.position || '', title: t.title, len: t.duration || '' });
  }
  return { tracks, runtime: total ? Math.round(total / 60) : null };
}

// A film's running time from Wikidata (property P2047), via its Wikipedia article.
export async function filmRuntime(wikiTitle) {
  const u = 'https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&prop=pageprops&ppprop=wikibase_item&redirects=1'
    + `&titles=${encodeURIComponent(wikiTitle)}`;
  const page = Object.values((await (await fetch(u)).json()).query?.pages || {})[0];
  const q = page?.pageprops?.wikibase_item;
  if (!q) return { runtime: null };
  const w = await (await fetch(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&origin=*&props=claims&ids=${q}`)).json();
  const v = w.entities?.[q]?.claims?.P2047?.[0]?.mainsnak?.datavalue?.value;
  if (!v) return { runtime: null };
  const n = Math.abs(parseFloat(v.amount));
  const minutes = /Q11574$/.test(v.unit) ? n / 60 : /Q25235$/.test(v.unit) ? n * 60 : n; // seconds, hours, else minutes
  return { runtime: Math.round(minutes) || null };
}

// What copies sell for: the lowest current Discogs Marketplace listing (in the token owner's currency).
export async function discogsValue(id, token) {
  const s = await discogsFetch(`/marketplace/stats/${encodeURIComponent(id)}`, token);
  return { amount: s.lowest_price?.value ?? null, currency: s.lowest_price?.currency || '', forSale: s.num_for_sale || 0, at: new Date().toISOString() };
}

// Key check: returns the Discogs username the token belongs to.
export async function discogsCheck(token) {
  try {
    const me = await discogsFetch('/oauth/identity', token);
    return { ok: true, detail: me.username ? `Signed in as ${me.username}` : 'Token works' };
  } catch (e) {
    return { ok: false, detail: e.message };
  }
}

export async function discogsByBarcode(code, token) {
  if (!token) return [];
  const data = await discogsFetch(`/database/search?type=release&per_page=15&barcode=${encodeURIComponent(code)}`, token);
  return (data.results || []).map(discogsCandidate);
}

export async function discogsSearch({ artist, title, format }, token) {
  if (!token) return [];
  const p = new URLSearchParams({ type: 'release', per_page: '20' });
  if (artist) p.set('artist', artist);
  if (title) p.set('release_title', title);
  if (format) p.set('format', format === '4K Blu-ray' ? 'Blu-ray' : format);
  const data = await discogsFetch(`/database/search?${p}`, token);
  return (data.results || []).map(discogsCandidate);
}

// --- combined lookups ---
export async function byBarcode(code, { discogsToken } = {}) {
  const errors = [];
  let list = [];
  try { list = await mbByBarcode(code); } catch (e) { errors.push(e.message); }
  if (!list.length && discogsToken) {
    try { list = await discogsByBarcode(code, discogsToken); } catch (e) { errors.push(e.message); }
  }
  list.forEach((c) => { if (!c.barcode) c.barcode = String(code).replace(/\D/g, ''); });
  // Bootlegs sometimes reuse a real barcode: put the most common album, official releases first.
  const key = (c) => `${c.artist}|${c.title}`.toLowerCase();
  const freq = {};
  list.forEach((c) => { freq[key(c)] = (freq[key(c)] || 0) + 1; });
  list = list.map((c, i) => ({ c, i })).sort((a, b) =>
    (b.c.official - a.c.official) || (freq[key(b.c)] - freq[key(a.c)]) || a.i - b.i).map((x) => x.c);
  return { candidates: list, errors };
}

// --- Films via Wikipedia (no key; CORS allowed with origin=*) ---
function wikiCandidate(p, format) {
  const desc = p.description || '';
  const year = (desc.match(/\b(19|20)\d{2}\b/) || [''])[0];
  const by = (desc.match(/\bby\s+(.+)$/i) || [, ''])[1];
  return {
    source: 'wikipedia',
    wikiTitle: p.title,
    artist: by,
    title: p.title.replace(/\s*\((?:\d{4}\s+)?(?:[\w\s-]+\s)?film\)$/i, '').replace(/\s*\(TV series\)$/i, ''),
    year, country: '', label: '', catno: '', barcode: '',
    formatText: format || '', format: format || '',
    tracks: null, note: desc, official: 1,
    coverUrl: p.thumbnail?.source || null, coverFallbackUrl: null,
  };
}

export async function filmSearch({ title, artist, format }) {
  if (!title) return [];
  const q = `${title} ${artist || ''} film`.trim();
  const url = 'https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search'
    + `&gsrsearch=${encodeURIComponent(q)}&gsrlimit=10&prop=pageimages|description&piprop=thumbnail&pithumbsize=600&pilicense=any`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Wikipedia error ${res.status}`);
  const pages = Object.values((await res.json()).query?.pages || {}).sort((a, b) => a.index - b.index);
  // Keep actual works (a year in the description, or a "(film)" style title), not lists or people.
  const filmish = pages.filter((p) => !/\bborn\b|\(\d{4}\s*[–-]\s*\d{4}\)|\b(?:actor|actress|producer|screenwriter|filmmaker|company)\b/i.test(p.description || '') && /film|movie|television|tv series|miniseries|concert|documentary|anime/i.test(p.description || '')
    && (/\b(19|20)\d{2}\b/.test(p.description || '') || /\((?:[^)]*\s)?(?:film|TV series|miniseries)\)$/i.test(p.title)));
  return filmish.map((p) => wikiCandidate(p, format));
}

export async function search(query, { discogsToken } = {}) {
  const errors = [];
  let list = [];
  if (isVideo(query.format)) {
    try { list = await filmSearch(query); } catch (e) { errors.push(e.message); }
    if (discogsToken) { // concert films and music DVDs live on Discogs
      try { list = list.concat((await discogsSearch(query, discogsToken)).slice(0, 6)); } catch (e) { errors.push(e.message); }
    }
    return { candidates: list, errors };
  }
  try { list = await mbSearch(query); } catch (e) { errors.push(e.message); }
  if (discogsToken) {
    try {
      const d = await discogsSearch(query, discogsToken);
      list = list.concat(d.slice(0, list.length ? 8 : 20));
    } catch (e) { errors.push(e.message); }
  }
  return { candidates: list, errors };
}

// Download artwork as a Blob (null if unavailable or blocked).
export async function fetchCover(candidate) {
  for (const url of [candidate.coverUrl, candidate.coverFallbackUrl]) {
    if (!url) continue;
    try {
      const res = await fetch(url);
      if (res.ok) {
        const blob = await res.blob();
        if (blob.type.startsWith('image/')) return blob;
      }
    } catch { /* try next */ }
  }
  return null;
}

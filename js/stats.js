// Stats page: totals, breakdowns, what's lent out, copies you own twice, and what it's worth.
import * as lib from './library.js';
import * as lookup from './lookup.js';
import * as settings from './settings.js';
import { icon } from './icons.js';
import { shareLibrary } from './share.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const money = (amount, currency) => {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'USD', maximumFractionDigits: amount >= 100 ? 0 : 2 }).format(amount); }
  catch { return `${amount} ${currency}`; }
};

// "The Dark Side Of The Moon (2011 Remaster)" and "Dark Side of the Moon" are the same album.
const norm = (s) => String(s || '').toLowerCase().replace(/[([].*?[)\]]/g, '').replace(/^the\s+/, '').replace(/&/g, 'and').replace(/[^\p{L}\p{N}]+/gu, '');
export function duplicateGroups(list = lib.all()) {
  const groups = new Map();
  for (const a of list) {
    const k = `${norm(a.artist)}|${norm(a.title)}`;
    if (!norm(a.title)) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(a);
  }
  return [...groups.values()].filter((g) => g.length > 1).sort((x, y) => y.length - x.length || x[0].title.localeCompare(y[0].title));
}

const daysSince = (iso) => Math.max(0, Math.floor((Date.now() - new Date(iso)) / 864e5));
export const lentFor = (iso) => { const d = daysSince(iso); return d === 0 ? 'today' : d === 1 ? '1 day' : d < 60 ? `${d} days` : `${Math.round(d / 30)} months`; };

function countBy(list, fn) {
  const m = new Map();
  for (const a of list) { const k = fn(a); if (k) m.set(k, (m.get(k) || 0) + 1); }
  return [...m.entries()].sort((x, y) => y[1] - x[1]);
}

// A single-series horizontal bar list: name, bar, count. Bars are relative to the largest.
function bars(rows, { limit = 10, link } = {}) {
  if (!rows.length) return '<p class="muted small">Nothing yet.</p>';
  const max = rows[0][1];
  const shown = rows.slice(0, limit);
  const rest = rows.slice(limit).reduce((t, r) => t + r[1], 0);
  if (rest) shown.push([`${rows.length - limit} more`, rest, true]);
  return `<ul class="bars">${shown.map(([k, n, other]) => `<li title="${esc(k)}: ${n}">
      <span class="bk">${link && !other ? `<a href="#/" data-${link}="${esc(k)}">${esc(k)}</a>` : esc(k)}</span>
      <span class="bt"><span class="bf${other ? ' other' : ''}" style="width:${Math.max(2, Math.round((n / max) * 100))}%"></span></span>
      <span class="bn">${n}</span></li>`).join('')}</ul>`;
}

let valueRun = null; // the "update values" loop, so leaving the page stops it

export function renderStats(view, ui) {
  const { badge, toast, onLeave, filterLibrary } = ui;
  const all = lib.all();
  const lent = all.filter((a) => a.loan).sort((x, y) => (x.loan.since || '').localeCompare(y.loan.since || ''));
  const dupes = duplicateGroups(all);
  const priced = all.filter((a) => a.value?.amount);
  const byCur = countBy(priced, (a) => a.value.currency).map(([c]) => [c, priced.filter((a) => a.value.currency === c).reduce((t, a) => t + a.value.amount, 0)]);
  const token = settings.get().discogsToken;
  const valuable = all.filter((a) => a.discogsId || a.barcode);
  const people = countBy(all, (a) => (a.artist || '').trim());
  const decades = countBy(all, (a) => (/^\d{4}/.test(a.year || '') ? `${a.year.slice(0, 3)}0s` : '')).sort((x, y) => x[0].localeCompare(y[0]));
  const decadeMax = Math.max(0, ...decades.map((d) => d[1]));
  const formats = lookup.FORMATS.map((f) => [f, all.filter((a) => a.format === f).length]).filter((r) => r[1]);

  if (!all.length) {
    view.innerHTML = `<h1>Stats</h1><div class="empty"><h2>Nothing to count yet</h2><p>Add a few things and this page fills in.</p><a class="btn primary" href="#/add">Add something</a></div>`;
    return;
  }

  view.innerHTML = `
    <div class="page-head"><h1>Stats</h1>
      <button id="shareBtn" class="btn">${icon('share')}Share my collection</button></div>
    <div class="tiles">
      <div class="tile"><b>${all.length}</b><span>items</span></div>
      <div class="tile"><b>${people.length}</b><span>artists &amp; directors</span></div>
      <div class="tile"><b>${lent.length}</b><span>lent out</span></div>
      <div class="tile"><b>${byCur.length ? byCur.map(([c, t]) => money(t, c)).join(' + ') : '—'}</b><span>${priced.length ? `value of ${priced.length} priced` : 'value not checked'}</span></div>
    </div>

    <div class="stat-cols">
      <section class="panel"><h2>Formats</h2>${bars(formats, { link: 'fmt' })}</section>
      <section class="panel"><h2>Most collected</h2>${bars(people.filter((p) => p[1] > 1), { limit: 8, link: 'q' })}</section>
      <section class="panel"><h2>By decade</h2>${decades.length ? `<div class="cols" role="list">${decades.map(([d, n]) => `<div class="col" role="listitem" title="${d}: ${n}">
          <span class="cn">${n}</span><span class="cb" style="height:${Math.max(3, Math.round((n / decadeMax) * 100))}%"></span><span class="cl">${d.slice(2)}</span></div>`).join('')}</div>` : '<p class="muted small">Add years to see this.</p>'}</section>
      <section class="panel"><h2>Where it lives</h2>${bars(countBy(all, (a) => (a.location || '').trim() || 'No location'), { limit: 8 })}</section>
    </div>

    <section class="panel" id="lent">
      <h2>${icon('lend')} Lent out <span class="muted small">· ${lent.length}</span></h2>
      ${lent.length ? `<ul class="rowlist">${lent.map((a) => `<li>
          <a href="#/album/${esc(a.id)}"><b>${esc(a.title)}</b> <span class="muted">${esc(a.artist)}</span></a>
          <span class="muted small">${esc(a.loan.to)} · ${lentFor(a.loan.since)}</span>
          <button class="btn small" data-return="${esc(a.id)}">Returned</button></li>`).join('')}</ul>`
        : '<p class="muted small">Nothing is lent out. Open an item and tap <b>Lend</b> to keep track.</p>'}
    </section>

    <section class="panel" id="dupes">
      <h2>${icon('copies')} Owned more than once <span class="muted small">· ${dupes.length}</span></h2>
      ${dupes.length ? `<p class="muted small">Same title and artist, in any format. Fine if you meant it.</p><ul class="rowlist dupes">${dupes.map((g) => `<li>
          <div><b>${esc(g[0].title)}</b> <span class="muted">${esc(g[0].artist)}</span> <span class="muted small">×${g.length}</span></div>
          <div class="copies">${g.map((a) => `<a href="#/album/${esc(a.id)}">${badge(a.format)} ${esc(a.pressing || a.year || 'Open')}${a.location ? ` · ${esc(a.location)}` : ''}</a>`).join('')}</div></li>`).join('')}</ul>`
        : '<p class="muted small">No doubles. Every title appears once.</p>'}
    </section>

    <section class="panel" id="value">
      <h2>${icon('tag')} Value</h2>
      <p class="muted small">The cheapest copy for sale on the Discogs Marketplace right now: a rough guide, not an appraisal.</p>
      ${priced.length ? `<ul class="rowlist">${[...priced].sort((x, y) => y.value.amount - x.value.amount).slice(0, 8).map((a) => `<li>
          <a href="#/album/${esc(a.id)}"><b>${esc(a.title)}</b> <span class="muted">${esc(a.artist)}</span></a>
          <span class="price">${money(a.value.amount, a.value.currency)}</span></li>`).join('')}</ul>` : ''}
      ${token ? `<div class="inline"><button id="valUpdate" class="btn primary">Update values (${valuable.length})</button><span id="valMsg" class="muted small"></span></div>
        <p class="hint">Checks items with a Discogs link or a barcode, about one a second.</p>`
        : '<p class="muted small">Needs your free Discogs token. <a href="#/settings/keys">Add it in Settings</a>.</p>'}
    </section>`;

  $$('[data-fmt]').forEach((a) => a.addEventListener('click', () => filterLibrary({ format: a.dataset.fmt })));
  $$('[data-q]').forEach((a) => a.addEventListener('click', () => filterLibrary({ q: a.dataset.q })));
  $$('[data-return]').forEach((b) => b.addEventListener('click', async () => {
    const a = lib.get(b.dataset.return);
    if (a) { const { loan, ...rest } = a; await lib.save(rest); toast(`${a.title} is back`, 'ok'); }
    renderStats(view, ui);
  }));
  $('#shareBtn').addEventListener('click', () => shareDialog(ui));

  $('#valUpdate')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    const run = { stop: false };
    valueRun = run;
    const list = lib.all().filter((a) => a.discogsId || a.barcode);
    let done = 0; let found = 0;
    for (const a0 of list) {
      if (run.stop) return;
      $('#valMsg').textContent = `${done} of ${list.length}…`;
      try {
        let a = lib.get(a0.id);
        if (!a) continue;
        if (!a.discogsId) {
          const hits = await lookup.discogsByBarcode(a.barcode, token);
          const hit = hits.find((h) => h.format === a.format) || hits[0];
          await new Promise((r) => setTimeout(r, 1100));
          if (!hit) { done++; continue; }
          a = { ...a, discogsId: hit.discogsId };
        }
        const value = await lookup.discogsValue(a.discogsId, token);
        await lib.save({ ...lib.get(a.id), discogsId: a.discogsId, value });
        if (value.amount) found++;
      } catch (err) {
        if (/rejected/.test(err.message)) { toast(err.message, 'err'); break; }
      }
      done++;
      await new Promise((r) => setTimeout(r, 1100)); // Discogs allows 60 requests a minute
    }
    if (run.stop) return;
    toast(`Checked ${done} · ${found} have copies for sale`, 'ok');
    renderStats(view, ui);
  });
  onLeave(() => { if (valueRun) valueRun.stop = true; });
}

function shareDialog({ toast }) {
  const dlg = document.createElement('dialog');
  dlg.className = 'sheet';
  dlg.innerHTML = `<form method="dialog" class="stack">
      <h2>Share your collection</h2>
      <p class="muted small">Makes a single web page with your covers and list, which friends can open and search. Send it by message or email, or drop it in a shared Drive folder. It's a snapshot: make a new one after adding things.</p>
      <label>Your name<input name="name" value="${esc(localStorage.getItem('aart.shareName') || '')}" placeholder="e.g. Sam" autocomplete="given-name"></label>
      <label class="check"><input type="checkbox" name="ratings" checked> Show my ratings and favourites</label>
      <label class="check"><input type="checkbox" name="locations"> Show where things are kept</label>
      <p class="share-msg muted small"></p>
      <div class="actions"><button value="cancel" class="btn ghost" formnovalidate>Cancel</button><button value="go" class="btn primary">${icon('share')}Create page</button></div>
    </form>`;
  document.body.appendChild(dlg);
  const form = $('form', dlg);
  form.addEventListener('submit', async (e) => {
    if (e.submitter?.value !== 'go') return;
    e.preventDefault();
    const name = form.name.value.trim();
    localStorage.setItem('aart.shareName', name);
    const btn = e.submitter;
    btn.disabled = true;
    try {
      await shareLibrary({ name, ratings: form.ratings.checked, locations: form.locations.checked }, (msg) => { $('.share-msg', dlg).textContent = msg; });
      dlg.close();
    } catch (err) {
      if (err.name !== 'AbortError') toast(err.message, 'err');
      btn.disabled = false;
    }
  });
  dlg.addEventListener('close', () => dlg.remove());
  dlg.showModal();
}

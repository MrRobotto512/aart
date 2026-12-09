// 3D shelf: a cover-flow of real-looking cases (jewel case, sleeve, tape, keep case).
// Only a window of cases around the current one is in the DOM, so it stays fast with 1000+ items.
import * as lib from './library.js';
import { icon } from './icons.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const WINDOW = 8;

// Case sizes in px at full scale (roughly real proportions, normalised so they sit well together).
const SHAPES = {
  Vinyl: { w: 250, h: 250, d: 5, cls: 'vinyl' },
  CD: { w: 226, h: 200, d: 14, cls: 'cd' },
  Cassette: { w: 128, h: 200, d: 30, cls: 'cass' },
  DVD: { w: 176, h: 248, d: 20, cls: 'dvd' },
  'Blu-ray': { w: 184, h: 232, d: 16, cls: 'bd' },
  '4K Blu-ray': { w: 184, h: 232, d: 16, cls: 'uhd' },
};
const DEFAULT_SHAPE = { w: 210, h: 210, d: 12, cls: 'other' };

let st = null; // { root, list, index, nodes: Map, flipped, scale, cleanup: [] }
let lastId = null;

function hue(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }

function caseHtml(a, shape, s) {
  const W = Math.round(shape.w * s), H = Math.round(shape.h * s), D = Math.max(3, Math.round(shape.d * s));
  const art = `<div class="art" style="--h:${hue(a.artist + a.title)}"><span class="ph">${esc(((a.artist || '?')[0] || '?') + ((a.title || '')[0] || ''))}</span><img alt="" draggable="false"></div>`;
  const spine = `<span>${esc(a.artist ? `${a.artist} — ${a.title}` : a.title)}</span>`;
  const band = shape.cls === 'bd' ? '<div class="band">Blu-ray Disc</div>' : shape.cls === 'uhd' ? '<div class="band">4K Ultra HD</div>' : shape.cls === 'dvd' ? '<div class="band">DVD</div>' : '';
  const details = [a.year, a.label, a.catno, a.country].filter(Boolean).map(esc).join(' · ');
  return `<div class="box" style="--w:${W}px;--h:${H}px;--d:${D}px">
      ${shape.cls === 'vinyl' ? '<div class="record"></div>' : ''}
      <div class="face front">${band}${shape.cls === 'cd' ? '<div class="hinge"></div>' : ''}${art}<div class="gloss"></div></div>
      <div class="face back"><div class="back-in">
        <div class="bt">${esc(a.title)}</div><div class="ba">${esc(a.artist || '')}</div>
        <div class="bdt">${esc(a.format || '')}${details ? ` · ${details}` : ''}</div>
        ${a.pressing ? `<div class="bdt">${esc(a.pressing)}</div>` : ''}
        ${a.notes ? `<div class="bn">${esc(a.notes)}</div>` : ''}
        ${a.location ? `<div class="bdt">${icon('pin')}${esc(a.location)}</div>` : ''}
        ${a.barcode ? `<div class="bc">${esc(a.barcode)}</div>` : ''}
      </div></div>
      <div class="face side l">${spine}</div>
      <div class="face side r">${spine}</div>
      <div class="face cap t"></div>
      <div class="face cap b"></div>
    </div>`;
}

async function loadArt(el, a) {
  const img = el.querySelector('.art img');
  const url = (a.cover && (await lib.imageUrl(a.cover).catch(() => null))) || a.coverRemote;
  if (!url) return;
  img.onload = () => img.classList.add('loaded');
  img.onerror = () => { if (a.coverRemote && img.src !== a.coverRemote) img.src = a.coverRemote; };
  img.src = url;
}

function makeNode(a) {
  const shape = SHAPES[a.format] || DEFAULT_SHAPE;
  const el = document.createElement('div');
  el.className = `case3d ${shape.cls}`;
  el.dataset.id = a.id;
  el.innerHTML = caseHtml(a, shape, st.scale);
  loadArt(el, a);
  return el;
}

function layout() {
  const { list, index, nodes, track, scale } = st;
  const lo = Math.max(0, index - WINDOW), hi = Math.min(list.length - 1, index + WINDOW);
  const keep = new Set();
  for (let k = lo; k <= hi; k++) {
    const a = list[k];
    keep.add(a.id);
    let el = nodes.get(a.id);
    if (!el && st.instant) {
      el = makeNode(a);
      nodes.set(a.id, el);
      track.appendChild(el);
    } else if (!el) {
      el = makeNode(a);
      nodes.set(a.id, el);
      // Start new cases at the edge they come in from, so they slide in rather than pop.
      el.style.transform = transformFor(k < index ? -WINDOW - 1 : WINDOW + 1, scale, false);
      el.style.transition = 'none';
      track.appendChild(el);
      el.getBoundingClientRect();
      el.style.transition = '';
    }
    const d = k - index;
    el.style.transform = transformFor(d, scale, d === 0 && st.flipped);
    el.style.zIndex = String(100 - Math.abs(d));
    el.classList.toggle('center', d === 0);
    el.classList.toggle('far', Math.abs(d) > WINDOW - 2);
  }
  st.instant = false;
  for (const [id, el] of nodes) if (!keep.has(id)) { el.remove(); nodes.delete(id); }

  const a = list[index];
  lastId = a?.id || null;
  const info = st.root.querySelector('.f3d-info');
  info.innerHTML = a ? `<div class="t">${esc(a.title)}</div><div class="a">${esc(a.artist || '')}</div>
    <div class="s">${esc([a.format, a.year].filter(Boolean).join(' · '))} <span class="muted">· ${index + 1} of ${list.length}</span></div>
    <div class="inline"><button class="btn small" data-flip>${icon('flip')}${st.flipped ? 'Show front' : 'Flip over'}</button><a class="btn small primary" href="#/album/${esc(a.id)}">Open</a></div>` : '';
  info.querySelector('[data-flip]')?.addEventListener('click', () => { st.flipped = !st.flipped; layout(); });
  const range = st.root.querySelector('.f3d-range');
  range.max = String(Math.max(0, list.length - 1));
  range.value = String(index);
}

function transformFor(d, s, flipped) {
  if (d === 0) return `translateZ(${Math.round(90 * s)}px) rotateY(${flipped ? 180 : 0}deg)`;
  const sign = Math.sign(d), n = Math.abs(d);
  const x = sign * (160 * s + (n - 1) * 64 * s);
  return `translateX(${Math.round(x)}px) translateZ(${Math.round(-40 * s)}px) rotateY(${-sign * 58}deg)`;
}

function goTo(i) {
  if (!st || !st.list.length) return;
  const next = Math.max(0, Math.min(st.list.length - 1, i));
  if (next === st.index) return;
  st.index = next;
  st.flipped = false;
  layout();
}

function build(container) {
  container.innerHTML = `
    <div class="f3d" tabindex="0" aria-label="3D shelf. Use the arrow keys to browse, Enter to open, Space to flip.">
      <div class="f3d-stage"><div class="f3d-track"></div></div>
      <div class="f3d-nav">
        <button class="btn small ghost" data-step="-1" aria-label="Previous">${icon('back')}</button>
        <input class="f3d-range" type="range" min="0" max="0" value="0" aria-label="Scroll through the shelf">
        <button class="btn small ghost" data-step="1" aria-label="Next">${icon('back', 'flip-x')}</button>
      </div>
      <div class="f3d-info"></div>
    </div>`;
  const root = container.firstElementChild;
  const stage = root.querySelector('.f3d-stage');
  const cleanup = [];
  const on = (el, ev, fn, opt) => { el.addEventListener(ev, fn, opt); cleanup.push(() => el.removeEventListener(ev, fn, opt)); };

  root.querySelectorAll('[data-step]').forEach((b) => on(b, 'click', () => goTo(st.index + +b.dataset.step)));
  on(root.querySelector('.f3d-range'), 'input', (e) => goTo(+e.target.value));

  // Click a side case to bring it forward; click the front one to flip it.
  let dragged = false;
  on(stage, 'click', (e) => {
    if (dragged) return;
    const el = e.target.closest('.case3d');
    if (!el) return;
    const i = st.list.findIndex((a) => a.id === el.dataset.id);
    if (i === st.index) { st.flipped = !st.flipped; layout(); } else goTo(i);
  });
  on(stage, 'dblclick', (e) => {
    const el = e.target.closest('.case3d.center');
    if (el) location.hash = `#/album/${el.dataset.id}`;
  });

  // Drag / swipe.
  let startX = null, startIndex = 0, pid = null;
  on(stage, 'pointerdown', (e) => { startX = e.clientX; startIndex = st.index; dragged = false; pid = e.pointerId; });
  on(stage, 'pointermove', (e) => {
    if (startX === null || e.pointerId !== pid) return;
    const dx = e.clientX - startX;
    if (Math.abs(dx) > 8 && !dragged) { dragged = true; stage.setPointerCapture(pid); }
    if (dragged) goTo(startIndex - Math.round(dx / (70 * st.scale)));
  });
  const end = () => { startX = null; setTimeout(() => { dragged = false; }, 0); };
  on(stage, 'pointerup', end);
  on(stage, 'pointercancel', end);

  // Wheel / trackpad.
  let acc = 0;
  on(stage, 'wheel', (e) => {
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    e.preventDefault();
    acc += delta;
    const steps = Math.trunc(acc / 60);
    if (steps) { acc -= steps * 60; goTo(st.index + steps); }
  }, { passive: false });

  on(window, 'keydown', (e) => {
    const t = document.activeElement;
    if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || (t.tagName === 'INPUT' && t.type !== 'range'))) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(st.index - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); goTo(st.index + 1); }
    else if (e.key === 'Home') goTo(0);
    else if (e.key === 'End') goTo(st.list.length - 1);
    else if (e.key === ' ' && t?.tagName !== 'BUTTON' && t?.tagName !== 'A') { e.preventDefault(); st.flipped = !st.flipped; layout(); }
    else if (e.key === 'Enter' && t?.tagName !== 'BUTTON' && t?.tagName !== 'A' && st.list[st.index]) location.hash = `#/album/${st.list[st.index].id}`;
  });

  const scale = container.clientWidth < 560 ? 0.64 : container.clientWidth < 900 ? 0.82 : 1;
  stage.style.setProperty('--s', scale);
  return { root, track: root.querySelector('.f3d-track'), nodes: new Map(), list: [], index: 0, flipped: false, scale, cleanup, container };
}

export function show(container, list) {
  if (!st || st.container !== container || !container.contains(st.root)) {
    hide();
    st = build(container);
  }
  const currentId = st.list[st.index]?.id || lastId;
  const changed = st.list.length !== list.length || st.list.some((a, i) => a !== list[i]);
  st.list = list;
  if (changed) {
    // Content may have changed (edits, sync): rebuild the visible cases.
    for (const el of st.nodes.values()) el.remove();
    st.nodes.clear();
    st.instant = true;
  }
  const i = currentId ? list.findIndex((a) => a.id === currentId) : -1;
  st.index = i >= 0 ? i : Math.min(st.index, Math.max(0, list.length - 1));
  st.root.querySelector('.f3d-stage').classList.toggle('empty', !list.length);
  if (!list.length) {
    st.root.querySelector('.f3d-info').innerHTML = '<p class="muted">Nothing matches your search.</p>';
    return;
  }
  layout();
}

export function hide() {
  if (!st) return;
  st.cleanup.forEach((fn) => fn());
  st = null;
}

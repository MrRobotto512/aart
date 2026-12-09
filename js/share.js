// "Share my collection": builds one self-contained, read-only web page of the library.
// Nothing is uploaded anywhere: the page is a file the person sends however they like.
import * as lib from './library.js';
import { resizeImage } from './scanner.js';

const blobToDataUrl = (b) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });

async function coverFor(a) {
  if (a.coverRemote) return a.coverRemote;
  if (!a.cover) return '';
  try { // a photo the person took: embed a small copy
    const url = await lib.imageUrl(a.cover);
    if (!url) return '';
    return await blobToDataUrl(await resizeImage(await (await fetch(url)).blob(), 240, 0.75));
  } catch { return ''; }
}

export async function shareLibrary({ name, ratings, locations }, progress = () => {}) {
  const all = lib.all();
  const items = [];
  for (const [i, a] of all.entries()) {
    if (i % 10 === 0) progress(`Preparing ${i} of ${all.length}…`);
    items.push({
      t: a.title, a: a.artist, f: a.format, y: a.year || '', e: a.pressing || '',
      c: await coverFor(a),
      ...(ratings ? { r: a.rating || 0, h: !!a.fav } : {}),
      ...(locations && a.location ? { l: a.location } : {}),
    });
  }
  const who = name ? `${name}’s` : 'My';
  const html = page(`${who} collection`, items);
  const date = new Date().toISOString().slice(0, 10);
  const file = new File([html], `${(name || 'my').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-collection-${date}.html`, { type: 'text/html' });
  progress('');
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: `${who} collection` });
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
}

// The page itself: data as JSON (with "<" escaped so it can't close the script tag), drawn with textContent.
function page(title, items) {
  const data = JSON.stringify({ title, made: new Date().toISOString(), items }).replace(/</g, '\\u003c');
  const safeTitle = title.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer"><title>${safeTitle}</title>
<style>
:root{--bg:#12100e;--bg2:#1b1815;--line:#352f27;--text:#f4eee4;--muted:#a69e90;--accent:#f2a33a;color-scheme:dark}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header{padding:28px 20px 8px;max-width:1200px;margin:0 auto}h1{font-size:30px;margin:0 0 4px;font-stretch:condensed;font-weight:800}
.sub{color:var(--muted);font-size:13px}.bar{display:flex;gap:8px;flex-wrap:wrap;padding:12px 20px;max-width:1200px;margin:0 auto;position:sticky;top:0;background:var(--bg);z-index:2}
input,select{font:inherit;color:var(--text);background:var(--bg2);border:1px solid var(--line);border-radius:8px;padding:10px 12px}input{flex:1 1 220px}
input:focus,select:focus{outline:2px solid var(--accent);outline-offset:-1px}::placeholder{color:#8d857a}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:20px 16px;padding:12px 20px 40px;max-width:1200px;margin:0 auto}
@media(max-width:600px){main{grid-template-columns:repeat(2,minmax(0,1fr))}}
.c{aspect-ratio:1;background:#262119;border-radius:4px;overflow:hidden;display:grid;place-items:center;color:#5b544b;font-weight:800;font-size:26px}
.c.tall{aspect-ratio:2/3}.c img{width:100%;height:100%;object-fit:cover;display:block}
.t{font-weight:650;font-size:14px;margin-top:8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.m{color:var(--muted);font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.f{display:inline-block;font-size:10px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;padding:1px 6px;border-radius:4px;background:rgba(242,163,58,.14);color:var(--accent);margin-right:6px}
.r{color:var(--accent)}footer{color:var(--muted);font-size:12px;text-align:center;padding:0 20px 30px}footer a{color:var(--accent)}
</style></head><body>
<header><h1 id="h"></h1><div class="sub" id="sub"></div></header>
<div class="bar"><input id="q" type="search" placeholder="Search title or artist" aria-label="Search"><select id="fmt" aria-label="Format"><option value="">All formats</option></select><select id="sort" aria-label="Sort"><option value="a">Artist</option><option value="t">Title</option><option value="y">Year</option></select></div>
<main id="list"></main>
<footer>Made with <a href="https://mrrobotto512.github.io/aart/">AART</a></footer>
<script type="application/json" id="data">${data}</script>
<script>
const D=JSON.parse(document.getElementById('data').textContent),V=['DVD','Blu-ray','4K Blu-ray'];
document.title=D.title;document.getElementById('h').textContent=D.title;
document.getElementById('sub').textContent=D.items.length+' items · '+new Date(D.made).toLocaleDateString();
const fmts=[...new Set(D.items.map(i=>i.f).filter(Boolean))],sel=document.getElementById('fmt');
fmts.forEach(f=>{const o=document.createElement('option');o.textContent=f;sel.appendChild(o)});
const k=s=>String(s||'').toLowerCase().replace(/^the\\s+/,'');
function el(t,c,x){const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
function draw(){const q=document.getElementById('q').value.toLowerCase().split(/\\s+/).filter(Boolean),f=sel.value,s=document.getElementById('sort').value;
let L=D.items.filter(i=>(!f||i.f===f)&&q.every(w=>(i.t+' '+i.a+' '+i.e).toLowerCase().includes(w)));
L.sort(s==='t'?(x,y)=>k(x.t).localeCompare(k(y.t)):s==='y'?(x,y)=>String(y.y).localeCompare(String(x.y)):(x,y)=>k(x.a).localeCompare(k(y.a))||String(x.y).localeCompare(String(y.y)));
const m=document.getElementById('list');m.replaceChildren();
for(const i of L){const d=el('div'),c=el('div','c'+(V.includes(i.f)?' tall':''));
if(i.c&&/^(https:|data:image\\/)/.test(i.c)){const im=el('img');im.loading='lazy';im.alt='';im.src=i.c;im.onerror=()=>{im.remove();c.textContent=(i.a||'?')[0]+(i.t||'')[0]};c.appendChild(im)}else c.textContent=(i.a||'?')[0]+(i.t||'')[0];
d.append(c,el('div','t',i.t),el('div','m',i.a));const x=el('div','m');x.append(el('span','f',i.f),document.createTextNode(i.y||''));
if(i.r)x.append(' ',el('span','r','★'.repeat(i.r)));if(i.h)x.append(' ',el('span','r','♥'));d.append(x);if(i.e)d.append(el('div','m',i.e));if(i.l)d.append(el('div','m',i.l));m.appendChild(d)}
if(!L.length)m.appendChild(el('p','sub','Nothing matches.'))}
['q','fmt','sort'].forEach(id=>document.getElementById(id).addEventListener('input',draw));draw();
</script></body></html>`;
}

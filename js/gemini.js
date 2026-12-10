// Identify a release (album or film) from a photo of its cover using the Gemini API.

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    kind: { type: 'STRING', enum: ['music', 'film'] },
    artist: { type: 'STRING', description: 'Music: main artist or band. Film: director (empty if unknown)' },
    title: { type: 'STRING', description: 'Album or film title' },
    year: { type: 'STRING', description: 'Release year if known, else empty' },
    format: { type: 'STRING', enum: ['Vinyl', 'CD', 'Cassette', 'DVD', 'Blu-ray', '4K Blu-ray', 'Unknown'] },
    label: { type: 'STRING', description: 'Record label or film studio if visible, else empty' },
    catalogNumber: { type: 'STRING', description: 'Catalog number if visible, else empty' },
    barcode: { type: 'STRING', description: 'Barcode digits if visible, else empty' },
    confidence: { type: 'STRING', enum: ['high', 'medium', 'low'] },
  },
  required: ['kind', 'artist', 'title', 'format', 'confidence'],
};

const PROMPT = `This is a photo of a physical media release: a vinyl record sleeve, a CD case or booklet, an audio cassette, a DVD case, a Blu-ray case or a 4K Ultra HD Blu-ray case.
Identify it. Read any text on the cover, spine or back. If text is stylised or missing, use your knowledge of album and film artwork to recognise it.
Return the title as officially written, without edition words like "4K Ultra HD" or "Steelbook". For music, artist = the performing artist. For films and TV, artist = the director.
Guess the format from the object: square 12" sleeve = Vinyl; jewel case or small digipak = CD; small plastic case with a folded card = Cassette;
a "4K Ultra HD", "4K UHD" or "Ultra HD Blu-ray" logo or banner anywhere (usually a black case with a black or silver band at the top) = 4K Blu-ray, even if a regular Blu-ray is also included;
otherwise a blue case, blue band or "Blu-ray" logo at the top = Blu-ray; a keep case with a "DVD" logo and no Blu-ray logo = DVD.
If you cannot tell, give your best guess and set confidence to low.`;

async function blobToBase64(blob) {
  const buf = await blob.arrayBuffer();
  let binary = '';
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

// Cheap key check: asks for the model's details, which costs no quota.
export async function checkKey(apiKey, model = 'gemini-flash-latest') {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}`, {
    headers: { 'x-goog-api-key': apiKey },
  });
  if (res.ok) return { ok: true, detail: (await res.json()).displayName || model };
  const err = await res.json().catch(() => ({}));
  const msg = err.error?.message || res.statusText;
  if (res.status === 400 || res.status === 401 || res.status === 403) return { ok: false, detail: `Key not accepted: ${msg}` };
  if (res.status === 404) return { ok: false, detail: `Model “${model}” not found — check the model name` };
  return { ok: false, detail: `Couldn't check right now (${res.status}). Try again in a minute.` };
}

export async function identify(blob, { apiKey, model }) {
  if (!apiKey) throw new Error('Add your Gemini API key in Settings to use cover recognition');
  const primary = model || 'gemini-flash-latest';
  // Busy (503) or rate-limited (429): wait and retry, then fall back to the lighter model.
  const attempts = [primary, primary, 'gemini-flash-lite-latest'];
  let lastErr;
  for (let i = 0; i < attempts.length; i++) {
    try {
      return await callModel(blob, apiKey, attempts[i]);
    } catch (e) {
      lastErr = e;
      if (!e.retryable) throw e;
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
  throw lastErr;
}

async function callModel(blob, apiKey, m) {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      contents: [{
        role: 'user',
        parts: [
          { inline_data: { mime_type: blob.type || 'image/jpeg', data: await blobToBase64(blob) } },
          { text: PROMPT },
        ],
      }],
      generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA, temperature: 0.1 },
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const e = new Error(`Gemini error ${res.status}: ${err.error?.message || res.statusText}`);
    e.retryable = res.status === 503 || res.status === 429 || res.status === 500;
    throw e;
  }
  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  try {
    const out = JSON.parse(text);
    if (out.format === 'Unknown') out.format = '';
    return out;
  } catch {
    throw new Error('Gemini returned an unreadable answer — try another photo');
  }
}

// Barcodes the free databases don't know (most films, new releases): ask Gemini to search Google for it.
// Google Search grounding can't be combined with a JSON schema, so the answer is parsed from text.
export async function identifyBarcode(code, { apiKey, model }) {
  if (!apiKey) return null;
  const prompt = `Search the web for the product with UPC/EAN barcode ${code}. It is a physical music or film release (vinyl, CD, cassette, DVD, Blu-ray or 4K Ultra HD Blu-ray).
Only answer from search results that mention this exact barcode number. If none do, set "found" to false; never guess.
Reply with only one JSON object and nothing else:
{"found": true or false, "kind": "music" or "film", "title": "official title without edition words like 4K Ultra HD, Steelbook or Collector's Edition", "artist": "music: performing artist; film: director", "year": "release year of the album or film", "format": "Vinyl" | "CD" | "Cassette" | "DVD" | "Blu-ray" | "4K Blu-ray", "label": "record label or film studio", "edition": "edition details, e.g. 4K Ultra HD + Blu-ray + Digital"}`;
  // Web search has its own small free allowance per model per day, so try several models before giving up.
  const models = [...new Set([model || 'gemini-flash-latest', 'gemini-2.5-flash', 'gemini-flash-lite-latest', 'gemini-2.5-flash-lite'])];
  let quotaHits = 0;
  let lastErr = null;
  for (const m of models) {
    let res;
    try {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0 } }),
      });
    } catch (e) { lastErr = e; continue; } // offline or blocked: try the next model
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      // Which limit was hit (e.g. search_grounding_request_per_model_per_day) is in the error details.
      const limits = (err.error?.details || []).flatMap((d) => d.violations || []).map((v) => v.quotaMetric || v.quotaId).filter(Boolean);
      console.warn(`Gemini ${m} barcode search: ${res.status}`, limits.join(', ') || err.error?.message || '');
      if (res.status === 429) quotaHits++;
      if (res.status === 400 || res.status === 401 || res.status === 403) throw new Error(`Gemini error ${res.status}: ${err.error?.message || res.statusText}`);
      lastErr = new Error(`Gemini error ${res.status}: ${err.error?.message || res.statusText}`);
      if (res.status === 503 || res.status === 500) await new Promise((r) => setTimeout(r, 1200));
      continue; // 404 (model not offered), 429, 500, 503: next model
    }
    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
    const json = text.match(/\{[\s\S]*\}/)?.[0];
    if (!json) return null;
    let out;
    try { out = JSON.parse(json); } catch { return null; }
    if (!out.found || !out.title) return null;
    if (!['Vinyl', 'CD', 'Cassette', 'DVD', 'Blu-ray', '4K Blu-ray'].includes(out.format)) out.format = '';
    return out;
  }
  if (quotaHits) {
    const e = new Error('Gemini’s free web search is used up for today. Snap the cover or search by title instead; the barcode is kept.');
    e.quota = true;
    throw e;
  }
  throw lastErr || new Error('Gemini web search is unavailable right now');
}

// Identify an album from a photo of its cover using the Gemini API.

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    artist: { type: 'STRING', description: 'Main artist or band name' },
    title: { type: 'STRING', description: 'Album title' },
    format: { type: 'STRING', enum: ['Vinyl', 'CD', 'Unknown'] },
    label: { type: 'STRING', description: 'Record label if visible, else empty' },
    catalogNumber: { type: 'STRING', description: 'Catalog number if visible, else empty' },
    barcode: { type: 'STRING', description: 'Barcode digits if visible, else empty' },
    confidence: { type: 'STRING', enum: ['high', 'medium', 'low'] },
  },
  required: ['artist', 'title', 'format', 'confidence'],
};

const PROMPT = `This is a photo of a physical music release (a vinyl record sleeve or a CD case/booklet).
Identify the release. Read any text on the cover, spine or back. If text is stylised or missing, use your knowledge of album artwork to recognise it.
Return the artist and album title as officially written. Guess the format from the object's shape (square 12" sleeve = Vinyl, jewel case or small digipak = CD).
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

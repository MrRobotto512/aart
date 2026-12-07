// Camera access, live barcode scanning, photo capture, and USB/Bluetooth scanner input.

const FORMATS = ['ean_13', 'upc_a', 'ean_8', 'upc_e'];
let detectorPromise = null;

// Native BarcodeDetector where it exists (Chrome/Android); a WebAssembly ponyfill elsewhere (Safari, iPhone).
export function getDetector() {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      if ('BarcodeDetector' in window) {
        try {
          const supported = await window.BarcodeDetector.getSupportedFormats();
          if (FORMATS.some((f) => supported.includes(f))) {
            return new window.BarcodeDetector({ formats: FORMATS.filter((f) => supported.includes(f)) });
          }
        } catch { /* fall through */ }
      }
      const mod = await import('https://cdn.jsdelivr.net/npm/barcode-detector@3.2.5/dist/es/ponyfill.js');
      return new mod.BarcodeDetector({ formats: FORMATS });
    })();
    detectorPromise.catch(() => { detectorPromise = null; });
  }
  return detectorPromise;
}

export async function listCameras() {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === 'videoinput');
}

export async function startCamera(video, { deviceId, highRes = false } = {}) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot use the camera (the page must be opened over https)');
  const constraints = {
    audio: false,
    video: deviceId
      ? { deviceId: { exact: deviceId }, width: { ideal: highRes ? 1920 : 1280 }, height: { ideal: highRes ? 1920 : 720 } }
      : { facingMode: { ideal: 'environment' }, width: { ideal: highRes ? 1920 : 1280 }, height: { ideal: highRes ? 1920 : 720 } },
  };
  const stream = await navigator.mediaDevices.getUserMedia(constraints);
  video.srcObject = stream;
  video.setAttribute('playsinline', '');
  video.muted = true;
  await video.play();
  return () => stream.getTracks().forEach((t) => t.stop());
}

// Repeatedly look for a barcode in the video. Calls onCode once with the first stable read.
export function scanVideo(video, onCode) {
  let stopped = false;
  let lastCode = null;
  let hits = 0;
  (async () => {
    const detector = await getDetector();
    while (!stopped) {
      if (video.readyState >= 2) {
        try {
          const found = await detector.detect(video);
          const code = found[0]?.rawValue;
          if (code && /^\d{8,14}$/.test(code)) {
            hits = code === lastCode ? hits + 1 : 1;
            lastCode = code;
            if (hits >= 2) { stopped = true; onCode(code); break; }
          }
        } catch { /* frame not ready */ }
      }
      await new Promise((r) => setTimeout(r, 120));
    }
  })().catch((e) => console.error('scan failed', e));
  return () => { stopped = true; };
}

export function captureFrame(video, quality = 0.9) {
  const c = document.createElement('canvas');
  c.width = video.videoWidth;
  c.height = video.videoHeight;
  c.getContext('2d').drawImage(video, 0, 0);
  return new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', quality));
}

// Barcode scanners in keyboard mode "type" digits very fast and then press Enter.
// This catches those bursts anywhere in the app (outside text fields).
export function listenForScanner(onCode) {
  let buf = '';
  let last = 0;
  const handler = (e) => {
    const el = e.target;
    const inField = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
    if (inField) return;
    const now = performance.now();
    if (now - last > 80) buf = '';
    last = now;
    if (e.key === 'Enter') {
      if (/^\d{8,14}$/.test(buf)) { e.preventDefault(); onCode(buf); }
      buf = '';
    } else if (/^\d$/.test(e.key)) {
      buf += e.key;
    }
  };
  window.addEventListener('keydown', handler, true);
  return () => window.removeEventListener('keydown', handler, true);
}

// Shrink an image to a max edge length and re-encode as JPEG.
export async function resizeImage(blob, maxEdge, quality = 0.85) {
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  return new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', quality));
}

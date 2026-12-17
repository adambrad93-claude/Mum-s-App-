// Barcode scanning with the phone camera.
// Uses Chrome's built-in BarcodeDetector where available, otherwise loads ZXing (bundled, works offline).

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
let zxingLoading;

function loadZxing() {
  if (globalThis.ZXing) return Promise.resolve(globalThis.ZXing);
  if (!zxingLoading) {
    zxingLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/zxing.min.js';
      s.onload = () => resolve(globalThis.ZXing);
      s.onerror = () => reject(new Error('Could not load the barcode reader'));
      document.head.appendChild(s);
    });
  }
  return zxingLoading;
}

async function nativeDetector() {
  if (!('BarcodeDetector' in globalThis)) return null;
  try {
    const supported = await globalThis.BarcodeDetector.getSupportedFormats();
    const formats = FORMATS.filter((f) => supported.includes(f));
    if (!formats.length) return null;
    return new globalThis.BarcodeDetector({ formats });
  } catch {
    return null;
  }
}

/**
 * Start scanning into a <video> element.
 * onCode(code) is called once with the first barcode found.
 * Returns a stop() function. Throws { kind: 'camera' } if the camera can't be used.
 */
export async function startScanner(video, onCode) {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
  } catch (err) {
    const e = new Error('camera');
    e.kind = 'camera';
    e.denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
    throw e;
  }

  let stopped = false;
  let timer;
  let zxReader;
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    if (zxReader) {
      try { zxReader.reset(); } catch { /* ignore */ }
    }
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };
  const found = (code) => {
    if (stopped) return;
    if (navigator.vibrate) navigator.vibrate(80);
    stop();
    onCode(code);
  };

  const detector = await nativeDetector();
  if (detector) {
    video.srcObject = stream;
    await video.play().catch(() => {});
    const tick = async () => {
      if (stopped) return;
      try {
        if (video.readyState >= 2) {
          const codes = await detector.detect(video);
          if (codes.length) return found(codes[0].rawValue);
        }
      } catch { /* keep trying */ }
      timer = setTimeout(tick, 200);
    };
    tick();
  } else {
    const ZXing = await loadZxing();
    const hints = new Map();
    hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, [
      ZXing.BarcodeFormat.EAN_13, ZXing.BarcodeFormat.EAN_8, ZXing.BarcodeFormat.UPC_A, ZXing.BarcodeFormat.UPC_E,
    ]);
    zxReader = new ZXing.BrowserMultiFormatReader(hints);
    zxReader.decodeFromStream(stream, video, (result) => {
      if (result) found(result.getText());
    });
  }
  return stop;
}

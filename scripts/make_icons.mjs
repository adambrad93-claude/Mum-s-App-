// Renders the app icon to PNG files. Run once (needs Playwright + Chromium):
//   node scripts/make_icons.mjs
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');

// A green apple on a white plate, on the app's blue. `pad` shrinks the artwork for the maskable icon's safe zone.
function svg(size, pad, rounded) {
  const s = size;
  const r = rounded ? s * 0.18 : 0;
  const k = (1 - pad * 2);
  const t = (v) => (s * pad + v * s * k).toFixed(1);
  const u = (v) => (v * s * k).toFixed(1);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
    <rect width="${s}" height="${s}" rx="${r}" fill="#0b4f8a"/>
    <circle cx="${t(0.5)}" cy="${t(0.5)}" r="${u(0.40)}" fill="#ffffff"/>
    <circle cx="${t(0.5)}" cy="${t(0.5)}" r="${u(0.33)}" fill="none" stroke="#dbe5f0" stroke-width="${u(0.012)}"/>
    <path d="M ${t(0.5)} ${t(0.36)}
             C ${t(0.42)} ${t(0.30)}, ${t(0.27)} ${t(0.33)}, ${t(0.28)} ${t(0.50)}
             C ${t(0.29)} ${t(0.64)}, ${t(0.39)} ${t(0.74)}, ${t(0.46)} ${t(0.72)}
             C ${t(0.48)} ${t(0.715)}, ${t(0.52)} ${t(0.715)}, ${t(0.54)} ${t(0.72)}
             C ${t(0.61)} ${t(0.74)}, ${t(0.71)} ${t(0.64)}, ${t(0.72)} ${t(0.50)}
             C ${t(0.73)} ${t(0.33)}, ${t(0.58)} ${t(0.30)}, ${t(0.5)} ${t(0.36)} Z" fill="#2f9e44"/>
    <path d="M ${t(0.5)} ${t(0.37)} C ${t(0.50)} ${t(0.31)}, ${t(0.51)} ${t(0.28)}, ${t(0.54)} ${t(0.25)}"
          stroke="#5c3a1a" stroke-width="${u(0.03)}" fill="none" stroke-linecap="round"/>
    <path d="M ${t(0.53)} ${t(0.31)} C ${t(0.57)} ${t(0.25)}, ${t(0.65)} ${t(0.25)}, ${t(0.67)} ${t(0.27)}
             C ${t(0.64)} ${t(0.32)}, ${t(0.57)} ${t(0.33)}, ${t(0.53)} ${t(0.31)} Z" fill="#69c26f"/>
    <ellipse cx="${t(0.39)}" cy="${t(0.47)}" rx="${u(0.035)}" ry="${u(0.06)}" fill="#ffffff" opacity="0.45"/>
  </svg>`;
}

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [file, size, pad, rounded] of [
  ['icon-192.png', 192, 0, true],
  ['icon-512.png', 512, 0, true],
  ['icon-maskable-512.png', 512, 0.1, false],
]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}</style>${svg(size, pad, rounded)}`);
  await page.locator('svg').screenshot({ path: path.join(out, file), omitBackground: true });
  console.log('wrote', file);
}
await browser.close();

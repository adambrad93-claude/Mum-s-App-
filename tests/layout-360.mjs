// End-to-end and layout check on a 360px-wide Android-sized screen, using Playwright + Chromium.
// Not part of CI (it needs a browser). Run locally:
//   node tests/layout-360.mjs            (screenshots go to tests/screenshots/)
//
// Checks on every screen: no sideways scrolling, text at least 18px, buttons and inputs at least 56px tall.
// Also clicks through the main tasks: set up, add from search, one-tap favourite, undo, remove,
// weigh-in, backup export + import, barcode screen (camera and no-signal), and working offline.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', 'public');
const shots = path.join(here, 'screenshots');
await mkdir(shots, { recursive: true });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' };
const server = createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.join(root, p.endsWith('/') ? p + 'index.html' : p);
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end('not found');
  }
});
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}/`;

const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const context = await browser.newContext({
  viewport: { width: 360, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true,
  permissions: ['camera'],
});
// Barcode lookups must not leave the test machine.
await context.route('https://world.openfoodfacts.org/**', (route) => route.fulfill({
  contentType: 'application/json',
  body: JSON.stringify({ status: 1, product: { product_name: 'Test Oat Bar', brands: 'Brand', nutriments: { 'energy-kcal_100g': 400, proteins_100g: 8 }, serving_quantity: 30, product_quantity: 120 } }),
}));
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

const problems = [];
async function checkLayout(name) {
  await page.waitForTimeout(150);
  const r = await page.evaluate(() => {
    const out = { overflow: document.documentElement.scrollWidth - window.innerWidth, smallText: [], shortTargets: [] };
    const visible = (el) => {
      const s = getComputedStyle(el);
      const b = el.getBoundingClientRect();
      return s.display !== 'none' && s.visibility !== 'hidden' && b.width > 0 && b.height > 0 && !el.closest('[hidden]');
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const t = walker.currentNode;
      const el = t.parentElement;
      if (!t.textContent.trim() || !el || el.closest('svg, noscript, script, style') || !visible(el)) continue;
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (size < 18) out.smallText.push(`${size}px "${t.textContent.trim().slice(0, 30)}"`);
    }
    for (const el of document.querySelectorAll('button, input:not([type=file]), summary, select')) {
      if (!visible(el)) continue;
      const h = el.getBoundingClientRect().height;
      if (h < 56) out.shortTargets.push(`${Math.round(h)}px ${el.tagName} "${(el.textContent || el.placeholder || '').trim().slice(0, 30)}"`);
    }
    // SVG chart labels: rendered height of the text
    for (const t of document.querySelectorAll('svg text')) {
      const h = t.getBoundingClientRect().height;
      if (h && h < 18) out.smallText.push(`chart label ${h.toFixed(1)}px tall`);
    }
    return out;
  });
  if (r.overflow > 0) problems.push(`${name}: page scrolls sideways by ${r.overflow}px`);
  for (const s of r.smallText) problems.push(`${name}: small text ${s}`);
  for (const s of r.shortTargets) problems.push(`${name}: short button ${s}`);
  await page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true });
}

const tap = (sel) => page.locator(sel).first().click();
const text = async () => page.locator('#screen').innerText();

// 1. First run: settings
await page.goto(base);
await page.waitForSelector('#target');
await page.fill('#target', '1000');
assert.equal(await page.isVisible('#low'), true, 'low-target notice should show for 1000');
await checkLayout('01-setup-low-target');
await page.fill('#target', '1600');
assert.equal(await page.isVisible('#low'), false);
await tap('button[data-units="stlb"]');
await tap('[data-action="save-settings"]');
await page.waitForSelector('.big-number');
assert.match(await text(), /1,600\s+calories left today/);
await checkLayout('02-today-empty');

// 2. Add from search: toast
await tap('[data-go="add"]');
await page.fill('#q', 'toast');
await page.waitForSelector('.result');
assert.equal(await page.locator('.result').first().innerText(), 'White toast');
await checkLayout('03-search');
await tap('.result');
await page.waitForSelector('.portion');
await checkLayout('04-portion');
await page.locator('.portion', { hasText: '2 slices' }).click();
await page.waitForSelector('.big-number');
assert.match(await text(), /1,440\s+calories left today/);
assert.match(await text(), /White toast/);

// 3. More foods so the favourites grid fills
for (const [q, portion] of [['tea', '1 mug'], ['porridge', '1 bowl'], ['banana', '1 medium'], ['semi-skimmed milk', 'A splash in tea']]) {
  await tap('[data-go="add"]');
  await page.fill('#q', q);
  await page.waitForSelector('.result');
  await tap('.result');
  await page.locator('.portion', { hasText: portion }).click();
  await page.waitForSelector('.big-number');
}
// enter grams for a technical CoFID food
await tap('[data-go="add"]');
await page.fill('#q', 'ackee');
await page.waitForSelector('.result');
await tap('.result');
await tap('.grams summary');
await page.fill('#grams', '50');
assert.match(await page.innerText('#grams-cal'), /76 calories/);
await checkLayout('05-grams');
await tap('[data-action="log-grams"]');
await page.waitForSelector('.big-number');
await checkLayout('06-today-with-food');

// 4. One tap on a favourite, then Undo
const before = await page.locator('.eaten li').count();
await page.locator('.fav', { hasText: 'Tea with' }).click();
await page.waitForFunction((n) => document.querySelectorAll('.eaten li').length === n, before + 1);
assert.match(await page.innerText('.toast'), /Added: Tea with/);
await checkLayout('07-after-one-tap');
await tap('[data-action="undo"]');
await page.waitForFunction((n) => document.querySelectorAll('.eaten li').length === n, before);

// 5. Remove an item, then undo the removal
await tap('[data-action="remove-entry"]');
await page.waitForFunction((n) => document.querySelectorAll('.eaten li').length === n, before - 1);
await tap('[data-action="undo"]');
await page.waitForFunction((n) => document.querySelectorAll('.eaten li').length === n, before);

// 6. Going over the target: neutral message, no red
await page.evaluate(async () => {
  const db = await import('./js/db.js');
  const { dateKey } = await import('./js/calc.js');
  await db.put('entries', { date: dateKey(), time: new Date().toISOString(), name: 'Big Sunday lunch', portion: '1 plate', grams: 1, calories: 1500, protein: 40 });
});
await page.reload();
await page.waitForSelector('.big-number');
assert.match(await text(), /more than today's amount/);
await checkLayout('08-today-over');

// 7. Weight: add past weigh-ins, then this week's
await page.evaluate(async () => {
  const db = await import('./js/db.js');
  const { dateKey } = await import('./js/calc.js');
  const kgs = [74.2, 73.9, 73.5, 73.6, 73.0, 72.6];
  for (let i = 0; i < kgs.length; i++) {
    await db.put('weights', { date: dateKey(new Date(Date.now() - (kgs.length - i) * 7 * 86400000)), kg: kgs[i] });
  }
});
await page.locator('.nav button', { hasText: 'Weight' }).click();
await page.waitForSelector('#w1');
await page.fill('#w1', '11');
await page.fill('#w2', '4');
await tap('[data-action="save-weight"]');
await page.waitForSelector('.big-number.weight:has-text("11 st 4 lb")');
assert.match(await text(), /11 st 4 lb/);
assert.match(await text(), /Down 2 lb since last time/);
await checkLayout('09-weight');

// 8. More, settings, favourites, about
await page.locator('.nav button', { hasText: 'More' }).click();
await page.waitForSelector('[data-action="export"]');
await checkLayout('10-more');
await tap('[data-go="settings"]');
await page.waitForSelector('#target');
await checkLayout('11-settings');
await tap('[data-action="back"]');
await tap('[data-go="favourites"]');
await page.waitForSelector('[data-action="remove-fav"]');
await checkLayout('12-favourites');
await tap('[data-action="back"]');
await tap('[data-go="about"]');
await page.waitForSelector('text=Open Government Licence');
assert.match(await text(), /Open Database Licence/);
await checkLayout('13-about');
await tap('[data-action="back"]');

// 9. Backup: export, wipe, import
await page.waitForSelector('[data-action="export"]');
const [download] = await Promise.all([page.waitForEvent('download'), tap('[data-action="export"]')]);
assert.match(download.suggestedFilename(), /^calorie-backup-\d{4}-\d{2}-\d{2}\.json$/);
const backupPath = path.join(shots, 'backup.json');
await download.saveAs(backupPath);
const backup = JSON.parse(await readFile(backupPath, 'utf8'));
assert.ok(backup.entries.length >= 6 && backup.weights.length === 7);
const entriesBefore = backup.entries.length;
await page.evaluate(async () => {
  const db = await import('./js/db.js');
  await db.replaceAll({ settings: [{ key: 'target', value: 1600 }], entries: [], favourites: [], products: [], weights: [] });
});
await page.setInputFiles('#import-file', backupPath);
await page.waitForSelector('[data-action="confirm-import"]');
await checkLayout('14-restore');
await tap('[data-action="confirm-import"]');
await page.waitForSelector('.big-number');
const restored = await page.evaluate(async () => (await (await import('./js/db.js')).getAll('entries')).length);
assert.equal(restored, entriesBefore);
// a file that isn't a backup is refused politely
await page.locator('.nav button', { hasText: 'More' }).click();
await page.waitForSelector('#import-file', { state: 'attached' });
await writeFile(path.join(shots, 'not-a-backup.json'), '{"hello":1}');
await page.setInputFiles('#import-file', path.join(shots, 'not-a-backup.json'));
await page.waitForSelector('.toast:not([hidden])');
assert.match(await page.innerText('.toast'), /isn't a backup/);

// 10. Barcode: camera starts (fake camera), and a scanned product can be logged
await page.locator('.nav button', { hasText: 'Today' }).click();
await tap('[data-go="add"]');
await tap('[data-go="scan"]');
await page.waitForSelector('video');
await page.waitForTimeout(1500);
assert.equal(await page.isVisible('text=couldn\'t be started'), false, 'camera should start');
await checkLayout('15-scan');
const usedZxing = await page.evaluate(() => !('BarcodeDetector' in window) && !!window.ZXing);
console.log(`Scanner engine: ${usedZxing ? 'ZXing fallback' : 'BarcodeDetector'}`);
// simulate a successful read of a barcode (the fake camera shows no barcode)
await page.evaluate(async () => {
  const { lookupBarcode } = await import('./js/off.js');
  const r = await lookupBarcode('5000000000017');
  if (r.status !== 'found') throw new Error('lookup failed: ' + r.status);
});

// 11. No signal: scanning explains and offers search
await context.setOffline(true);
await tap('[data-action="back"]');
await tap('[data-go="scan"]');
await page.waitForSelector('text=no internet signal');
await checkLayout('16-scan-offline');
await tap('[data-action="search-instead"]');
await page.waitForSelector('#q');

// 12. Fully offline after install: reload and search still work
await page.evaluate(() => navigator.serviceWorker.ready);
await page.reload();
await page.waitForSelector('.big-number');
await tap('[data-go="add"]');
await page.fill('#q', 'apple');
await page.waitForSelector('.result');
assert.equal(await page.locator('.result').first().innerText(), 'Apple');
await context.setOffline(false);

// 13. Phone Back button steps back through sub-screens: portion -> search -> Today
await page.locator('.nav button', { hasText: 'Today' }).click();
await page.waitForSelector('.big-number');
await tap('[data-go="add"]');
await page.fill('#q', 'apple');
await tap('.result');
await page.waitForSelector('.portion');
await page.goBack();
await page.waitForSelector('#q');
await page.goBack();
await page.waitForSelector('.big-number');

await browser.close();
server.close();

const realErrors = errors.filter((e) => !/net::ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(e));
if (realErrors.length) problems.push(...realErrors.map((e) => `console error: ${e}`));
if (problems.length) {
  console.log('PROBLEMS:\n' + [...new Set(problems)].join('\n'));
  process.exit(1);
}
console.log(`All layout and flow checks passed. Screenshots in ${path.relative(process.cwd(), shots)}/`);

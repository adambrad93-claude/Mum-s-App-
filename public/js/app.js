// The app: screens, navigation and wiring. Kept deliberately simple.
import * as db from './db.js';
import {
  portionCalories, portionProtein, dayTotals, caloriesLeft, isLowTarget, parseTarget, formatNumber,
  parseWeight, formatWeight, weightChange, kgToStLb, dateKey, daysBetween, shortDate, favouriteKey,
  rankFavourites, shortName,
} from './calc.js';
import { buildIndex, search } from './search.js';
import { makeBackup, backupFileName, validateBackup, describeBackup } from './backup.js';
import { lookupBarcode, isFoodBarcode } from './off.js';
import { startScanner } from './scanner.js';
import { weightChartSvg } from './chart.js';

const FAVS_SHOWN = 8;
const GENERIC_PORTIONS = [['A small helping', 50], ['A medium helping', 100], ['A large helping', 150]];
const NHS_PLAN_URL = 'https://www.nhs.uk/better-health/lose-weight/';

const state = {
  foods: null, // parsed foods.json
  index: null,
  products: [],
  settings: { target: null, units: 'stlb' },
  pending: null, // food chosen on the Add screen, waiting for a portion
  query: '',
  showAllFavs: false,
  stopScan: null,
  pendingImport: null,
};

const $screen = document.getElementById('screen');
const $toast = document.getElementById('toast');

// ---------- helpers ----------

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function today() {
  return dateKey(new Date());
}

/** Go to a screen. Sub-screens are pushed onto the history so the phone's Back button works. */
function go(route) {
  const depth = (history.state && history.state.depth) || 0;
  history.pushState({ depth: depth + 1 }, '', `#${route}`);
  render();
}

/** Back to the Today screen, unwinding any sub-screens. */
function goHome() {
  const depth = (history.state && history.state.depth) || 0;
  if (depth > 0) history.go(-depth);
  else {
    history.replaceState({ depth: 0 }, '', '#today');
    render();
  }
}

function route() {
  return (location.hash || '#today').slice(1);
}

let toastTimer;
function toast(message, undo) {
  clearTimeout(toastTimer);
  $toast.innerHTML = `<span>${esc(message)}</span>${undo ? '<button class="btn toast-undo" data-action="undo">Undo</button>' : ''}`;
  $toast.hidden = false;
  state.undo = undo || null;
  toastTimer = setTimeout(() => {
    $toast.hidden = true;
    state.undo = null;
  }, 7000);
}

function hideToast() {
  clearTimeout(toastTimer);
  $toast.hidden = true;
  state.undo = null;
}

function setNav(active) {
  document.querySelectorAll('.nav button').forEach((b) => {
    b.classList.toggle('active', b.dataset.go === active);
    b.setAttribute('aria-current', b.dataset.go === active ? 'page' : 'false');
  });
}

// ---------- data ----------

async function loadFoods() {
  if (state.foods) return;
  const res = await fetch('data/foods.json');
  state.foods = await res.json();
  state.products = await db.getAll('products');
  state.index = buildIndex(state.foods, state.products);
}

function foodFromItem(item) {
  if (item.type === 'e') {
    const [name, calories, protein, code, , portions] = state.foods.e[item.i];
    return { source: 'e', id: code + ':' + name, name, calories, protein, portions, unit: 'g' };
  }
  if (item.type === 'c') {
    const [code, name, calories, protein] = state.foods.c[item.i];
    return { source: 'c', id: code, name, calories, protein, portions: GENERIC_PORTIONS, unit: 'g' };
  }
  const p = state.products.find((x) => x.barcode === item.id);
  return productFood(p);
}

function productFood(p) {
  return { source: 'p', id: p.barcode, name: p.name, calories: p.calories, protein: p.protein, portions: p.portions.length ? p.portions : GENERIC_PORTIONS, unit: p.unit || 'g' };
}

async function logFood(food, label, grams, { addFavourite }) {
  const calories = portionCalories(food.calories, grams);
  const protein = portionProtein(food.protein, grams);
  const key = favouriteKey(food.source, food.id, label);
  const entry = { date: today(), time: new Date().toISOString(), name: food.name, portion: label, grams, calories, protein, favKey: key };
  entry.id = await db.put('entries', entry);
  const existing = await db.get('favourites', key);
  if (existing || addFavourite) {
    await db.put('favourites', {
      ...(existing || { key, createdAt: Date.now() }),
      name: food.name, portion: label, grams, calories, protein, lastUsed: Date.now(),
    });
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  return entry;
}

// ---------- screens ----------

async function renderToday() {
  setNav('today');
  const t = today();
  const [entries, allEntries, favourites] = await Promise.all([db.entriesFor(t), db.getAll('entries'), db.getAll('favourites')]);
  const target = state.settings.target;
  const totals = dayTotals(entries);
  const { left, over, fraction } = caloriesLeft(target, totals.calories);
  const ranked = rankFavourites(favourites, allEntries, t);
  const shown = state.showAllFavs ? ranked : ranked.slice(0, FAVS_SHOWN);

  const summary = over > 0
    ? `<p class="big-number">0</p><p class="big-label">calories left today</p>
       <div class="bar" aria-hidden="true"><div style="width:100%"></div></div>
       <p class="note-line">You've had ${formatNumber(over)} more than today's amount. Tomorrow is a fresh start.</p>`
    : `<p class="big-number">${formatNumber(left)}</p><p class="big-label">calories left today</p>
       <div class="bar" aria-hidden="true"><div style="width:${(fraction * 100).toFixed(1)}%"></div></div>
       <p class="note-line">You've had ${formatNumber(totals.calories)} of ${formatNumber(target)}</p>`;

  const favHtml = ranked.length
    ? `<div class="favs">${shown.map((f) => `
        <button class="fav" data-action="log-fav" data-key="${esc(f.key)}">
          <span class="fav-name">${esc(shortName(f.name))}</span>
          <span class="fav-detail">${esc(f.portion)} · <strong>${formatNumber(f.calories)}</strong></span>
        </button>`).join('')}</div>
       ${ranked.length > FAVS_SHOWN ? `<button class="btn secondary" data-action="toggle-favs">${state.showAllFavs ? 'Show fewer' : `Show all ${ranked.length} favourites`}</button>` : ''}`
    : `<p class="hint">Foods you add will appear here as buttons, so next time it's just one tap.</p>`;

  const eaten = entries.length
    ? `<ul class="eaten">${entries.slice().reverse().map((e) => `
        <li>
          <div class="eaten-text"><span class="eaten-name">${esc(e.name)}</span>
          <span class="eaten-detail">${esc(e.portion)} · ${formatNumber(e.calories)} calories</span></div>
          <button class="btn remove" data-action="remove-entry" data-id="${e.id}" aria-label="Remove ${esc(e.name)}">Remove</button>
        </li>`).join('')}</ul>`
    : `<p class="hint">Nothing yet today.</p>`;

  $screen.innerHTML = `
    <section class="summary">${summary}
      <p class="protein">Protein today: <strong>${totals.protein} g</strong></p>
    </section>
    <h2>Tap to add</h2>
    ${favHtml}
    <button class="btn primary add-btn" data-go="add">＋ Add something else</button>
    <h2>What I've eaten today</h2>
    ${eaten}`;
}

function resultsHtml() {
  const q = state.query.trim();
  if (!q) return '<p class="hint">Type the name of a food, for example <em>toast</em>, <em>banana</em> or <em>tea</em>.</p>';
  const results = search(state.index, q);
  if (!results.length) {
    return `<p class="hint">Nothing found for “${esc(q)}”. Try a shorter word, like <em>${esc(q.split(' ')[0].slice(0, 5))}</em>.</p>`;
  }
  const simple = results.filter((r) => r.type !== 'c');
  const other = results.filter((r) => r.type === 'c').slice(0, 20);
  let html = '';
  if (simple.length) html += `<ul class="results">${simple.map(resultItem).join('')}</ul>`;
  if (other.length) html += `<h3>More foods</h3><ul class="results">${other.map(resultItem).join('')}</ul>`;
  return html;
}

function resultItem(item) {
  const key = item.type === 'p' ? `p:${item.id}` : `${item.type}:${item.i}`;
  return `<li><button class="result" data-action="pick" data-item="${esc(key)}">${esc(item.name)}</button></li>`;
}

async function renderAdd() {
  setNav('today');
  await loadFoods();
  $screen.innerHTML = `
    <button class="btn back" data-action="back">‹ Back</button>
    <h1>Add something else</h1>
    <button class="btn primary scan-btn" data-go="scan">Scan a barcode</button>
    <label class="label" for="q">Or search for a food</label>
    <input id="q" class="input" type="search" autocomplete="off" enterkeyhint="search" placeholder="For example: toast" value="${esc(state.query)}">
    <div id="results">${resultsHtml()}</div>`;
  const input = document.getElementById('q');
  input.addEventListener('input', () => {
    state.query = input.value;
    document.getElementById('results').innerHTML = resultsHtml();
  });
  if (!state.query) input.focus();
}

function renderPortion() {
  setNav('today');
  const f = state.pending;
  if (!f) return goHome();
  const unit = f.unit === 'ml' ? 'ml' : 'g';
  $screen.innerHTML = `
    <button class="btn back" data-action="back">‹ Back</button>
    <h1>${esc(f.name)}</h1>
    <p class="hint">How much did you have?</p>
    <div class="portions">
      ${f.portions.map(([label, grams], i) => `
        <button class="btn portion" data-action="log-portion" data-i="${i}">
          <span>${esc(label)}</span><strong>${formatNumber(portionCalories(f.calories, grams))} calories</strong>
        </button>`).join('')}
    </div>
    <details class="grams">
      <summary class="btn secondary">I know the weight</summary>
      <label class="label" for="grams">How many ${unit === 'ml' ? 'millilitres (ml)' : 'grams'}?</label>
      <input id="grams" class="input" type="number" inputmode="numeric" min="1" max="2000" placeholder="For example: 100">
      <p id="grams-cal" class="hint" aria-live="polite"></p>
      <button class="btn primary" data-action="log-grams">Add it</button>
    </details>
    <p class="small">${formatNumber(f.calories)} calories in 100 ${unit}</p>`;
  const g = document.getElementById('grams');
  g.addEventListener('input', () => {
    const n = Number(g.value);
    document.getElementById('grams-cal').textContent = n > 0 ? `That's ${formatNumber(portionCalories(f.calories, n))} calories` : '';
  });
}

function offlineMessage(intro) {
  return `
    <div class="notice">
      <p><strong>${intro}</strong></p>
      <p>You can search for the food instead.</p>
    </div>
    <button class="btn primary" data-action="search-instead">Search instead</button>`;
}

async function renderScan() {
  setNav('today');
  stopScanning();
  if (navigator.onLine === false) {
    $screen.innerHTML = `<button class="btn back" data-action="back">‹ Back</button><h1>Scan a barcode</h1>
      ${offlineMessage("There's no internet signal at the moment, so barcodes can't be looked up.")}`;
    return;
  }
  $screen.innerHTML = `
    <button class="btn back" data-action="back">‹ Cancel</button>
    <h1>Scan a barcode</h1>
    <p class="hint">Point the camera at the barcode on the packet. Hold it steady.</p>
    <div class="camera"><video id="video" playsinline muted></video><div class="aim" aria-hidden="true"></div></div>
    <div id="scan-status" aria-live="polite"></div>`;
  const video = document.getElementById('video');
  try {
    state.stopScan = await startScanner(video, (code) => {
      state.stopScan = null;
      handleBarcode(code);
    });
    if (route() !== 'scan') stopScanning(); // she pressed Back while the camera was starting
  } catch (err) {
    $screen.innerHTML = `<button class="btn back" data-action="back">‹ Back</button><h1>Scan a barcode</h1>
      <div class="notice"><p><strong>The camera couldn't be started.</strong></p>
      <p>${err.denied ? 'To scan, Chrome needs permission to use the camera. Tap the icon to the left of the web address (or in the app’s menu) and allow Camera.' : 'Please try again.'}</p></div>
      <button class="btn primary" data-action="search-instead">Search instead</button>`;
  }
}

function stopScanning() {
  if (state.stopScan) {
    state.stopScan();
    state.stopScan = null;
  }
}

async function handleBarcode(code) {
  const status = document.getElementById('scan-status');
  if (status) status.innerHTML = '<p class="hint">Looking it up…</p>';
  if (!isFoodBarcode(code)) {
    showScanProblem("That doesn't look like a food barcode.");
    return;
  }
  const saved = await db.get('products', code);
  if (saved) {
    state.pending = productFood(saved);
    history.replaceState(history.state, '', '#portion');
    return render();
  }
  const result = await lookupBarcode(code);
  if (route() !== 'scan') return;
  if (result.status === 'found') {
    await db.put('products', result.product);
    state.products = await db.getAll('products');
    state.index = buildIndex(state.foods, state.products);
    state.pending = productFood(result.product);
    history.replaceState(history.state, '', '#portion');
    render();
  } else if (result.status === 'offline') {
    showScanProblem("There's no internet signal at the moment, so this barcode can't be looked up.");
  } else {
    showScanProblem("Sorry, this product isn't in the barcode database, or it doesn't list its calories.");
  }
}

function showScanProblem(text) {
  $screen.innerHTML = `<button class="btn back" data-action="back">‹ Back</button><h1>Scan a barcode</h1>
    ${offlineMessage(text)}
    <button class="btn secondary" data-action="scan-again">Try scanning again</button>`;
}

async function renderWeight() {
  setNav('weight');
  const units = state.settings.units;
  const weights = (await db.getAll('weights')).sort((a, b) => a.date.localeCompare(b.date));
  const last = weights[weights.length - 1];
  const prev = weights[weights.length - 2];
  const recent = weights.slice(-12);
  const since = last ? daysBetween(last.date, today()) : null;

  const latest = last
    ? `<section class="summary">
        <p class="big-number weight">${esc(formatWeight(last.kg, units))}</p>
        <p class="big-label">${since === 0 ? 'Today' : `On ${shortDate(last.date)}`}</p>
        ${prev ? `<p class="note-line">${esc(weightChange(prev.kg, last.kg, units))}</p>` : ''}
      </section>`
    : `<p class="hint">Weigh yourself once a week, at the same time of day if you can, and add it here.</p>`;

  const fields = units === 'kg'
    ? `<div class="weight-fields"><label class="field"><input id="w1" class="input" type="number" inputmode="decimal" step="0.1" min="25" max="300"><span>kg</span></label></div>`
    : `<div class="weight-fields">
         <label class="field"><input id="w1" class="input" type="number" inputmode="numeric" min="3" max="40"><span>stone</span></label>
         <label class="field"><input id="w2" class="input" type="number" inputmode="decimal" min="0" max="13.5" step="0.5"><span>pounds</span></label>
       </div>`;

  const due = since == null || since >= 7;
  $screen.innerHTML = `
    <h1>My weight</h1>
    ${latest}
    ${recent.length >= 2 ? weightChartSvg(recent, units) : ''}
    <h2>${due ? "This week's weigh-in" : 'Add a weigh-in'}</h2>
    ${!due ? `<p class="hint">Your next weekly weigh-in is due on ${shortDate(dateKey(new Date(Date.now() + (7 - since) * 86400000)))}.</p>` : ''}
    ${fields}
    <p id="weight-msg" class="notice-inline" aria-live="polite"></p>
    <button class="btn primary" data-action="save-weight">Save my weight</button>
    ${weights.length ? `<h2>Recent weigh-ins</h2><ul class="eaten">${weights.slice(-5).reverse().map((w) => `
      <li><div class="eaten-text"><span class="eaten-name">${esc(formatWeight(w.kg, units))}</span><span class="eaten-detail">${shortDate(w.date)}</span></div>
      <button class="btn remove" data-action="remove-weight" data-date="${w.date}">Remove</button></li>`).join('')}</ul>` : ''}`;
  if (last && units !== 'kg') {
    const { st } = kgToStLb(last.kg);
    document.getElementById('w1').placeholder = String(st);
  }
}

function setupFormHtml(isFirst) {
  const t = state.settings.target;
  return `
    <label class="label" for="target">Daily calories</label>
    <input id="target" class="input" type="number" inputmode="numeric" min="500" max="5000" placeholder="For example: 1,600" value="${t || ''}">
    <p class="hint">Please agree this number with your GP, or use the figure from the
      <a href="${NHS_PLAN_URL}" target="_blank" rel="noopener">NHS Weight Loss Plan</a>.</p>
    <div id="low" class="notice" ${isLowTarget(t) ? '' : 'hidden'}>
      <p>This is a very low amount. Please check with your GP before using a target under 1,200 calories a day.</p>
    </div>
    <p class="label">Show my weight in</p>
    <div class="choice" role="radiogroup">
      <button class="btn choice-btn" role="radio" data-action="units" data-units="stlb" aria-checked="${state.settings.units !== 'kg'}">Stones and pounds</button>
      <button class="btn choice-btn" role="radio" data-action="units" data-units="kg" aria-checked="${state.settings.units === 'kg'}">Kilograms</button>
    </div>
    <p id="target-msg" class="notice-inline" aria-live="polite"></p>
    <button class="btn primary" data-action="save-settings" data-first="${isFirst ? 1 : 0}">${isFirst ? 'Start' : 'Save'}</button>`;
}

function wireTargetInput() {
  const input = document.getElementById('target');
  input.addEventListener('input', () => {
    const n = parseTarget(input.value);
    document.getElementById('low').hidden = !(n && isLowTarget(n));
  });
}

function renderSetup() {
  setNav('');
  $screen.innerHTML = `
    <h1>Welcome</h1>
    <p>This app helps you keep track of what you eat each day. First, two quick settings (you can change them later under “More”).</p>
    ${setupFormHtml(true)}`;
  wireTargetInput();
}

function renderSettings() {
  setNav('more');
  $screen.innerHTML = `
    <button class="btn back" data-action="back">‹ Back</button>
    <h1>Daily calories and units</h1>
    ${setupFormHtml(false)}`;
  wireTargetInput();
}

async function renderMore() {
  setNav('more');
  const lastBackup = await db.getSetting('lastBackup', null);
  $screen.innerHTML = `
    <h1>More</h1>
    <button class="btn secondary row" data-go="settings">
      <span>Daily calories and units</span><span class="row-value">${formatNumber(state.settings.target)} · ${state.settings.units === 'kg' ? 'kg' : 'st & lb'}</span>
    </button>
    <button class="btn secondary row" data-go="favourites"><span>Change my favourites</span></button>
    <h2>Backup</h2>
    <p class="hint">Save a backup file before changing phones, so nothing is lost.
      ${lastBackup ? `Last backup: ${shortDate(lastBackup)}.` : 'No backup made yet.'}</p>
    <button class="btn primary" data-action="export">Save a backup file</button>
    <button class="btn secondary" data-action="import">Restore from a backup file</button>
    <input id="import-file" type="file" accept="application/json,.json" hidden>
    <h2>About</h2>
    <button class="btn secondary row" data-go="about"><span>About this app and where the food information comes from</span></button>`;
  document.getElementById('import-file').addEventListener('change', onImportFile);
}

async function renderFavourites() {
  setNav('more');
  const favs = rankFavourites(await db.getAll('favourites'), await db.getAll('entries'), today());
  $screen.innerHTML = `
    <button class="btn back" data-action="back">‹ Back</button>
    <h1>My favourites</h1>
    <p class="hint">These are the buttons on the Today screen. Remove any you no longer want. They come back if you add that food again.</p>
    ${favs.length ? `<ul class="eaten">${favs.map((f) => `
      <li><div class="eaten-text"><span class="eaten-name">${esc(f.name)}</span><span class="eaten-detail">${esc(f.portion)} · ${formatNumber(f.calories)} calories</span></div>
      <button class="btn remove" data-action="remove-fav" data-key="${esc(f.key)}">Remove</button></li>`).join('')}</ul>`
      : '<p class="hint">No favourites yet.</p>'}`;
}

function renderConfirmImport() {
  setNav('more');
  const d = state.pendingImport;
  if (!d) return goHome();
  $screen.innerHTML = `
    <h1>Restore backup?</h1>
    <p>This backup has ${esc(describeBackup(d))}.</p>
    <div class="notice"><p>Restoring replaces everything currently in the app on this phone.</p></div>
    <button class="btn primary" data-action="confirm-import">Yes, restore it</button>
    <button class="btn secondary" data-action="back">No, go back</button>`;
}

function renderAbout() {
  setNav('more');
  $screen.innerHTML = `
    <button class="btn back" data-action="back">‹ Back</button>
    <h1>About</h1>
    <p>A simple calorie counter. Everything you enter stays on this phone. There's no account and nothing is sent anywhere, except a barcode number when you scan a product.</p>
    <p>Calorie numbers are a guide, not medical advice. Household portions (a slice, a mug, a medium apple) are typical amounts, not exact weights.</p>
    <h2>Food information</h2>
    <p><strong>McCance and Widdowson's Composition of Foods Integrated Dataset (CoFID) 2021.</strong>
      Contains public sector information licensed under the
      <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/" target="_blank" rel="noopener">Open Government Licence v3.0</a>.
      Source: Public Health England / Office for Health Improvement and Disparities,
      <a href="https://www.gov.uk/government/publications/composition-of-foods-integrated-dataset-cofid" target="_blank" rel="noopener">gov.uk</a>.
      Plain names and household portions were added for this app.</p>
    <p><strong>Barcode information from Open Food Facts</strong>
      (<a href="https://world.openfoodfacts.org" target="_blank" rel="noopener">openfoodfacts.org</a>),
      made available under the
      <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">Open Database Licence (ODbL)</a>.
      Product information is added by volunteers and may contain mistakes.</p>
    <p>Barcode reading on some phones uses ZXing, under the Apache License 2.0.</p>`;
}

const SCREENS = {
  today: renderToday,
  add: renderAdd,
  portion: renderPortion,
  scan: renderScan,
  weight: renderWeight,
  more: renderMore,
  settings: renderSettings,
  favourites: renderFavourites,
  about: renderAbout,
  restore: renderConfirmImport,
  setup: renderSetup,
};

async function render() {
  let r = route();
  if (r !== 'scan') stopScanning();
  if (!state.settings.target && r !== 'about') r = 'setup';
  else if (r === 'setup') r = 'today';
  document.body.classList.toggle('setup', r === 'setup');
  const fn = SCREENS[r] || renderToday;
  await fn();
  window.scrollTo(0, 0);
}

// ---------- actions ----------

async function onImportFile(ev) {
  const file = ev.target.files[0];
  ev.target.value = '';
  if (!file) return;
  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    toast("That file couldn't be read. Please choose the backup file again.");
    return;
  }
  const result = validateBackup(parsed);
  if (!result.ok) {
    toast(result.message);
    return;
  }
  state.pendingImport = result.data;
  go('restore');
}

async function exportBackup() {
  const data = makeBackup(await db.exportAll());
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = backupFileName();
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  await db.setSetting('lastBackup', today());
  toast('Backup saved to your Downloads folder.');
  if (route() === 'more') renderMore();
}

const ACTIONS = {
  async 'log-fav'(el) {
    const f = await db.get('favourites', el.dataset.key);
    if (!f) return;
    const entry = { date: today(), time: new Date().toISOString(), name: f.name, portion: f.portion, grams: f.grams, calories: f.calories, protein: f.protein, favKey: f.key };
    entry.id = await db.put('entries', entry);
    await db.put('favourites', { ...f, lastUsed: Date.now() });
    await renderToday();
    toast(`Added: ${f.name}`, { type: 'unlog', id: entry.id });
  },
  async 'remove-entry'(el) {
    const id = Number(el.dataset.id);
    const entry = await db.get('entries', id);
    if (!entry) return;
    await db.remove('entries', id);
    await renderToday();
    toast(`Removed: ${entry.name}`, { type: 'restore-entry', entry });
  },
  async undo() {
    const u = state.undo;
    hideToast();
    if (!u) return;
    if (u.type === 'unlog') await db.remove('entries', u.id);
    if (u.type === 'restore-entry') await db.put('entries', u.entry);
    if (u.type === 'restore-weight') await db.put('weights', u.weight);
    if (u.type === 'restore-fav') await db.put('favourites', u.fav);
    render();
  },
  'toggle-favs'() {
    state.showAllFavs = !state.showAllFavs;
    renderToday();
  },
  back() {
    history.back();
  },
  pick(el) {
    const [type, rest] = [el.dataset.item.slice(0, 1), el.dataset.item.slice(2)];
    const item = type === 'p' ? { type, id: rest } : { type, i: Number(rest) };
    state.pending = foodFromItem(item);
    go('portion');
  },
  async 'log-portion'(el) {
    const f = state.pending;
    const [label, grams] = f.portions[Number(el.dataset.i)];
    await finishLog(f, label, grams);
  },
  async 'log-grams'() {
    const f = state.pending;
    const n = Math.round(Number(document.getElementById('grams').value));
    if (!(n > 0 && n <= 2000)) {
      document.getElementById('grams-cal').textContent = 'Please type a number between 1 and 2000.';
      return;
    }
    await finishLog(f, `${n} ${f.unit === 'ml' ? 'ml' : 'g'}`, n);
  },
  'search-instead'() {
    history.replaceState(history.state, '', '#add');
    render();
  },
  'scan-again'() {
    render();
  },
  async 'save-weight'() {
    const units = state.settings.units;
    const a = document.getElementById('w1').value;
    const b = units === 'kg' ? '' : document.getElementById('w2').value;
    const kg = parseWeight(units, a, b);
    if (kg == null) {
      document.getElementById('weight-msg').textContent = units === 'kg'
        ? 'Please type your weight in kilograms, for example 70.5'
        : 'Please type your weight in stones and pounds, for example 11 stone 4 pounds';
      return;
    }
    await db.put('weights', { date: today(), kg });
    await renderWeight();
    toast('Weight saved.');
  },
  async 'remove-weight'(el) {
    const w = await db.get('weights', el.dataset.date);
    await db.remove('weights', el.dataset.date);
    await renderWeight();
    toast('Weigh-in removed.', { type: 'restore-weight', weight: w });
  },
  async 'remove-fav'(el) {
    const f = await db.get('favourites', el.dataset.key);
    await db.remove('favourites', el.dataset.key);
    await renderFavourites();
    toast(`Removed from favourites: ${f.name}`, { type: 'restore-fav', fav: f });
  },
  units(el) {
    document.querySelectorAll('.choice-btn').forEach((b) => b.setAttribute('aria-checked', String(b === el)));
  },
  async 'save-settings'(el) {
    const target = parseTarget(document.getElementById('target').value);
    if (!target) {
      document.getElementById('target-msg').textContent = 'Please type your daily calories as a number, for example 1600.';
      return;
    }
    const units = document.querySelector('.choice-btn[aria-checked="true"]')?.dataset.units || 'stlb';
    state.settings = { target, units };
    await db.setSetting('target', target);
    await db.setSetting('units', units);
    if (el.dataset.first === '1') {
      history.replaceState({ depth: 0 }, '', '#today');
      render();
    } else {
      history.back();
      toast('Settings saved.');
    }
  },
  export: exportBackup,
  import() {
    document.getElementById('import-file').click();
  },
  async 'confirm-import'() {
    const data = state.pendingImport;
    state.pendingImport = null;
    await db.replaceAll(data);
    await loadSettings();
    state.products = await db.getAll('products');
    if (state.foods) state.index = buildIndex(state.foods, state.products);
    history.replaceState({ depth: 0 }, '', '#today');
    await render();
    toast('Backup restored.');
  },
};

async function finishLog(food, label, grams) {
  await logFood(food, label, grams, { addFavourite: true });
  state.pending = null;
  state.query = '';
  toast(`Added: ${food.name}`);
  goHome();
}

document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-action], [data-go]');
  if (!el) return;
  if (el.dataset.go) {
    ev.preventDefault();
    hideToast(); // messages belong to the screen they were shown on
    const target = el.dataset.go;
    if (el.closest('.nav')) {
      // bottom bar: go to a main screen without building up history
      stopScanning();
      const depth = (history.state && history.state.depth) || 0;
      if (target === 'today') return goHome();
      if (depth > 0) {
        history.go(-depth);
        await new Promise((r) => window.addEventListener('popstate', r, { once: true }));
      }
      go(target);
      return;
    }
    go(target);
    return;
  }
  const fn = ACTIONS[el.dataset.action];
  if (fn) {
    ev.preventDefault();
    try {
      await fn(el);
    } catch (err) {
      console.error(err);
      toast('Something went wrong. Please try again.');
    }
  }
});

window.addEventListener('popstate', () => render());

// When she comes back to the app the next day, show the new day.
let shownDay = today();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && today() !== shownDay) {
    shownDay = today();
    if (route() === 'today') renderToday();
  }
  if (document.visibilityState === 'hidden') stopScanning();
});

async function loadSettings() {
  state.settings.target = await db.getSetting('target', null);
  state.settings.units = await db.getSetting('units', 'stlb');
}

async function start() {
  await loadSettings();
  // Always open on Today. (Sub-screens can't be restored after a reload anyway: the chosen food is gone.)
  history.replaceState({ depth: 0 }, '', route() === 'about' ? '#about' : '#today');
  await render();
  loadFoods().catch(() => {});
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

start();

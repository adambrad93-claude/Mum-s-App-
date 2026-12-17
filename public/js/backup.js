// Backup file format and checks. Pure functions (the file saving itself lives in app.js).

export const BACKUP_APP = 'simple-calorie-tracker';
export const BACKUP_VERSION = 1;
export const STORES = ['settings', 'entries', 'favourites', 'products', 'weights'];

export function makeBackup(data, now = new Date()) {
  const out = { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: now.toISOString() };
  for (const s of STORES) out[s] = data[s] || [];
  return out;
}

export function backupFileName(now = new Date()) {
  const d = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return `calorie-backup-${d}.json`;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Check a parsed backup file. Returns { ok: true, data } or { ok: false, message } with a plain-English message.
 */
export function validateBackup(obj) {
  const bad = (message) => ({ ok: false, message });
  if (!obj || typeof obj !== 'object' || obj.app !== BACKUP_APP) {
    return bad("This file isn't a backup from this app.");
  }
  if (typeof obj.version !== 'number' || obj.version > BACKUP_VERSION) {
    return bad('This backup was made by a newer version of the app. Please open the app online to update it, then try again.');
  }
  for (const s of STORES) {
    if (!Array.isArray(obj[s])) return bad('This backup file looks damaged.');
  }
  for (const e of obj.entries) {
    if (!e || typeof e.name !== 'string' || !DATE_RE.test(e.date) || !Number.isFinite(e.calories)) {
      return bad('This backup file looks damaged.');
    }
  }
  for (const w of obj.weights) {
    if (!w || !DATE_RE.test(w.date) || !Number.isFinite(w.kg)) return bad('This backup file looks damaged.');
  }
  for (const f of obj.favourites) {
    if (!f || typeof f.key !== 'string' || typeof f.name !== 'string') return bad('This backup file looks damaged.');
  }
  for (const s of obj.settings) {
    if (!s || typeof s.key !== 'string') return bad('This backup file looks damaged.');
  }
  for (const p of obj.products) {
    if (!p || typeof p.barcode !== 'string') return bad('This backup file looks damaged.');
  }
  const data = {};
  for (const s of STORES) data[s] = obj[s];
  return { ok: true, data };
}

/** Short summary for the "are you sure?" question. */
export function describeBackup(data) {
  const days = new Set(data.entries.map((e) => e.date)).size;
  return `${days} ${days === 1 ? 'day' : 'days'} of food and ${data.weights.length} ${data.weights.length === 1 ? 'weigh-in' : 'weigh-ins'}`;
}

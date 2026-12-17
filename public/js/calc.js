// Pure maths and formatting. No browser APIs here, so it can be unit-tested with Node.

export const LOW_TARGET = 1200; // below this we gently suggest checking with a GP
export const LB_PER_KG = 2.20462262;

/** Calories for a portion, from calories per 100 g (or 100 ml). Whole numbers. */
export function portionCalories(per100, grams) {
  if (!(per100 >= 0) || !(grams > 0)) return 0;
  return Math.round((per100 * grams) / 100);
}

/** Protein in grams for a portion, to one decimal place. */
export function portionProtein(per100, grams) {
  if (!(per100 >= 0) || !(grams > 0)) return 0;
  return Math.round((per100 * grams) / 10) / 10;
}

/** Add up a day's entries. */
export function dayTotals(entries) {
  let calories = 0;
  let protein = 0;
  for (const e of entries) {
    calories += Number(e.calories) || 0;
    protein += Number(e.protein) || 0;
  }
  return { calories, protein: Math.round(protein) };
}

/**
 * How much is left of the daily target.
 * fraction is for the progress bar (0..1); never shows anything alarming when over.
 */
export function caloriesLeft(target, eaten) {
  const t = Math.max(0, Number(target) || 0);
  const e = Math.max(0, Number(eaten) || 0);
  return {
    left: Math.max(0, t - e),
    over: Math.max(0, e - t),
    fraction: t > 0 ? Math.min(1, e / t) : 0,
  };
}

export function isLowTarget(target) {
  return Number(target) > 0 && Number(target) < LOW_TARGET;
}

/** Valid targets: a whole number between 500 and 5000. */
export function parseTarget(text) {
  const n = Math.round(Number(String(text).replace(/[,\s]/g, '')));
  if (!Number.isFinite(n) || n < 500 || n > 5000) return null;
  return n;
}

/** 1250 -> "1,250" */
export function formatNumber(n) {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

// ---------- Weight ----------

/** kg -> { st, lb } with pounds rounded to the nearest whole pound. */
export function kgToStLb(kg) {
  let totalLb = Math.round(kg * LB_PER_KG);
  return { st: Math.floor(totalLb / 14), lb: totalLb % 14 };
}

export function stLbToKg(st, lb) {
  const s = Number(st) || 0;
  const l = Number(lb) || 0;
  return (s * 14 + l) / LB_PER_KG;
}

/** Parse a weight typed by the user. Returns kg (1 decimal place) or null if it looks wrong. */
export function parseWeight(units, a, b) {
  let kg;
  if (units === 'kg') {
    kg = Number(String(a).replace(',', '.'));
  } else {
    const st = a === '' || a == null ? 0 : Number(a);
    const lb = b === '' || b == null ? 0 : Number(String(b).replace(',', '.'));
    if (!Number.isFinite(st) || !Number.isFinite(lb) || lb < 0 || lb >= 14 || st < 0) return null;
    kg = stLbToKg(st, lb);
  }
  if (!Number.isFinite(kg) || kg < 25 || kg > 300) return null;
  return Math.round(kg * 10) / 10;
}

export function formatWeight(kg, units) {
  if (units === 'kg') return `${(Math.round(kg * 10) / 10).toFixed(1)} kg`;
  const { st, lb } = kgToStLb(kg);
  return `${st} st ${lb} lb`;
}

/** Neutral description of the change since the previous weigh-in. */
export function weightChange(prevKg, currKg, units) {
  if (prevKg == null || currKg == null) return '';
  if (units === 'kg') {
    const d = Math.round((currKg - prevKg) * 10) / 10;
    if (d === 0) return 'Same as last time';
    return `${d < 0 ? 'Down' : 'Up'} ${Math.abs(d).toFixed(1)} kg since last time`;
  }
  const d = Math.round(currKg * LB_PER_KG) - Math.round(prevKg * LB_PER_KG);
  if (d === 0) return 'Same as last time';
  const n = Math.abs(d);
  return `${d < 0 ? 'Down' : 'Up'} ${n} lb since last time`;
}

// ---------- Dates ----------

/** Local calendar date as YYYY-MM-DD (the phone's own time zone). */
export function dateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function daysBetween(keyA, keyB) {
  const [a, b] = [keyA, keyB].map((k) => {
    const [y, m, d] = k.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  });
  return Math.round((b - a) / 86400000);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function shortDate(key) {
  const [, m, d] = key.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

// ---------- Favourites ----------

export function favouriteKey(source, id, portionLabel) {
  return `${source}:${id}:${portionLabel}`;
}

/**
 * Order favourites: most used in the last 30 days first, then most recently used.
 * entries: all logged entries (each may carry favKey and date).
 */
export function rankFavourites(favourites, entries, todayKey) {
  const counts = new Map();
  for (const e of entries) {
    if (!e.favKey) continue;
    if (todayKey && daysBetween(e.date, todayKey) > 30) continue;
    counts.set(e.favKey, (counts.get(e.favKey) || 0) + 1);
  }
  return [...favourites].sort((a, b) => {
    const ca = counts.get(a.key) || 0;
    const cb = counts.get(b.key) || 0;
    if (cb !== ca) return cb - ca;
    return (b.lastUsed || 0) - (a.lastUsed || 0);
  });
}

/** Short name for a favourite button. */
export function shortName(name, max = 28) {
  if (name.length <= max) return name;
  const cut = name.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  return (sp > 12 ? cut.slice(0, sp) : cut) + '…';
}

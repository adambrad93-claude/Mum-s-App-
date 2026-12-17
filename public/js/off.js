// Open Food Facts barcode lookup.
// Data from Open Food Facts is available under the Open Database Licence (ODbL).

const FIELDS = 'product_name,product_name_en,generic_name,brands,nutriments,serving_size,serving_quantity,product_quantity,quantity';
const TIMEOUT_MS = 8000;

export function productUrl(barcode) {
  return `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=${FIELDS}`;
}

/** Barcodes on food are digits only (EAN-8, EAN-13, UPC-A/E). */
export function isFoodBarcode(code) {
  return /^\d{8,14}$/.test(String(code));
}

function num(v) {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
  return Number.isFinite(n) ? n : null;
}

/**
 * Turn an Open Food Facts API response into our food shape, or null if it has no calorie information.
 * Result: { barcode, name, calories (per 100 g/ml), protein (per 100 g/ml), unit: 'g'|'ml', portions: [[label, grams]] }
 */
export function mapProduct(barcode, json) {
  if (!json || json.status !== 1 || !json.product) return null;
  const p = json.product;
  const n = p.nutriments || {};
  let kcal = num(n['energy-kcal_100g']);
  if (kcal == null) {
    const kj = num(n['energy-kj_100g']) ?? (n.energy_unit === 'kcal' ? null : num(n.energy_100g));
    if (kj != null) kcal = kj / 4.184;
  }
  if (kcal == null || kcal < 0 || kcal > 950) return null;
  const protein = num(n.proteins_100g) ?? 0;

  const name = [p.brands ? String(p.brands).split(',')[0].trim() : '', (p.product_name_en || p.product_name || p.generic_name || '').trim()]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Scanned food';

  const unit = /\b(ml|cl|l)\b/i.test(String(p.quantity || '') + ' ' + String(p.serving_size || '')) ? 'ml' : 'g';
  const portions = [];
  const serving = num(p.serving_quantity);
  if (serving && serving > 0 && serving <= 2000) {
    portions.push([`1 serving (${Math.round(serving)} ${unit})`, Math.round(serving)]);
  }
  const pack = num(p.product_quantity);
  if (pack && pack > 0 && pack <= 2000 && pack !== serving) {
    portions.push([`The whole pack (${Math.round(pack)} ${unit})`, Math.round(pack)]);
    if (pack >= 100) portions.push([`Half the pack (${Math.round(pack / 2)} ${unit})`, Math.round(pack / 2)]);
  }
  return {
    barcode: String(barcode),
    name: name.length > 60 ? name.slice(0, 60).trim() : name,
    calories: Math.round(kcal),
    protein: Math.round(protein * 10) / 10,
    unit,
    portions,
  };
}

/**
 * Look a barcode up. Resolves to one of:
 *   { status: 'found', product }
 *   { status: 'notfound' }      product unknown, or it has no calorie information
 *   { status: 'offline' }       no signal / could not reach the service
 */
export async function lookupBarcode(barcode, fetchFn = globalThis.fetch, online = globalThis.navigator?.onLine) {
  if (online === false) return { status: 'offline' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchFn(productUrl(barcode), { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (res.status === 404) return { status: 'notfound' };
    if (!res.ok) return { status: 'offline' };
    const json = await res.json();
    const product = mapProduct(barcode, json);
    return product ? { status: 'found', product } : { status: 'notfound' };
  } catch {
    return { status: 'offline' };
  } finally {
    clearTimeout(timer);
  }
}

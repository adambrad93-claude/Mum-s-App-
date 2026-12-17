// Food search. Pure functions: build an index once, then rank results for a query.

/** Lower-case, strip accents and punctuation, collapse spaces. */
export function normalise(text) {
  return String(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9%]+/g, ' ')
    .trim();
}

function words(text) {
  return normalise(text)
    .split(' ')
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
}

/**
 * Build a search index.
 * data: the parsed foods.json ({e: everyday, c: cofid})
 * products: foods saved from barcode scans [{barcode, name, ...}]
 */
export function buildIndex(data, products = []) {
  const items = [];
  data.e.forEach((row, i) => {
    const [name, , , , aliases] = row;
    items.push({ type: 'e', i, name, words: words([name, ...aliases].join(' ')), nameNorm: normalise(name), aliasNorm: aliases.map(normalise) });
  });
  data.c.forEach((row, i) => {
    const name = row[1];
    items.push({ type: 'c', i, name, words: words(name), nameNorm: normalise(name), aliasNorm: [] });
  });
  products.forEach((p) => {
    items.push({ type: 'p', id: p.barcode, name: p.name, words: words(p.name), nameNorm: normalise(p.name), aliasNorm: [] });
  });
  return items;
}

function tokenMatches(token, itemWords) {
  for (const w of itemWords) {
    if (w.startsWith(token)) return true;
    if (w.length >= 4 && token.startsWith(w)) return true; // "potatoes" ~ "potato"
  }
  return false;
}

/** Return up to `limit` matching items, best first. Everyday foods rank above technical CoFID names. */
export function search(index, query, limit = 40) {
  const q = normalise(query);
  const tokens = words(query);
  if (!tokens.length) return [];
  const scored = [];
  for (const item of index) {
    if (!tokens.every((t) => tokenMatches(t, item.words))) continue;
    let score = 0;
    if (item.type === 'e') score += 100;
    if (item.type === 'p') score += 90; // things she has scanned before
    if (item.nameNorm === q || item.aliasNorm.includes(q)) score += 60;
    else if (item.nameNorm.startsWith(q)) score += 40;
    else if (item.aliasNorm.some((a) => a.startsWith(q))) score += 30;
    // the first word of the name matching the first search word is a strong signal
    if (item.words[0] && item.words[0].startsWith(tokens[0])) score += 20;
    // Everyday foods are listed most-common-first, so keep that order on a tie.
    // For other foods, prefer short, simple names.
    score -= item.type === 'e' ? item.i / 10000 : Math.min(20, item.name.length / 5);
    scored.push({ item, score });
  }
  scored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));
  return scored.slice(0, limit).map((s) => s.item);
}

// A simple SVG line chart for weigh-ins. No library needed.
import { kgToStLb, LB_PER_KG, shortDate } from './calc.js';

/**
 * weights: [{date, kg}] sorted oldest first.
 * Returns an SVG string. Values are shown in the user's chosen units.
 */
export function weightChartSvg(weights, units) {
  const W = 340;
  const H = 220;
  const pad = { l: 84, r: 16, t: 18, b: 40 };
  if (weights.length === 0) return '';
  const toUnit = (kg) => (units === 'kg' ? kg : kg * LB_PER_KG);
  const vals = weights.map((w) => toUnit(w.kg));
  let min = Math.min(...vals);
  let max = Math.max(...vals);
  const span = units === 'kg' ? 2 : 4; // keep small changes from looking dramatic
  if (max - min < span) {
    const mid = (max + min) / 2;
    min = mid - span / 2;
    max = mid + span / 2;
  }
  const x = (i) => pad.l + (weights.length === 1 ? (W - pad.l - pad.r) / 2 : (i * (W - pad.l - pad.r)) / (weights.length - 1));
  const y = (v) => pad.t + ((max - v) * (H - pad.t - pad.b)) / (max - min);
  const label = (v) => {
    if (units === 'kg') return `${v.toFixed(1)}`;
    const { st, lb } = kgToStLb(v / LB_PER_KG);
    return `${st}st ${lb}`;
  };

  const pts = vals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const dots = vals.map((v, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="6" />`).join('');
  const grid = [max, (max + min) / 2, min]
    .map((v) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="grid"/>` +
      `<text x="${pad.l - 8}" y="${(y(v) + 6).toFixed(1)}" text-anchor="end">${label(v)}</text>`)
    .join('');
  const first = weights[0];
  const last = weights[weights.length - 1];
  const xl = `<text x="${pad.l}" y="${H - 10}" text-anchor="start">${shortDate(first.date)}</text>` +
    (weights.length > 1 ? `<text x="${W - pad.r}" y="${H - 10}" text-anchor="end">${shortDate(last.date)}</text>` : '');
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Weight chart">${grid}<polyline points="${pts}" />${dots}${xl}</svg>`;
}

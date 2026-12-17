import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  portionCalories, portionProtein, dayTotals, caloriesLeft, isLowTarget, parseTarget, formatNumber,
  kgToStLb, stLbToKg, parseWeight, formatWeight, weightChange, dateKey, daysBetween, shortDate,
  rankFavourites, favouriteKey, shortName,
} from '../public/js/calc.js';

test('portion calories: per-100g value scaled by grams, rounded', () => {
  assert.equal(portionCalories(267, 30), 80); // slice of white toast
  assert.equal(portionCalories(7, 260), 18); // mug of tea with semi-skimmed milk
  assert.equal(portionCalories(84, 250), 210); // bowl of porridge
  assert.equal(portionCalories(100, 100), 100);
  assert.equal(portionCalories(355, 0.5), 2);
});

test('portion calories: bad input gives 0, not NaN', () => {
  assert.equal(portionCalories(100, 0), 0);
  assert.equal(portionCalories(100, -5), 0);
  assert.equal(portionCalories(NaN, 100), 0);
  assert.equal(portionCalories(undefined, 100), 0);
});

test('portion protein: one decimal place', () => {
  assert.equal(portionProtein(9.7, 30), 2.9);
  assert.equal(portionProtein(25.4, 30), 7.6);
  assert.equal(portionProtein(0, 200), 0);
});

test('day totals add calories and round protein', () => {
  const t = dayTotals([
    { calories: 210, protein: 11.5 },
    { calories: 18, protein: 1.3 },
    { calories: 80, protein: 2.9 },
  ]);
  assert.deepEqual(t, { calories: 308, protein: 16 });
  assert.deepEqual(dayTotals([]), { calories: 0, protein: 0 });
});

test('calories left: under, exactly on and over target', () => {
  assert.deepEqual(caloriesLeft(1600, 400), { left: 1200, over: 0, fraction: 0.25 });
  assert.deepEqual(caloriesLeft(1600, 1600), { left: 0, over: 0, fraction: 1 });
  assert.deepEqual(caloriesLeft(1600, 1720), { left: 0, over: 120, fraction: 1 });
  assert.deepEqual(caloriesLeft(1600, 0), { left: 1600, over: 0, fraction: 0 });
});

test('low target warning below 1,200', () => {
  assert.equal(isLowTarget(1199), true);
  assert.equal(isLowTarget(800), true);
  assert.equal(isLowTarget(1200), false);
  assert.equal(isLowTarget(1800), false);
  assert.equal(isLowTarget(null), false);
});

test('parse target accepts sensible numbers, including "1,600"', () => {
  assert.equal(parseTarget('1600'), 1600);
  assert.equal(parseTarget('1,600'), 1600);
  assert.equal(parseTarget(' 1450 '), 1450);
  assert.equal(parseTarget(''), null);
  assert.equal(parseTarget('abc'), null);
  assert.equal(parseTarget('100'), null);
  assert.equal(parseTarget('20000'), null);
});

test('format number with thousands commas', () => {
  assert.equal(formatNumber(1250), '1,250');
  assert.equal(formatNumber(980), '980');
  assert.equal(formatNumber(12345.6), '12,346');
});

test('stones and pounds conversions', () => {
  assert.deepEqual(kgToStLb(70), { st: 11, lb: 0 }); // 154.3 lb
  assert.deepEqual(kgToStLb(63.5), { st: 10, lb: 0 });
  assert.deepEqual(kgToStLb(76.2), { st: 12, lb: 0 });
  // 13.6 lb rounds up to the next stone rather than showing "14 lb"
  assert.deepEqual(kgToStLb(stLbToKg(10, 13.6)), { st: 11, lb: 0 });
  assert.ok(Math.abs(stLbToKg(11, 4) - 71.668) < 0.01);
});

test('stones and pounds round trip within half a pound', () => {
  for (let st = 6; st <= 20; st++) {
    for (let lb = 0; lb < 14; lb++) {
      assert.deepEqual(kgToStLb(stLbToKg(st, lb)), { st, lb });
    }
  }
});

test('parse weight in both units, rejecting nonsense', () => {
  assert.equal(parseWeight('kg', '70.5'), 70.5);
  assert.equal(parseWeight('kg', '70,5'), 70.5);
  assert.equal(parseWeight('stlb', '11', '4'), 71.7);
  assert.equal(parseWeight('stlb', '11', ''), 69.9);
  assert.equal(parseWeight('stlb', '11', '14'), null); // pounds must be under 14
  assert.equal(parseWeight('stlb', '', ''), null);
  assert.equal(parseWeight('kg', '5'), null);
  assert.equal(parseWeight('kg', 'abc'), null);
});

test('format weight and neutral change wording', () => {
  assert.equal(formatWeight(71.7, 'stlb'), '11 st 4 lb');
  assert.equal(formatWeight(71.66, 'kg'), '71.7 kg');
  assert.equal(weightChange(72.6, 71.7, 'stlb'), 'Down 2 lb since last time');
  assert.equal(weightChange(71.7, 72.2, 'stlb'), 'Up 1 lb since last time');
  assert.equal(weightChange(71.7, 71.7, 'stlb'), 'Same as last time');
  assert.equal(weightChange(72.0, 71.5, 'kg'), 'Down 0.5 kg since last time');
  assert.equal(weightChange(null, 71.5, 'kg'), '');
});

test('dates use the local calendar day', () => {
  assert.equal(dateKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  assert.equal(dateKey(new Date(2026, 11, 31, 0, 1)), '2026-12-31');
  assert.equal(daysBetween('2026-12-25', '2027-01-01'), 7);
  assert.equal(daysBetween('2026-03-28', '2026-03-30'), 2); // across the clocks changing
  assert.equal(shortDate('2026-12-17'), '17 Dec');
});

test('favourites: most used in the last 30 days first, then most recent', () => {
  const favs = [
    { key: 'a', lastUsed: 300 },
    { key: 'b', lastUsed: 200 },
    { key: 'c', lastUsed: 100 },
    { key: 'd', lastUsed: 400 },
  ];
  const entries = [
    { favKey: 'c', date: '2026-12-16' },
    { favKey: 'c', date: '2026-12-15' },
    { favKey: 'b', date: '2026-12-14' },
    { favKey: 'a', date: '2026-10-01' }, // too old to count
    { favKey: 'a', date: '2026-10-02' },
    { name: 'no favourite', date: '2026-12-16' },
  ];
  const order = rankFavourites(favs, entries, '2026-12-17').map((f) => f.key);
  assert.deepEqual(order, ['c', 'b', 'd', 'a']);
});

test('favourite key and short names', () => {
  assert.equal(favouriteKey('e', '11-789:Porridge', '1 bowl'), 'e:11-789:Porridge:1 bowl');
  assert.equal(shortName('Banana'), 'Banana');
  assert.equal(shortName('Porridge made with semi-skimmed milk'), 'Porridge made with…');
});

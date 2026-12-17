import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalise, buildIndex, search } from '../public/js/search.js';

const foods = JSON.parse(readFileSync(new URL('../public/data/foods.json', import.meta.url), 'utf8'));
const index = buildIndex(foods, [{ barcode: '5000000000001', name: 'Hovis Soft White Medium' }]);
const top = (q) => search(index, q)[0];

test('normalise strips accents, case and punctuation', () => {
  assert.equal(normalise('Crème Fraîche, half-fat'), 'creme fraiche half fat');
  assert.equal(normalise('Fish & chips'), 'fish and chips');
});

test('everyday plain-English names come before technical CoFID names', () => {
  const r = search(index, 'toast');
  assert.equal(r[0].type, 'e');
  assert.match(r[0].name, /toast/i);
  const firstCofid = r.findIndex((x) => x.type === 'c');
  const lastEveryday = r.map((x) => x.type).lastIndexOf('e');
  assert.ok(firstCofid === -1 || firstCofid > lastEveryday);
});

test('common searches find the obvious food first', () => {
  assert.equal(top('banana').name, 'Banana');
  assert.equal(top('tea').name, 'Tea with semi-skimmed milk');
  assert.equal(top('porridge').name.startsWith('Porridge'), true);
  assert.equal(top('weetabix').name, 'Weetabix');
  assert.equal(top('digestive').name, 'Digestive biscuit');
});

test('aliases and brand names work', () => {
  assert.equal(top('cuppa').name, 'Tea with semi-skimmed milk');
  assert.equal(top('hummus').name, 'Houmous');
  assert.equal(top('nutella').name, 'Chocolate spread');
});

test('plurals and word order do not matter', () => {
  assert.equal(top('potatoes').type, 'e');
  assert.match(top('potatoes').name, /potato/i);
  assert.match(top('eggs boiled').name, /Egg, boiled/);
  assert.match(top('boiled egg').name, /Egg, boiled/);
});

test('saved barcode products are searchable', () => {
  const r = search(index, 'hovis soft');
  assert.equal(r[0].type, 'p');
  assert.equal(r[0].id, '5000000000001');
});

test('empty and nonsense searches return nothing', () => {
  assert.deepEqual(search(index, ''), []);
  assert.deepEqual(search(index, '   '), []);
  assert.deepEqual(search(index, 'zzqxj'), []);
});

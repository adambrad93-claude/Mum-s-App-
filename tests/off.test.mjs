import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapProduct, lookupBarcode, isFoodBarcode, productUrl } from '../public/js/off.js';

const product = (p) => ({ status: 1, product: p });

test('maps calories, protein, name and portions', () => {
  const r = mapProduct('5010029000016', product({
    product_name: 'Weetabix Original',
    brands: 'Weetabix,Weetabix Ltd',
    nutriments: { 'energy-kcal_100g': 362, proteins_100g: 12 },
    serving_quantity: 37.5,
    product_quantity: 430,
    quantity: '430 g',
  }));
  assert.equal(r.name, 'Weetabix Weetabix Original');
  assert.equal(r.calories, 362);
  assert.equal(r.protein, 12);
  assert.equal(r.unit, 'g');
  assert.deepEqual(r.portions[0], ['1 serving (38 g)', 38]);
  assert.deepEqual(r.portions[1], ['The whole pack (430 g)', 430]);
});

test('works out calories from kilojoules when that is all there is', () => {
  const r = mapProduct('123', product({ product_name: 'Thing', nutriments: { 'energy-kj_100g': 418.4 } }));
  assert.equal(r.calories, 100);
  assert.equal(r.protein, 0);
});

test('drinks are measured in ml', () => {
  const r = mapProduct('123', product({ product_name: 'Cola', nutriments: { 'energy-kcal_100g': 42 }, quantity: '330 ml', product_quantity: 330 }));
  assert.equal(r.unit, 'ml');
  assert.deepEqual(r.portions[0], ['The whole pack (330 ml)', 330]);
});

test('no calorie information means "not found"', () => {
  assert.equal(mapProduct('123', product({ product_name: 'Mystery', nutriments: {} })), null);
  assert.equal(mapProduct('123', { status: 0 }), null);
  assert.equal(mapProduct('123', null), null);
});

test('barcode check', () => {
  assert.equal(isFoodBarcode('5010029000016'), true);
  assert.equal(isFoodBarcode('12345678'), true);
  assert.equal(isFoodBarcode('https://example.com'), false);
  assert.equal(isFoodBarcode('123'), false);
  assert.match(productUrl('5010029000016'), /^https:\/\/world\.openfoodfacts\.org\/api\/v2\/product\/5010029000016\.json/);
});

const jsonResponse = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('lookup: offline phone does not even try the network', async () => {
  let called = false;
  const r = await lookupBarcode('5010029000016', async () => { called = true; }, false);
  assert.deepEqual(r, { status: 'offline' });
  assert.equal(called, false);
});

test('lookup: network failure counts as offline', async () => {
  const r = await lookupBarcode('5010029000016', async () => { throw new TypeError('Failed to fetch'); }, true);
  assert.deepEqual(r, { status: 'offline' });
});

test('lookup: found, not found and unknown product', async () => {
  const found = await lookupBarcode('1', async () => jsonResponse(200, product({ product_name: 'Bread', nutriments: { 'energy-kcal_100g': 230, proteins_100g: 8 } })), true);
  assert.equal(found.status, 'found');
  assert.equal(found.product.calories, 230);
  assert.deepEqual(await lookupBarcode('1', async () => jsonResponse(404, { status: 0 }), true), { status: 'notfound' });
  assert.deepEqual(await lookupBarcode('1', async () => jsonResponse(200, { status: 0 }), true), { status: 'notfound' });
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBackup, validateBackup, backupFileName, describeBackup } from '../public/js/backup.js';

const sample = {
  settings: [{ key: 'target', value: 1600 }, { key: 'units', value: 'stlb' }],
  entries: [
    { id: 1, date: '2026-12-16', name: 'Banana', portion: '1 medium', grams: 115, calories: 93, protein: 1.4 },
    { id: 2, date: '2026-12-17', name: 'Tea', portion: '1 mug', grams: 260, calories: 18, protein: 1.3 },
  ],
  favourites: [{ key: 'e:14-318:Banana:1 medium', name: 'Banana', portion: '1 medium', calories: 93 }],
  products: [{ barcode: '5000000000001', name: 'Hovis', calories: 230, protein: 8, portions: [] }],
  weights: [{ date: '2026-12-10', kg: 71.7 }],
};

test('a backup survives a JSON round trip and validates', () => {
  const file = JSON.parse(JSON.stringify(makeBackup(sample, new Date('2026-12-17T10:00:00Z'))));
  const result = validateBackup(file);
  assert.equal(result.ok, true);
  assert.deepEqual(result.data, sample);
});

test('file name uses the date', () => {
  assert.equal(backupFileName(new Date(2026, 11, 17)), 'calorie-backup-2026-12-17.json');
});

test('rejects files that are not our backups', () => {
  assert.equal(validateBackup(null).ok, false);
  assert.equal(validateBackup({}).ok, false);
  assert.equal(validateBackup({ app: 'something-else', version: 1 }).ok, false);
  assert.match(validateBackup([]).message, /isn't a backup/);
});

test('rejects backups from a newer version', () => {
  const file = { ...makeBackup(sample), version: 99 };
  const r = validateBackup(file);
  assert.equal(r.ok, false);
  assert.match(r.message, /newer version/);
});

test('rejects damaged backups', () => {
  const missing = makeBackup(sample);
  delete missing.entries;
  assert.equal(validateBackup(missing).ok, false);

  const badEntry = makeBackup({ ...sample, entries: [{ date: '17/12/2026', name: 'x', calories: 1 }] });
  assert.equal(validateBackup(badEntry).ok, false);

  const badWeight = makeBackup({ ...sample, weights: [{ date: '2026-12-10', kg: 'heavy' }] });
  assert.equal(validateBackup(badWeight).ok, false);
});

test('describes what will be restored', () => {
  assert.equal(describeBackup(sample), '2 days of food and 1 weigh-in');
});

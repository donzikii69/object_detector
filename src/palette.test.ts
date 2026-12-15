import test from 'node:test';
import assert from 'node:assert/strict';
import { classRgb } from './palette';
import { DESK_CLASSES, deskClassIndex, deskClassName } from './labels';

test('classRgb: warna valid dan berbeda untuk tiap kelas meja kerja', () => {
  const seen = new Set<string>();
  for (let i = 1; i <= DESK_CLASSES.length; i++) {
    const rgb = classRgb(i);
    for (const v of rgb) assert.ok(Number.isInteger(v) && v >= 0 && v <= 255);
    seen.add(rgb.join(','));
  }
  assert.equal(seen.size, DESK_CLASSES.length);
});

test('labels: label model v1 dipetakan ke nama Indonesia, label lain dibuang', () => {
  const i = deskClassIndex('Computer mouse');
  assert.ok(i !== undefined);
  assert.equal(deskClassName(i), 'Mouse');
  assert.equal(deskClassName(deskClassIndex('Bottle')!), 'Botol/Tumbler');
  assert.equal(deskClassName(deskClassIndex('Glasses')!), 'Kacamata');
  assert.equal(deskClassIndex('background'), undefined);
  assert.equal(deskClassIndex('mouse'), undefined);
});

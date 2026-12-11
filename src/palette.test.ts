import test from 'node:test';
import assert from 'node:assert/strict';
import { classRgb } from './palette';
import { ODOL_CLASSES, odolClassIndex, odolClassName, odolLabelName } from './labels';

test('classRgb: warna valid dan berbeda untuk tiap kelas ODOL', () => {
  const seen = new Set<string>();
  for (let i = 1; i <= ODOL_CLASSES.length; i++) {
    const rgb = classRgb(i);
    for (const v of rgb) assert.ok(Number.isInteger(v) && v >= 0 && v <= 255);
    seen.add(rgb.join(','));
  }
  assert.equal(seen.size, ODOL_CLASSES.length);
  assert.deepEqual(classRgb(2), [220, 50, 47]); // Bak Overload = merah
});

test('labels: label model ODOL dipetakan ke nama tampilan, sesuai urutan labels.json', () => {
  const modelLabels = ['background', 'Bak_Normal', 'Bak_Overload', 'Truk_Boks'];
  modelLabels.slice(1).forEach((l, k) => assert.equal(odolClassIndex(l), k + 1));
  assert.equal(odolClassName(odolClassIndex('Bak_Overload')!), 'Bak Overload (ODOL)');
  assert.equal(odolClassIndex('background'), undefined);
  assert.equal(odolLabelName('Truk_Boks'), 'Truk Boks');
  assert.equal(odolLabelName('lain'), 'lain');
});

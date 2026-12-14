import test from 'node:test';
import assert from 'node:assert/strict';
import { classRgb } from './palette';
import { DESK_CLASSES, YOLO_CLASSES, YOLO_DESK_CLASSES, deskClassIndex, deskClassName, parseRemoteLabels } from './labels';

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

test('labels YOLO26: urutan sama dengan notebook/v11 dan warna unik per kelas', () => {
  assert.deepEqual(YOLO_CLASSES.labels, [
    'laptop', 'mouse', 'keyboard', 'tv', 'cell phone', 'remote',
    'book', 'bottle', 'cup', 'scissors', 'clock', 'chair',
  ]);
  const cupIdx = YOLO_CLASSES.index('cup');
  assert.ok(cupIdx !== undefined);
  assert.equal(YOLO_CLASSES.name(cupIdx), 'Gelas/Mug');
  assert.equal(YOLO_CLASSES.index('Glasses'), undefined);

  const seen = new Set<string>();
  for (let i = 1; i <= YOLO_DESK_CLASSES.length; i++) seen.add(classRgb(i).join(','));
  assert.equal(seen.size, YOLO_DESK_CLASSES.length);
});

test('parseRemoteLabels: menerima array v11 dan objek v1, menolak format rusak', () => {
  assert.deepEqual(parseRemoteLabels(['laptop', 'cup']), ['laptop', 'cup']);
  assert.deepEqual(parseRemoteLabels({ labels: ['Book', 'Pen'] }), ['Book', 'Pen']);
  assert.throws(() => parseRemoteLabels([]));
  assert.throws(() => parseRemoteLabels({ labels: [] }));
  assert.throws(() => parseRemoteLabels({ labels: ['a', 123] }));
  assert.throws(() => parseRemoteLabels(null));
});

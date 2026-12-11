import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxTracker, iou, type DeskBox } from './tracking';

const box = (cls: number, x: number, y: number, w = 0.2, h = 0.2, score = 0.8): DeskBox => ({ cls, score, x, y, w, h });

test('iou: kotak identik = 1, terpisah = 0', () => {
  assert.ok(Math.abs(iou(box(1, 0.1, 0.1), box(1, 0.1, 0.1)) - 1) < 1e-9);
  assert.equal(iou(box(1, 0, 0), box(1, 0.5, 0.5)), 0);
});

test('BoxTracker: kotak baru tampil setelah 2 frame (min-hits)', () => {
  const t = new BoxTracker();
  assert.deepEqual(t.update([box(1, 0.1, 0.1)], 0), []);
  assert.equal(t.update([box(1, 0.1, 0.1)], 100).length, 1);
});

test('BoxTracker: posisi dihaluskan dengan EMA', () => {
  const t = new BoxTracker({ alpha: 0.5 });
  t.update([box(1, 0.1, 0.1)], 0);
  const [b] = t.update([box(1, 0.14, 0.1)], 100);
  assert.ok(b && Math.abs(b.x - 0.12) < 1e-9);
});

test('BoxTracker: kelas berbeda tidak digabung', () => {
  const t = new BoxTracker();
  t.update([box(1, 0.1, 0.1)], 0);
  assert.deepEqual(t.update([box(2, 0.1, 0.1)], 100), []);
});

test('BoxTracker: kotak ditahan sebentar saat hilang, lalu dibuang', () => {
  const t = new BoxTracker({ holdMs: 300 });
  t.update([box(1, 0.1, 0.1)], 0);
  t.update([box(1, 0.1, 0.1)], 100);
  assert.equal(t.update([], 300).length, 1);
  assert.equal(t.update([], 401).length, 0);
});

test('BoxTracker: deteksi satu frame tidak pernah tampil', () => {
  const t = new BoxTracker();
  t.update([box(1, 0.1, 0.1)], 0);
  assert.deepEqual(t.update([], 100), []);
  assert.deepEqual(t.update([box(1, 0.1, 0.1)], 200), []);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxTracker, iou, type DeskBox } from './tracking';

const box = (cls: number, x: number, y: number, w = 0.2, h = 0.2, score = 0.8): DeskBox => ({ cls, score, x, y, w, h });

test('iou: kotak identik = 1, terpisah = 0', () => {
  assert.ok(Math.abs(iou(box(1, 0.1, 0.1), box(1, 0.1, 0.1)) - 1) < 1e-9);
  assert.equal(iou(box(1, 0, 0), box(1, 0.5, 0.5)), 0);
});

test('BoxTracker: bawaan menampilkan kotak baru langsung', () => {
  assert.equal(new BoxTracker().update([box(1, 0.1, 0.1)], 0).length, 1);
});

test('BoxTracker: minHits 2 → kotak baru tampil setelah 2 frame', () => {
  const t = new BoxTracker({ minHits: 2 });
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
  const shown = t.update([box(2, 0.1, 0.1)], 40);
  assert.deepEqual(shown.map((b) => b.cls).sort(), [1, 2]);
});

test('BoxTracker: kotak ditahan sebentar saat hilang, lalu dibuang', () => {
  const t = new BoxTracker({ holdMs: 150 });
  t.update([box(1, 0.1, 0.1)], 0);
  assert.equal(t.update([], 150).length, 1);
  assert.equal(t.update([], 151).length, 0);
});

test('BoxTracker: objek bergerak cepat tidak meninggalkan kotak bayangan', () => {
  const t = new BoxTracker();
  t.update([box(1, 0.1, 0.1)], 0);
  // Bergeser 0,25 (IoU 0) tapi masih dekat → kotak lama dibuang, hanya kotak baru yang tampil.
  const shown = t.update([box(1, 0.35, 0.1)], 40);
  assert.equal(shown.length, 1);
  assert.ok(shown[0] && Math.abs(shown[0].x - 0.35) < 1e-9);
});

test('BoxTracker: objek sekelas yang jauh tetap ditahan', () => {
  const t = new BoxTracker();
  t.update([box(1, 0.0, 0.0)], 0);
  assert.equal(t.update([box(1, 0.7, 0.7)], 40).length, 2);
});

test('BoxTracker: minHits 2 → deteksi satu frame tidak pernah tampil', () => {
  const t = new BoxTracker({ minHits: 2 });
  t.update([box(1, 0.1, 0.1)], 0);
  assert.deepEqual(t.update([], 100), []);
  assert.deepEqual(t.update([box(1, 0.1, 0.1)], 200), []);
});

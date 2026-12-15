import test from 'node:test';
import assert from 'node:assert/strict';
import { modelSquareOnScreen, uprightSize } from './geometry';

test('uprightSize: orientasi left/right menukar sisi', () => {
  assert.deepEqual(uprightSize(1280, 720, 'right'), { w: 720, h: 1280 });
  assert.deepEqual(uprightSize(1280, 720, 'left'), { w: 720, h: 1280 });
  assert.deepEqual(uprightSize(1280, 720, 'up'), { w: 1280, h: 720 });
});

test('modelSquareOnScreen: bingkai 720×1280 pada layar 1080×2400 (cover)', () => {
  const r = modelSquareOnScreen(720, 1280, 1080, 2400)!;
  // s = max(1.5, 1.875) = 1.875 → bingkai 1350×2400, offset x = -135, y = 0; sisi = 720·1.875 = 1350
  assert.ok(Math.abs(r.w - 1350) < 1e-9 && Math.abs(r.h - 1350) < 1e-9);
  assert.ok(Math.abs(r.x - -135) < 1e-9);
  assert.ok(Math.abs(r.y - (2400 - 1350) / 2) < 1e-9);
});

test('modelSquareOnScreen: bingkai 4:3 (480×640) pada layar 1080×2400, rasio sama dengan pratinjau', () => {
  const r = modelSquareOnScreen(480, 640, 1080, 2400)!;
  // s = max(2.25, 3.75) = 3.75 → bingkai 1800×2400, offset x = -360; sisi = 480·3.75 = 1800
  assert.ok(Math.abs(r.w - 1800) < 1e-9 && Math.abs(r.h - 1800) < 1e-9);
  assert.ok(Math.abs(r.x - -360) < 1e-9);
  assert.ok(Math.abs(r.y - 300) < 1e-9);
});

test('modelSquareOnScreen: bingkai yang persis mengisi layar → persegi di tengah', () => {
  const r = modelSquareOnScreen(1000, 1000, 500, 500)!;
  assert.deepEqual(r, { x: 0, y: 0, w: 500, h: 500 });
});

test('modelSquareOnScreen: ukuran nol → null', () => {
  assert.equal(modelSquareOnScreen(0, 100, 10, 10), null);
});

import { boxOnScreen, labelBox } from './geometry';

test('boxOnScreen: kotak di dalam layar tidak berubah', () => {
  const area = { x: 0, y: 100, w: 400, h: 400 };
  assert.deepEqual(boxOnScreen({ x: 0.25, y: 0.25, w: 0.5, h: 0.5 }, area, 400, 800), { x: 100, y: 200, w: 200, h: 200 });
});

test('boxOnScreen: persegi model lebih lebar dari layar → kotak dipotong di tepi', () => {
  // Layar 1080 lebar, persegi model 1350 (x = -135): kotak di tepi kiri & kanan gambar.
  const area = { x: -135, y: 525, w: 1350, h: 1350 };
  const kiri = boxOnScreen({ x: 0, y: 0.1, w: 0.2, h: 0.2 }, area, 1080, 2400)!;
  assert.equal(kiri.x, 0);
  assert.equal(kiri.w, 135); // -135..135 → 0..135
  const kanan = boxOnScreen({ x: 0.8, y: 0.1, w: 0.2, h: 0.2 }, area, 1080, 2400)!;
  assert.equal(kanan.x + kanan.w, 1080);
});

test('boxOnScreen: kotak (hampir) seluruhnya di luar layar → null', () => {
  const area = { x: -135, y: 525, w: 1350, h: 1350 };
  assert.equal(boxOnScreen({ x: 0, y: 0.1, w: 0.1, h: 0.2 }, area, 1080, 2400), null); // -135..0
  assert.equal(boxOnScreen({ x: 0, y: 0.1, w: 0.104, h: 0.2 }, area, 1080, 2400), null); // sisa < 8 px
});

test('labelBox: di atas bila muat, di dalam bila mepet atas; lebar dibatasi tepi kanan', () => {
  assert.deepEqual(labelBox({ x: 10, y: 50, w: 100, h: 100 }, 1080, 20), { top: -20, maxWidth: 200 });
  assert.deepEqual(labelBox({ x: 10, y: 5, w: 100, h: 100 }, 1080, 20), { top: 0, maxWidth: 200 });
  assert.equal(labelBox({ x: 1000, y: 50, w: 80, h: 100 }, 1080, 20).maxWidth, 80);
});

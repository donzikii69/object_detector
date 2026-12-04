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

test('modelSquareOnScreen: bingkai yang persis mengisi layar → persegi di tengah', () => {
  const r = modelSquareOnScreen(1000, 1000, 500, 500)!;
  assert.deepEqual(r, { x: 0, y: 0, w: 500, h: 500 });
});

test('modelSquareOnScreen: ukuran nol → null', () => {
  assert.equal(modelSquareOnScreen(0, 100, 10, 10), null);
});

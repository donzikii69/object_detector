import test from 'node:test';
import assert from 'node:assert/strict';

import { paintMask } from './maskOverlay';

function px(buf: Uint8Array, grid: number, gx: number, gy: number): [number, number, number, number] {
  const o = (gy * grid + gx) * 4;
  return [buf[o]!, buf[o + 1]!, buf[o + 2]!, buf[o + 3]!];
}

test('paintMask: hanya piksel di dalam mask dan kotak yang diwarnai', () => {
  const grid = 4;
  const mw = 8;
  const mh = 8;
  const mask = new Uint8Array(mw * mh);
  // Isi kuadran kanan bawah mask (x>=4, y>=4) dengan 255, dan satu piksel di luar kotak.
  for (let y = 4; y < 8; y++) for (let x = 4; x < 8; x++) mask[y * mw + x] = 255;
  mask[0] = 255; // di luar kotak berikut

  const out = new Uint8Array(grid * grid * 4);
  paintMask(out, grid, mask, mw, mh, { xmin: 4, ymin: 4, xmax: 8, ymax: 8 }, [10, 20, 30], 115);

  // Piksel (0,0) meski mask[0]=255 tetap transparan karena di luar kotak.
  assert.deepEqual(px(out, grid, 0, 0), [0, 0, 0, 0]);
  assert.deepEqual(px(out, grid, 1, 1), [0, 0, 0, 0]);
  // Kuadran kanan bawah (gx>=2, gy>=2) terwarnai.
  assert.deepEqual(px(out, grid, 2, 2), [10, 20, 30, 115]);
  assert.deepEqual(px(out, grid, 3, 3), [10, 20, 30, 115]);
});

test('paintMask: objek berikutnya menimpa objek sebelumnya, bukan mencampur', () => {
  const grid = 4;
  const mask = new Uint8Array(4 * 4).fill(255);
  const out = new Uint8Array(grid * grid * 4);

  paintMask(out, grid, mask, 4, 4, { xmin: 0, ymin: 0, xmax: 4, ymax: 4 }, [200, 0, 0], 100);
  paintMask(out, grid, mask, 4, 4, { xmin: 2, ymin: 2, xmax: 4, ymax: 4 }, [0, 200, 0], 120);

  assert.deepEqual(px(out, grid, 0, 0), [200, 0, 0, 100]);
  assert.deepEqual(px(out, grid, 2, 2), [0, 200, 0, 120]);
});

test('paintMask: aman pada kotak kosong dan kotak melebihi batas gambar', () => {
  const grid = 4;
  const mask = new Uint8Array(4 * 4).fill(255);
  const out = new Uint8Array(grid * grid * 4);

  // Kotak kosong
  paintMask(out, grid, mask, 4, 4, { xmin: 2, ymin: 2, xmax: 2, ymax: 2 }, [1, 2, 3], 255);
  assert.equal(out.every((v) => v === 0), true);

  // Kotak keluar batas (negatif dan > mw/mh) di-clamp tanpa melempar error
  paintMask(out, grid, mask, 4, 4, { xmin: -5, ymin: -5, xmax: 10, ymax: 10 }, [7, 8, 9], 80);
  assert.deepEqual(px(out, grid, 0, 0), [7, 8, 9, 80]);
  assert.deepEqual(px(out, grid, 3, 3), [7, 8, 9, 80]);
});

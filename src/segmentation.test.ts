import { test } from 'node:test';
import assert from 'node:assert/strict';

import { classMapFromRgba, classShares, componentsFromClassMap, contourRgba, type ClassMap } from './segmentation';
import { classRgb, colorKeyToClass } from './palette';

/** Peta kelas w×h dari daftar persegi [cls, x0, y0, x1, y1] (inklusif). */
function grid(w: number, h: number, rects: [number, number, number, number, number][]): ClassMap {
  const data = new Uint8Array(w * h);
  for (const [c, x0, y0, x1, y1] of rects) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) data[y * w + x] = c;
  return { data, w, h };
}

test('dua area sekelas yang terpisah → dua komponen, terurut menurut luas', () => {
  const comps = componentsFromClassMap(grid(10, 10, [[5, 0, 0, 1, 1], [5, 5, 5, 8, 8]]));
  assert.equal(comps.length, 2);
  assert.deepEqual(comps[0], { cls: 5, x: 0.5, y: 0.5, w: 0.4, h: 0.4, area: 0.16 });
  assert.deepEqual(comps[1], { cls: 5, x: 0, y: 0, w: 0.2, h: 0.2, area: 0.04 });
});

test('area lebih kecil dari minAreaFrac dibuang', () => {
  const comps = componentsFromClassMap(grid(10, 10, [[15, 0, 0, 0, 0], [9, 3, 3, 6, 6]]), { minAreaFrac: 0.02 });
  assert.deepEqual(comps.map((c) => c.cls), [9]);
});

test('kontur hanya di tepi area, bagian dalam transparan', () => {
  const m = grid(5, 5, [[9, 1, 1, 3, 3]]);
  const out = contourRgba(m, classRgb);
  const alpha = (x: number, y: number) => out[(y * 5 + x) * 4 + 3];
  assert.equal(alpha(1, 1), 255); // sudut area
  assert.equal(alpha(2, 1), 255); // tepi atas
  assert.equal(alpha(2, 2), 0); // bagian dalam
  assert.equal(alpha(0, 0), 0); // latar
  assert.deepEqual([...out.slice((1 * 5 + 1) * 4, (1 * 5 + 1) * 4 + 3)], classRgb(9));
});

test('classMapFromRgba: hanya warna yang cocok persis, classShares menghitung porsi', () => {
  const size = 2;
  const data = new Uint8Array(size * size * 4);
  data.set([...classRgb(15), 255], 0);
  data.set([...classRgb(15), 255], 4);
  data.set([1, 2, 3, 255], 8); // warna campuran → latar
  const m = classMapFromRgba(data, size, 1, colorKeyToClass(21));
  assert.deepEqual([...m.data], [15, 15, 0, 0]);
  assert.deepEqual(classShares(m, 3), [[15, 0.5]]);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { describeError, Diagnostics } from './diagnostics';

test('bingkai dan hasil pertama dicatat sekali', () => {
  const d = new Diagnostics();
  assert.deepEqual(d.record('result', 0), [
    ['log', 'bingkai kamera pertama diterima'],
    ['log', 'hasil deteksi pertama diterima'],
  ]);
  assert.deepEqual(d.record('result', 10), []);
  const s = d.snapshot(20);
  assert.equal(s.results, 2);
  assert.equal(s.camFps, 2);
});

test('galat yang sama hanya dicatat sekali, tapi tetap dihitung', () => {
  const d = new Diagnostics();
  d.record('error', 0, 'segment: boom');
  assert.deepEqual(d.record('error', 1, 'segment: boom'), []);
  assert.deepEqual(d.record('error', 2, 'resize: lain'), [['warn', 'galat worklet: resize: lain']]);
  const s = d.snapshot(3);
  assert.equal(s.errors, 3);
  assert.equal(s.lastError, 'resize: lain');
});

test('ringkasan dibatasi tiap 5 detik dan hanya bila berubah', () => {
  const d = new Diagnostics();
  d.record('skip', 0, 'model=tidak');
  assert.match(d.summary(100) ?? '', /lewati 1/);
  d.record('skip', 200, 'model=tidak');
  assert.equal(d.summary(1000), null);
  assert.match(d.summary(6000) ?? '', /lewati 2/);
  assert.equal(d.summary(12000), null);
});

test('describeError menyertakan kode', () => {
  const e = Object.assign(new Error('x'), { code: 'LOAD_FAILED' });
  assert.equal(describeError(e), '[LOAD_FAILED] Error: x');
  assert.equal(describeError('teks'), 'teks');
});

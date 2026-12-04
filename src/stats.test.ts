import test from 'node:test';
import assert from 'node:assert/strict';
import { FpsCounter, RollingWindow, mean, percentile } from './stats';
import { SessionRecorder } from './session';

test('mean dan percentile', () => {
  assert.equal(mean([]), 0);
  assert.equal(mean([1, 2, 3]), 2);
  assert.equal(percentile([], 95), 0);
  assert.equal(percentile([10, 20, 30, 40, 50], 50), 30);
  assert.equal(percentile([10, 20], 95), 19.5);
});

test('RollingWindow membuang sampel lama', () => {
  const w = new RollingWindow(3);
  [1, 2, 3, 4].forEach((x) => w.push(x));
  assert.equal(w.mean(), 3); // 2,3,4
});

test('FpsCounter menghitung hasil dalam 1 detik terakhir', () => {
  const f = new FpsCounter();
  [0, 200, 400, 1100, 1300].forEach((t) => f.tick(t));
  assert.equal(f.fps(1300), 3); // 400, 1100, 1300
  assert.equal(f.fps(5000), 0);
});

test('SessionRecorder: warm-up dibuang, ringkasan benar', () => {
  const r = new SessionRecorder(0, 10, 2);
  r.add({ resizeMs: 1, segmentMs: 999, uiMs: 1 }, 1000); // warm-up → dibuang
  for (let i = 0; i < 4; i++) r.add({ resizeMs: 2, segmentMs: 100 + i * 10, uiMs: 3 }, 3000 + i * 100);
  assert.equal(r.done(9000), false);
  assert.equal(r.done(10000), true);
  const s = r.summarize({ model: 'm', inputSize: 256, device: 'SM-A715F', osVersion: '13', buildType: 'release', note: '' }, '2026-01-01T00:00:00.000Z');
  assert.equal(s.frames, 4);
  assert.equal(s.fpsMean, 4 / 8);
  assert.equal(s.segmentMeanMs, 115);
  assert.equal(s.segmentMaxMs, 130);
  assert.equal(s.totalMeanMs, 120);
});

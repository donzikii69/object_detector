import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  parseBattery,
  parseEpochLogLine,
  parseLsModels,
  parseMeminfo,
  parsePerfLine,
  parseProcStat,
  parseThermal,
  parseVmRssKb,
  powerWatts,
  summarizeSamples,
  overlapMs,
} from './profile_lib.mjs';

test('parseProcStat: nama proses berspasi, utime/stime', () => {
  const s = '1234 (com.example.seg lite) S 1 2 3 4 5 6 7 8 9 10 250 120 0 0 20 0 30';
  assert.deepEqual(parseProcStat(s), { utime: 250, stime: 120 });
});

test('parseVmRssKb dan parseMeminfo', () => {
  assert.equal(parseVmRssKb('Name: x\nVmRSS:\t  245760 kB\n'), 245760);
  const mi = `
                   Pss  Private
                 Total    Dirty
  Native Heap    81234    81000
  TOTAL PSS:   245,330            TOTAL RSS:   300,001`;
  assert.deepEqual(parseMeminfo(mi), { pssKb: 245330, nativeHeapKb: 81234 });
});

test('parseBattery: suhu persepuluh derajat, status cas', () => {
  const b = 'Current Battery Service state:\n  AC powered: false\n  USB powered: true\n  status: 2\n  level: 87\n  temperature: 315\n';
  assert.deepEqual(parseBattery(b), { level: 87, tempC: 31.5, charging: true, status: 2 });
  const b2 = '  AC powered: false\n  USB powered: false\n  Wireless powered: false\n  status: 3\n  level: 80\n  temperature: 300\n';
  assert.equal(parseBattery(b2).charging, false);
});

test('powerWatts: satuan µA/µV dan mA/mV', () => {
  assert.ok(Math.abs(powerWatts('-500000', '3850000') - 1.925) < 1e-9);
  assert.ok(Math.abs(powerWatts('500', '3850') - 1.925) < 1e-9);
  assert.equal(powerWatts('0', '3850000'), null);
});

test('parseThermal: status dan suhu maksimum per tipe', () => {
  const t = `IsStatusOverride: false
Thermal Status: 1
Current temperatures from HAL:
	Temperature{mValue=45.2, mType=0, mName=cpu0, mStatus=0}
	Temperature{mValue=48.9, mType=0, mName=cpu1, mStatus=0}
	Temperature{mValue=33.0, mType=2, mName=battery, mStatus=0}
	Temperature{mValue=36.4, mType=3, mName=skin, mStatus=0}
Current cooling devices from HAL:`;
  assert.deepEqual(parseThermal(t), { status: 1, cpuMaxC: 48.9, gpuMaxC: null, skinC: 36.4 });
});

test('parsePerfLine dan parseEpochLogLine', () => {
  const line = '  1733400000.250  1234  5678 I ReactNativeJS: [SegLite] perf mode=deteksi fps=5 model=152.3 p95=190.0 total=170.1';
  const e = parseEpochLogLine(line);
  assert.equal(e.tMs, 1733400000250);
  assert.deepEqual(parsePerfLine(e.msg), { mode: 'deteksi', fps: 5, modelMs: 152.3, p95Ms: 190, totalMs: 170.1 });
  assert.equal(parsePerfLine('[SegLite] model: siap'), null);
});

test('parseLsModels: hanya berkas .pte', () => {
  const ls = `total 18000
-rw-rw---- 1 u0_a321 ext_data_rw 14012345 2026-12-01 05:50 123_ssdlite320_mobilenet_v3_large_xnnpack_fp32.pte
-rw-rw---- 1 u0_a321 ext_data_rw     1234 2026-12-01 05:50 catatan.txt`;
  assert.deepEqual(parseLsModels(ls), [{ name: '123_ssdlite320_mobilenet_v3_large_xnnpack_fp32.pte', bytes: 14012345 }]);
});

test('summarizeSamples: daya tidak valid saat dicas, menit pertama vs terakhir', () => {
  const samples = [
    { t: 0, cpuCores: 1, rssKb: 1024, powerW: 2, charging: false, battTempC: 30 },
    { t: 120_000, cpuCores: 3, rssKb: 3072, powerW: 4, charging: false, battTempC: 34 },
  ];
  const perf = [
    { t: 10_000, fps: 6, modelMs: 150 },
    { t: 110_000, fps: 4, modelMs: 200 },
  ];
  const s = summarizeSamples(samples, perf);
  assert.equal(s.cpuCoresMean, 2);
  assert.equal(s.rssMbMax, 3);
  assert.equal(s.powerWMean, 3);
  assert.equal(s.battTempStartC, 30);
  assert.equal(s.battTempEndC, 34);
  assert.equal(s.fpsFirstMin, 6);
  assert.equal(s.fpsLastMin, 4);
  assert.equal(summarizeSamples([{ ...samples[0], charging: true }]).powerWMean, null);
  assert.equal(overlapMs(0, 10, 5, 20), 5);
});

import { energyFromLevelWh, parseAppUid, parseBatterystatsMah, parseSessionLine, uidLabel } from './profile_lib.mjs';
import { buildReport, modeOf } from './make_report.mjs';

test('parseSessionLine: dengan dan tanpa awalan [seg]', () => {
  const j = { startedAt: '2026-12-06T10:00:00.000Z', model: 'x', frames: 300 };
  assert.deepEqual(parseSessionLine(`[SegLite] session ${JSON.stringify(j)}`), j);
  assert.deepEqual(parseSessionLine(`[SegLite] [seg] session ${JSON.stringify(j)}`), j);
  assert.equal(parseSessionLine('[SegLite] session {rusak'), null);
  assert.equal(parseSessionLine('[SegLite] perf mode=deteksi fps=5 model=1 p95=1 total=1'), null);
});

test('UID & batterystats', () => {
  assert.equal(parseAppUid('Package [com.example.seglite] (abc):\n    userId=10321\n'), 10321);
  assert.equal(uidLabel(10321), 'u0a321');
  const bs = 'Estimated power use (mAh):\n    Capacity: 4500, Computed drain: 120\n    UID u0a321: 35.2 ( cpu=30.1 camera=5.1 )\n    UID 1000: 10.0\n';
  assert.equal(parseBatterystatsMah(bs, 10321), 35.2);
  assert.equal(parseBatterystatsMah(bs, 10999), null);
});

test('energyFromLevelWh', () => {
  assert.ok(Math.abs(energyFromLevelWh(80, 76, 4500) - 0.693) < 1e-9);
  assert.equal(energyFromLevelWh(80, 80, 4500), 0);
});

test('modeOf dan buildReport memisahkan keempat mode model', () => {
  assert.equal(modeOf({ model: 'model-v1-ssdlite320-mobilenet-v3-large' }), 'deteksi');
  assert.equal(modeOf({ model: 'yolo26n-desk-384-xnnpack-fp32' }), 'deteksi-yolo');
  assert.equal(modeOf({ model: 'lraspp-mobilenet-v3-large-xnnpack-int8' }), 'segmentasi');
  assert.equal(modeOf({ model: 'yolo26n-seg-desk-384-xnnpack-fp32' }), 'segmentasi-instans');

  const sample = (model, inputSize) => ({
    startedAt: '2026-12-14T00:00:00.000Z',
    durationS: 60,
    model,
    inputSize,
    device: 'SM-A715F',
    osVersion: '33',
    buildType: 'release',
    note: '',
    threads: 'otomatis',
    frames: 300,
    fpsMean: 5,
    resizeMeanMs: 4,
    segmentMeanMs: 80,
    segmentP50Ms: 79,
    segmentP95Ms: 95,
    segmentMaxMs: 110,
    uiMeanMs: 3,
    totalMeanMs: 87,
    totalP95Ms: 102,
  });
  const md = buildReport([
    sample('model-v1-ssdlite320-mobilenet-v3-large', 320),
    sample('yolo26n-desk-384-xnnpack-fp32', 384),
    sample('lraspp-mobilenet-v3-large-xnnpack-int8', 256),
    sample('yolo26n-seg-desk-384-xnnpack-fp32', 384),
  ]);
  assert.ok(md.includes('Mode deteksi: SSDLite'));
  assert.ok(md.includes('Mode deteksi: YOLO26n'));
  assert.ok(md.includes('Mode segmentasi semantik: LR-ASPP'));
  assert.ok(md.includes('Mode segmentasi instans: YOLO26n-seg'));
});

#!/usr/bin/env node
// Membuat laporan sederhana (Markdown) dari berkas JSON hasil sesi yang dibagikan aplikasi.
// Pemakaian: node scripts/make_report.mjs sesi1.json [sesi2.json ...] [-o laporan-a71.md]
// Sesi mode deteksi (SSDLite) dan mode segmentasi (LR-ASPP) boleh dicampur; laporan memisahkannya.
import { readFileSync, writeFileSync } from 'node:fs';

import { mean, overlapMs, stdev, summarizeSamples, within } from './profile_lib.mjs';

const f0 = (n) => (Number.isFinite(n) ? n.toFixed(0) : '–');
const f1 = (n) => (Number.isFinite(n) ? n.toFixed(1) : '–');

/** URL metrik evaluasi release v11 YOLO26 (dipakai saat menyusun laporan). */
export const YOLO_METRICS_URLS = {
  det: 'https://github.com/donzikii69/yolo26_objt_detect/releases/download/v11/metrics_det.json',
  seg: 'https://github.com/donzikii69/yolo26_objt_detect/releases/download/v11/metrics_seg.json',
};

const YOLO_METRICS_FALLBACK = {
  det: {
    overall: { 'metrics/precision(B)': 0.5473, 'metrics/recall(B)': 0.4157, 'metrics/mAP50(B)': 0.4275, 'metrics/mAP50-95(B)': 0.29 },
    per_class: [],
  },
  seg: {
    overall: {
      'metrics/precision(B)': 0.5207, 'metrics/recall(B)': 0.397, 'metrics/mAP50(B)': 0.407, 'metrics/mAP50-95(B)': 0.2679,
      'metrics/precision(M)': 0.5258, 'metrics/recall(M)': 0.3937, 'metrics/mAP50(M)': 0.3967, 'metrics/mAP50-95(M)': 0.2323,
    },
    per_class: [],
  },
};

/** Mode dari ID model di JSON sesi. Urutan cek `yolo26n-seg` sebelum `yolo26n`. */
export function modeOf(s) {
  const m = String(s.model ?? '');
  if (m.includes('yolo26n-seg')) return 'segmentasi-instans';
  if (m.includes('yolo26n')) return 'deteksi-yolo';
  if (m.includes('ssdlite')) return 'deteksi';
  if (m.includes('lraspp')) return 'segmentasi';
  return 'lain';
}

const MODE_INFO = {
  deteksi: {
    title: 'Mode deteksi: SSDLite + MobileNetV3-Large (COCO)',
    model: 'SSDLite320 + MobileNetV3-Large, FP32, masukan 320×320',
    timing: '"Model" = praproses + inferensi + NMS di dalam `detectObjectsWorklet`.',
  },
  'deteksi-yolo': {
    title: 'Mode deteksi: YOLO26n (12 kelas benda meja, COCO subset)',
    model: 'YOLO26n, XNNPACK FP32, masukan 384×384',
    timing: '"Model" = praproses + inferensi (NMS-free one-to-one) di dalam `detectObjectsWorklet`.',
  },
  segmentasi: {
    title: 'Mode segmentasi semantik: LR-ASPP + MobileNetV3-Large (PASCAL VOC)',
    model: 'LR-ASPP + MobileNetV3-Large, INT8, masukan 256×256',
    timing: '"Model" = praproses + inferensi + ArgMax + pewarnaan di dalam `segmentWorklet`.',
  },
  'segmentasi-instans': {
    title: 'Mode segmentasi instans: YOLO26n-seg (12 kelas benda meja, COCO subset)',
    model: 'YOLO26n-seg, XNNPACK FP32, masukan 384×384',
    timing: '"Model" = praproses + inferensi + ekstraksi mask di dalam `segmentInstancesWorklet`.',
  },
  lain: { title: 'Model lain', model: '–', timing: '' },
};

function sessionTable(L, list) {
  L.push('| Masukan | Thread | Durasi (dtk) | Bingkai | FPS | Model rata² (ms) | Model P50 | Model P95 | Model maks | Resize GPU (ms) | UI (ms) | Total rata² (ms) | Total P95 |');
  L.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const s of list) {
    L.push(`| ${s.inputSize}px | ${s.threads ?? '–'} | ${s.durationS} | ${s.frames} | ${f1(s.fpsMean)} | ${f1(s.segmentMeanMs)} | ${f1(s.segmentP50Ms)} | ${f1(s.segmentP95Ms)} | ${f1(s.segmentMaxMs)} | ${f1(s.resizeMeanMs)} | ${f1(s.uiMeanMs)} | ${f1(s.totalMeanMs)} | ${f1(s.totalP95Ms)} |`);
  }
}

const fpm = (xs, d = 1) => {
  const m = mean(xs);
  if (m === null) return '–';
  const sd = stdev(xs);
  return sd === null ? m.toFixed(d) : `${m.toFixed(d)} ± ${sd.toFixed(d)}`;
};
const fx = (v, d = 1) => (v === null || v === undefined || !Number.isFinite(v) ? '–' : v.toFixed(d));

/** MAdds jurnal (Tabel 6, SSDLite V3†, masukan 320). Segmentasi tidak dihitung: resolusi internal model tidak diketahui. */
const DET_MADDS = 0.51e9;
const DET_PARAMS_M = 3.22;

/** Pasangkan tiap sesi aplikasi dengan profil adb yang rentang waktunya paling tumpang-tindih (≥ 50% sesi). */
export function pairSessions(sessions, profiles) {
  return sessions.map((s) => {
    const start = Date.parse(s.startedAt);
    const end = start + s.durationS * 1000;
    let best = null;
    let bestOv = 0;
    for (const p of profiles) {
      const ov = overlapMs(start, end, p.startMs, p.endMs);
      if (ov > bestOv) {
        best = p;
        bestOv = ov;
      }
    }
    const ok = best && Number.isFinite(start) && bestOv >= 0.5 * (end - start);
    // 2 detik pertama sesi adalah warm-up di aplikasi; buang juga dari data profil.
    const sum = ok ? summarizeSamples(within(best.samples, start + 2000, end)) : null;
    return { session: s, profile: ok ? best : null, sum };
  });
}

function efficiencySection(L, sessions, profiles, batteryTests = []) {
  L.push('## 4. Efisiensi di perangkat');
  L.push('');
  if (profiles.length === 0) {
    L.push('_Belum ada data profil. Jalankan `npm run profile:android` selama sesi (lihat PANDUAN.md, "Mengukur efisiensi untuk laporan")._');
    L.push('');
    batterySection(L, batteryTests);
    return;
  }
  const idle = profiles.filter((p) => /idle/i.test(p.label));
  const idlePower = mean(idle.map((p) => (p.summary.powerValid ? p.summary.powerWMean : null)));
  const idleCpu = mean(idle.map((p) => p.summary.cpuCoresMean));
  const idleRss = mean(idle.map((p) => p.summary.rssMbMean));
  if (idle.length) {
    L.push(`Pembanding **idle** (aplikasi di beranda, ${idle.length} profil): CPU ${fx(idleCpu, 2)} inti, RSS ${fx(idleRss, 0)} MB, daya ${idlePower === null ? 'tidak valid' : `${idlePower.toFixed(2)} W`}.`);
  } else {
    L.push('_Tidak ada profil berlabel `idle`, jadi daya bersih model tidak bisa dihitung (yang ditampilkan daya total HP)._');
  }
  L.push('');

  // 4.1 per sesi
  const paired = pairSessions(sessions, profiles).filter((x) => x.sum);
  L.push('### 4.1 Per sesi (sesi Rekam 60 dtk + profil adb pada waktu yang sama)');
  L.push('');
  if (paired.length === 0) {
    L.push('_Tidak ada profil yang rentang waktunya cocok dengan sesi. Jalankan profil **sebelum** menekan Rekam 60 dtk dan biarkan sampai sesi selesai._');
    L.push('');
  } else {
    L.push('| Mode | Mulai | FPS | Model (ms) | CPU (inti) | RSS rata²/puncak (MB) | PSS puncak (MB) | Daya (W) | Daya bersih (W) | Energi/bingkai (mJ) | Suhu baterai (°C) | Suhu CPU (°C) | Thermal maks |');
    L.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const x of paired) {
      const s = x.session;
      const u = x.sum;
      const net = u.powerValid && idlePower !== null ? u.powerWMean - idlePower : null;
      const measuredS = Math.max(0.001, s.durationS - 2);
      const mJ = net !== null && s.frames > 0 ? ((net * measuredS) / s.frames) * 1000 : null;
      x.netW = net;
      x.mJ = mJ;
      L.push(`| ${modeOf(s)} | ${s.startedAt.slice(11, 19)} | ${f1(s.fpsMean)} | ${f1(s.segmentMeanMs)} | ${fx(u.cpuCoresMean, 2)} | ${fx(u.rssMbMean, 0)} / ${fx(u.rssMbMax, 0)} | ${fx(u.pssMbMax, 0)} | ${u.powerValid ? fx(u.powerWMean, 2) : u.charging ? 'dicas (lihat 4.5)' : 'tidak terbaca'} | ${fx(net, 2)} | ${fx(mJ, 0)} | ${fx(u.battTempStartC)}→${fx(u.battTempEndC)} | ${fx(u.cpuTempStartC)}→${fx(u.cpuTempEndC)} | ${u.thermalStatusMax ?? '–'} |`);
    }
    L.push('');
    L.push('**Rumus:** daya bersih = daya rata² sesi − daya rata² idle. Energi per bingkai = daya bersih × (durasi − 2 dtk warm-up) ÷ jumlah bingkai. CPU dalam "inti" = waktu CPU proses ÷ waktu nyata (1,0 = satu inti penuh).');
    L.push('');

    // 4.2 rata-rata per mode (ulangan)
    L.push('### 4.2 Rata-rata per mode (± simpangan baku bila ada ulangan)');
    L.push('');
    L.push('| Mode | n | FPS | Model (ms) | CPU (inti) | RSS rata² (MB) | Daya bersih (W) | Energi/bingkai (mJ) |');
    L.push('|---|---|---|---|---|---|---|---|');
    for (const m of ['deteksi', 'segmentasi']) {
      const g = paired.filter((x) => modeOf(x.session) === m);
      if (!g.length) continue;
      L.push(`| ${m} | ${g.length} | ${fpm(g.map((x) => x.session.fpsMean))} | ${fpm(g.map((x) => x.session.segmentMeanMs))} | ${fpm(g.map((x) => x.sum.cpuCoresMean), 2)} | ${fpm(g.map((x) => x.sum.rssMbMean), 0)} | ${fpm(g.map((x) => x.netW), 2)} | ${fpm(g.map((x) => x.mJ), 0)} |`);
    }
    L.push('');
  }

  // 4.3 uji ketahanan
  const long = profiles.filter((p) => p.summary.durationS >= 300);
  L.push('### 4.3 Uji ketahanan (profil ≥ 5 menit)');
  L.push('');
  if (!long.length) {
    L.push('_Belum ada. Jalankan `npm run profile:android -- --label deteksi-10min --duration 600` sambil layar kamera terbuka._');
  } else {
    L.push('| Label | Durasi (mnt) | FPS menit pertama → terakhir | Perubahan FPS | Model (ms) menit pertama → terakhir | Suhu CPU (°C) | Suhu baterai (°C) | Thermal maks | Baterai (%) |');
    L.push('|---|---|---|---|---|---|---|---|---|');
    for (const p of long) {
      const u = p.summary;
      const drop = u.fpsFirstMin && u.fpsLastMin !== null ? ((u.fpsLastMin - u.fpsFirstMin) / u.fpsFirstMin) * 100 : null;
      L.push(`| ${p.label} | ${fx(u.durationS / 60, 1)} | ${fx(u.fpsFirstMin)} → ${fx(u.fpsLastMin)} | ${drop === null ? '–' : `${drop >= 0 ? '+' : ''}${drop.toFixed(0)}%`} | ${fx(u.modelMsFirstMin, 0)} → ${fx(u.modelMsLastMin, 0)} | ${fx(u.cpuTempStartC)}→${fx(u.cpuTempEndC)} | ${fx(u.battTempStartC)}→${fx(u.battTempEndC)} | ${u.thermalStatusMax ?? '–'} | ${u.levelStart ?? '–'}→${u.levelEnd ?? '–'} |`);
    }
    L.push('');
    L.push('Status thermal Android: 0 = normal, 1 = ringan, 2 = sedang, 3 = berat, 4 = kritis. Penurunan FPS disertai kenaikan suhu menandakan *throttling*.');
  }
  L.push('');

  // 4.4 teoretis vs nyata
  L.push('### 4.4 Ukuran model dan efisiensi komputasi');
  L.push('');
  const files = new Map();
  for (const p of profiles) for (const f of p.models ?? []) files.set(f.name.replace(/^\d+_/, ''), f.bytes);
  if (files.size) {
    L.push('| Berkas model di HP | Ukuran (MB) |');
    L.push('|---|---|');
    for (const [n, b] of files) L.push(`| \`${n}\` | ${(b / 1048576).toFixed(1)} |`);
    L.push('');
  }
  const det = sessions.filter((s) => modeOf(s) === 'deteksi');
  const detMs = mean(det.map((s) => s.segmentMeanMs));
  if (detMs) {
    L.push(`Deteksi (SSDLite V3†, jurnal Tabel 6): ${DET_MADDS / 1e9} GMAdds per bingkai, ${DET_PARAMS_M} M parameter. Dengan latensi model rata² ${detMs.toFixed(0)} ms, throughput efektif ≈ **${(DET_MADDS / 1e9 / (detMs / 1000)).toFixed(1)} GMAdd/dtk**. Angka ini perkiraan: waktu model proyek termasuk praproses + NMS, dan arsitektur torchvision bisa sedikit berbeda dari jurnal.`);
  }
  L.push('Segmentasi: MAdds tidak dihitung karena resolusi internal model LR-ASPP yang diekspor library tidak diketahui (jurnal: 9,74 GMAdds pada 1024×2048).');
  L.push('');
  L.push('**Catatan pengukuran:** daya dibaca dari sensor arus & tegangan baterai (`/sys/class/power_supply/battery`), yang resolusinya terbatas dan mencakup seluruh HP (layar, kamera, CPU). Karena itu pembanding idle diperlukan. Profil yang direkam saat HP dicas lewat kabel USB ditandai tidak valid; energinya diukur terpisah di 4.5. Memori RSS/PSS mencakup seluruh proses aplikasi (kamera, UI, model).');
  L.push('');
  batterySection(L, batteryTests);
}

/** 4.5: uji energi dengan kabel dilepas (`npm run profile:android -- --battery-test`). */
function batterySection(L, tests) {
  L.push('### 4.5 Uji energi (kabel USB dilepas selama uji)');
  L.push('');
  if (!tests.length) {
    L.push('_Belum ada. Jalankan `npm run profile:android -- --battery-test --label energi-deteksi --minutes 10`, cabut kabel selama uji, lalu colok lagi._');
    L.push('');
    return;
  }
  const idle = tests.filter((t) => /idle/i.test(t.label));
  const idleW = mean(idle.map((t) => t.powerW));
  L.push('| Label | Mode | Durasi (mnt) | Baterai (%) | Energi HP (Wh) | Daya rata² HP (W) | Daya bersih (W) | batterystats aplikasi (mAh) | FPS | Model (ms) | Energi/bingkai (mJ) | Suhu baterai (°C) | Suhu CPU (°C) |');
  L.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const t of tests) {
    const net = t.powerW !== null && idleW !== null && !/idle/i.test(t.label) ? t.powerW - idleW : null;
    const frames = t.fpsMean ? t.fpsMean * t.durationS : null;
    const netMJ = net !== null && frames ? ((net * t.durationS) / frames) * 1000 : null;
    L.push(`| ${t.label} | ${t.mode ?? '–'} | ${fx(t.durationS / 60)} | ${t.levelStart ?? '–'}→${t.levelEnd ?? '–'} | ${fx(t.energyWh, 3)} | ${fx(t.powerW, 2)} | ${fx(net, 2)} | ${fx(t.appBatterystatsMah)} | ${fx(t.fpsMean)} | ${fx(t.modelMsMean, 0)} | ${netMJ !== null ? `${fx(netMJ, 0)} (bersih)` : fx(t.energyPerFrameMJ, 0)} | ${fx(t.battTempStartC)}→${fx(t.battTempEndC)} | ${fx(t.cpuTempStartC)}→${fx(t.cpuTempEndC)} |`);
  }
  L.push('');
  L.push(`**Rumus:** energi HP = penurunan level (%) × kapasitas (${tests[0].capacityMah ?? 4500} mAh) × 3,85 V. Daya rata² = energi ÷ durasi. Energi per bingkai = energi ÷ (FPS rata² × durasi); bila ada uji \`idle\`, dipakai daya bersih (dikurangi idle). Kolom batterystats adalah estimasi Android untuk UID aplikasi (model daya perangkat), bukan pengukuran langsung.`);
  L.push('');
  L.push('**Keterbatasan:** level baterai hanya beresolusi 1%, jadi uji minimal 10 menit (penurunan beberapa persen) dan sebaiknya diulang. Energi mencakup seluruh HP (layar, kamera, CPU), sehingga perbandingan antar mode lebih bermakna daripada angka mutlaknya.');
  L.push('');
}

export function buildReport(sessions, profiles = [], batteryTests = [], yoloMetrics = YOLO_METRICS_FALLBACK) {
  const L = [];
  L.push('# Laporan Sederhana: MobileNetV3 & YOLO26 Real-Time di Samsung Galaxy A71');
  L.push('');
  L.push('Dasar: Howard dkk. (2019), *Searching for MobileNetV3*, ICCV 2019, hlm. 1314–1324 (SSDLite §6.3, LR-ASPP §6.4), serta model pembanding fine-tuned YOLO26n & YOLO26n-seg (AGPL-3.0). Runtime: react-native-executorch (ExecuTorch, backend XNNPACK, CPU).');
  L.push('');
  if (sessions.length === 0 && profiles.length === 0 && batteryTests.length === 0) return L.concat('_Tidak ada data._', '').join('\n');
  const devices = [
    ...new Set([
      ...sessions.map((s) => `${s.device} (Android API ${s.osVersion})`),
      ...[...profiles, ...batteryTests].map((p) => `${p.device?.model} (Android ${p.device?.android}, ${p.device?.soc})`),
    ]),
  ];
  L.push(`Perangkat pada data: ${devices.join('; ')}.`);
  const debug = sessions.filter((s) => s.buildType === 'debug').length;
  if (debug > 0) L.push(`\n> **Peringatan:** ${debug} dari ${sessions.length} sesi berasal dari build *debug*. Angkanya jauh lebih lambat dan tidak boleh dipakai sebagai hasil.`);
  L.push('');

  // 1. Hasil per mode
  L.push('## 1. Hasil per sesi');
  L.push('');
  const modes = ['deteksi', 'deteksi-yolo', 'segmentasi', 'segmentasi-instans', 'lain'].filter((m) => sessions.some((s) => modeOf(s) === m));
  for (const m of modes) {
    const info = MODE_INFO[m];
    L.push(`### ${info.title}`);
    L.push('');
    L.push(`Model: ${info.model}.`);
    L.push('');
    sessionTable(L, sessions.filter((s) => modeOf(s) === m));
    L.push('');
    if (info.timing) L.push(`${info.timing} "UI" = serah-terima worklet → JS ditambah pascaproses tampilan. Waktu menggambar di layar tidak diukur. Field JSON \`segment*\` berisi waktu model untuk kedua mode.`);
    L.push('');
  }

  // 2. Pembanding jurnal
  L.push('## 2. Perbandingan dengan jurnal');
  L.push('');
  L.push('| Sumber | Perangkat / setup | Masukan | Akurasi | Waktu |');
  L.push('|---|---|---|---|---|');
  if (sessions.some((s) => modeOf(s) === 'deteksi')) {
    L.push('| Jurnal Tabel 6: SSDLite + MobileNetV3-Large | Ponsel Pixel, TFLite, float, 1 inti besar | 320×320 | mAP 22,0 (COCO test) | 137 ms |');
    L.push('| Jurnal Tabel 6: SSDLite + MobileNetV3-Large† (kanal C4–C5 ÷2) | Ponsel Pixel, TFLite, float, 1 inti besar | 320×320 | mAP 22,0 (COCO test) | 119 ms |');
    L.push('| Bobot torchvision `ssdlite320_mobilenet_v3_large` (dipakai proyek) | – | 320×320 | box mAP 21,3 (COCO val2017) | – |');
    for (const s of sessions.filter((x) => modeOf(x) === 'deteksi')) {
      L.push(`| **Pengukuran ini (deteksi)** | ${s.device}, ExecuTorch XNNPACK FP32, thread ${s.threads ?? '–'} | ${s.inputSize}px | tidak dihitung | model ${f0(s.segmentMeanMs)} ms / total ${f0(s.totalMeanMs)} ms |`);
    }
  }
  if (sessions.some((s) => modeOf(s) === 'deteksi-yolo')) {
    const detOv = yoloMetrics?.det?.overall ?? YOLO_METRICS_FALLBACK.det.overall;
    const map5095 = fx(detOv['metrics/mAP50-95(B)'], 3);
    const map50 = fx(detOv['metrics/mAP50(B)'], 3);
    for (const s of sessions.filter((x) => modeOf(x) === 'deteksi-yolo')) {
      L.push(`| **Pengukuran ini (YOLO26n deteksi)** | ${s.device}, ExecuTorch XNNPACK FP32, thread ${s.threads ?? '–'} | ${s.inputSize}×${s.inputSize} | box mAP50-95 ${map5095} / mAP50 ${map50} (val subset COCO 12 kelas) | model ${f0(s.segmentMeanMs)} ms / total ${f0(s.totalMeanMs)} ms |`);
    }
  }
  if (sessions.some((s) => modeOf(s) === 'segmentasi')) {
    L.push('| Jurnal Tabel 8: LR-ASPP + MobileNetV3-Large (OS 16) | Pixel 3, float, 1 inti besar | 512×1024 | mIoU 72,6 (Cityscapes test) | 657 ms |');
    L.push('| Bobot torchvision `lraspp_mobilenet_v3_large` (dipakai proyek) | – | – | mIoU 57,9 (COCO val2017, subset VOC) | – |');
    for (const s of sessions.filter((x) => modeOf(x) === 'segmentasi')) {
      L.push(`| **Pengukuran ini (segmentasi)** | ${s.device}, ExecuTorch XNNPACK INT8, thread ${s.threads ?? '–'} | ${s.inputSize}px | tidak dihitung | model ${f0(s.segmentMeanMs)} ms / total ${f0(s.totalMeanMs)} ms |`);
    }
  }
  if (sessions.some((s) => modeOf(s) === 'segmentasi-instans')) {
    const segOv = yoloMetrics?.seg?.overall ?? YOLO_METRICS_FALLBACK.seg.overall;
    const boxMap = fx(segOv['metrics/mAP50-95(B)'], 3);
    const maskMap = fx(segOv['metrics/mAP50-95(M)'], 3);
    for (const s of sessions.filter((x) => modeOf(x) === 'segmentasi-instans')) {
      L.push(`| **Pengukuran ini (YOLO26n-seg)** | ${s.device}, ExecuTorch XNNPACK FP32, thread ${s.threads ?? '–'} | ${s.inputSize}×${s.inputSize} | box ${boxMap} / mask ${maskMap} (mAP50-95 val COCO 12 kelas) | model ${f0(s.segmentMeanMs)} ms / total ${f0(s.totalMeanMs)} ms |`);
    }
  }
  L.push('');
  L.push('Perangkat, runtime, jumlah thread, ukuran masukan, dan cakupan waktu berbeda antar baris, jadi bandingkan sebagai **orde besaran**, bukan selisih tepat.');
  L.push('');

  const hasYolo = sessions.some((s) => modeOf(s) === 'deteksi-yolo' || modeOf(s) === 'segmentasi-instans');
  if (hasYolo) {
    const detRows = yoloMetrics?.det?.per_class ?? [];
    const segRows = yoloMetrics?.seg?.per_class ?? [];
    if (detRows.length || segRows.length) {
      L.push('### Akurasi per kelas YOLO26n (val2017 subset, 1.573 gambar / 6.434 instans)');
      L.push('');
      L.push('| Kelas | Instans | YOLO26n Box mAP50-95 | YOLO26n-seg Box mAP50-95 | YOLO26n-seg Mask mAP50-95 |');
      L.push('|---|---|---|---|---|');
      const segByClass = new Map(segRows.map((r) => [r.Class, r]));
      const rows = detRows.length ? detRows : segRows;
      for (const r of rows) {
        const sr = segByClass.get(r.Class);
        L.push(`| ${r.Class} | ${r.Instances ?? '–'} | ${detRows.length ? fx(r['mAP50-95'], 3) : '–'} | ${sr ? fx(sr['mAP50-95'], 3) : '–'} | ${sr ? fx(sr['Mask-mAP50-95'], 3) : '–'} |`);
      }
      L.push('');
    }
  }

  // 3. Catatan metodologi
  L.push('## 3. Catatan metodologi');
  L.push('');
  L.push('- **Akurasi tidak dihitung ulang di perangkat.** Aplikasi tidak punya label ground truth, sehingga mAP (deteksi) dan mIoU (segmentasi) tidak diukur. Angka akurasi di tabel 2 berasal dari jurnal dan dari dokumentasi torchvision.');
  L.push('- **Bobot berasal dari torchvision, bukan dari penulis jurnal.** Deteksi: `ssdlite320_mobilenet_v3_large` (COCO). Segmentasi: `lraspp_mobilenet_v3_large` (COCO, subset 21 kelas PASCAL VOC; jurnal memakai Cityscapes 19 kelas). Keduanya diekspor ke ExecuTorch oleh react-native-executorch.');
  L.push('- **Jumlah thread "otomatis".** Thread inferensi diatur ExecuTorch dan tidak bisa dipaksa 1 inti dari aplikasi tanpa mengubah library native, sedangkan jurnal mengukur di 1 inti besar (§6.1.2). Hasil 1 thread karena itu tidak dilaporkan.');
  L.push('- **Cakupan waktu.** Waktu "Model" proyek mencakup praproses dan pascaproses (NMS atau ArgMax + pewarnaan), sedangkan jurnal melaporkan waktu jaringan.');
  L.push('- **Kelas yang ditampilkan.** Mode deteksi hanya menampilkan 13 barang meja kerja dari kelas COCO; ini saringan aplikasi dan tidak mengubah model.');
  L.push('');

  efficiencySection(L, sessions, profiles, batteryTests);

  // 5. Catatan manual
  L.push('## 5. Catatan pengujian (isi manual)');
  L.push('');
  L.push('- Varian A71 (SM-A715F Snapdragon 730 / 5G Exynos 980), versi Android: ');
  L.push('- Build (release/debug), suhu ruangan, ponsel dingin di awal sesi? ');
  L.push('- Mode deteksi: barang yang diuji dan hasilnya (terdeteksi/terlewat/salah kelas, kestabilan kotak): ');
  L.push('- Mode segmentasi: adegan yang diuji dan hasil visual (kontur tepat/meleset, kelas benar/salah): ');
  L.push('- Jarak dan pencahayaan yang diuji: ');
  L.push('- Masalah yang ditemui (galat, kamera, unduhan model): ');
  L.push('');
  return L.join('\n');
}

async function fetchJsonSafe(url, fallback) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return fallback;
    return await res.json();
  } catch {
    return fallback;
  }
}

if (process.argv[1] && process.argv[1].endsWith('make_report.mjs')) {
  const args = process.argv.slice(2);
  const oi = args.indexOf('-o');
  const out = oi >= 0 ? args.splice(oi, 2)[1] : 'laporan-a71.md';
  if (args.length === 0) {
    console.error('Pemakaian: node scripts/make_report.mjs sesi*.json [profil/*.json ...] [-o laporan.md]');
    process.exit(1);
  }
  const all = args.map((p) => JSON.parse(readFileSync(p, 'utf8')));
  const profiles = all.filter((x) => x.kind === 'profile');
  const batteryTests = all.filter((x) => x.kind === 'battery-test');
  // Sesi dari berkas JSON yang dibagikan aplikasi dan dari log `session` yang ditangkap skrip profil.
  const sessions = [];
  for (const s of [...all.filter((x) => !x.kind), ...profiles.flatMap((p) => p.sessions ?? []), ...batteryTests.flatMap((b) => b.sessions ?? [])]) {
    if (!sessions.some((x) => x.startedAt === s.startedAt)) sessions.push(s);
  }
  sessions.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));

  const needYoloDet = sessions.some((s) => modeOf(s) === 'deteksi-yolo');
  const needYoloSeg = sessions.some((s) => modeOf(s) === 'segmentasi-instans');
  const yoloMetrics = {
    det: needYoloDet ? await fetchJsonSafe(YOLO_METRICS_URLS.det, YOLO_METRICS_FALLBACK.det) : YOLO_METRICS_FALLBACK.det,
    seg: needYoloSeg ? await fetchJsonSafe(YOLO_METRICS_URLS.seg, YOLO_METRICS_FALLBACK.seg) : YOLO_METRICS_FALLBACK.seg,
  };
  writeFileSync(out, buildReport(sessions, profiles, batteryTests, yoloMetrics));
  console.log(`Laporan ditulis ke ${out} (${sessions.length} sesi, ${profiles.length} profil, ${batteryTests.length} uji energi)`);
}

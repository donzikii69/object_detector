#!/usr/bin/env node
// Membuat laporan sederhana (Markdown) dari berkas JSON hasil sesi yang dibagikan aplikasi.
// Pemakaian: node scripts/make_report.mjs sesi1.json [sesi2.json ...] [-o laporan-a71.md]
// Sesi mode deteksi (SSDLite) dan mode segmentasi (LR-ASPP) boleh dicampur; laporan memisahkannya.
import { readFileSync, writeFileSync } from 'node:fs';

const f0 = (n) => (Number.isFinite(n) ? n.toFixed(0) : '–');
const f1 = (n) => (Number.isFinite(n) ? n.toFixed(1) : '–');

/** Mode dari ID model di JSON sesi. */
export function modeOf(s) {
  const m = String(s.model ?? '');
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
  segmentasi: {
    title: 'Mode segmentasi: LR-ASPP + MobileNetV3-Large (PASCAL VOC)',
    model: 'LR-ASPP + MobileNetV3-Large, INT8, masukan 256×256',
    timing: '"Model" = praproses + inferensi + ArgMax + pewarnaan di dalam `segmentWorklet`.',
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

export function buildReport(sessions) {
  const L = [];
  L.push('# Laporan Sederhana: MobileNetV3 Real-Time di Samsung Galaxy A71');
  L.push('');
  L.push('Dasar: Howard dkk. (2019), *Searching for MobileNetV3*, ICCV 2019, hlm. 1314–1324. Mode deteksi menerapkan §6.3 (SSDLite + MobileNetV3-Large, COCO); mode segmentasi menerapkan §6.4 (LR-ASPP + MobileNetV3-Large). Runtime: react-native-executorch (ExecuTorch, backend XNNPACK, CPU).');
  L.push('');
  if (sessions.length === 0) return L.concat('_Tidak ada sesi._', '').join('\n');
  const devices = [...new Set(sessions.map((s) => `${s.device} (Android ${s.osVersion})`))];
  L.push(`Perangkat pada data: ${devices.join('; ')}.`);
  const debug = sessions.filter((s) => s.buildType === 'debug').length;
  if (debug > 0) L.push(`\n> **Peringatan:** ${debug} dari ${sessions.length} sesi berasal dari build *debug*. Angkanya jauh lebih lambat dan tidak boleh dipakai sebagai hasil.`);
  L.push('');

  // 1. Hasil per mode
  L.push('## 1. Hasil per sesi');
  L.push('');
  const modes = ['deteksi', 'segmentasi', 'lain'].filter((m) => sessions.some((s) => modeOf(s) === m));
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
  if (sessions.some((s) => modeOf(s) === 'segmentasi')) {
    L.push('| Jurnal Tabel 8: LR-ASPP + MobileNetV3-Large (OS 16) | Pixel 3, float, 1 inti besar | 512×1024 | mIoU 72,6 (Cityscapes test) | 657 ms |');
    L.push('| Bobot torchvision `lraspp_mobilenet_v3_large` (dipakai proyek) | – | – | mIoU 57,9 (COCO val2017, subset VOC) | – |');
    for (const s of sessions.filter((x) => modeOf(x) === 'segmentasi')) {
      L.push(`| **Pengukuran ini (segmentasi)** | ${s.device}, ExecuTorch XNNPACK INT8, thread ${s.threads ?? '–'} | ${s.inputSize}px | tidak dihitung | model ${f0(s.segmentMeanMs)} ms / total ${f0(s.totalMeanMs)} ms |`);
    }
  }
  L.push('');
  L.push('Perangkat, runtime, jumlah thread, ukuran masukan, dan cakupan waktu berbeda antar baris, jadi bandingkan sebagai **orde besaran**, bukan selisih tepat.');
  L.push('');

  // 3. Catatan metodologi
  L.push('## 3. Catatan metodologi');
  L.push('');
  L.push('- **Akurasi tidak dihitung ulang di perangkat.** Aplikasi tidak punya label ground truth, sehingga mAP (deteksi) dan mIoU (segmentasi) tidak diukur. Angka akurasi di tabel 2 berasal dari jurnal dan dari dokumentasi torchvision.');
  L.push('- **Bobot berasal dari torchvision, bukan dari penulis jurnal.** Deteksi: `ssdlite320_mobilenet_v3_large` (COCO). Segmentasi: `lraspp_mobilenet_v3_large` (COCO, subset 21 kelas PASCAL VOC; jurnal memakai Cityscapes 19 kelas). Keduanya diekspor ke ExecuTorch oleh react-native-executorch.');
  L.push('- **Jumlah thread "otomatis".** Thread inferensi diatur ExecuTorch dan tidak bisa dipaksa 1 inti dari aplikasi tanpa mengubah library native, sedangkan jurnal mengukur di 1 inti besar (§6.1.2). Hasil 1 thread karena itu tidak dilaporkan.');
  L.push('- **Cakupan waktu.** Waktu "Model" proyek mencakup praproses dan pascaproses (NMS atau ArgMax + pewarnaan), sedangkan jurnal melaporkan waktu jaringan.');
  L.push('- **Kelas yang ditampilkan.** Mode deteksi hanya menampilkan 13 barang meja kerja dari kelas COCO; ini saringan aplikasi dan tidak mengubah model.');
  L.push('');

  // 4. Catatan manual
  L.push('## 4. Catatan pengujian (isi manual)');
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

if (process.argv[1] && process.argv[1].endsWith('make_report.mjs')) {
  const args = process.argv.slice(2);
  const oi = args.indexOf('-o');
  const out = oi >= 0 ? args.splice(oi, 2)[1] : 'laporan-a71.md';
  if (args.length === 0) {
    console.error('Pemakaian: node scripts/make_report.mjs sesi1.json [sesi2.json ...] [-o laporan.md]');
    process.exit(1);
  }
  const sessions = args.map((p) => JSON.parse(readFileSync(p, 'utf8')));
  writeFileSync(out, buildReport(sessions));
  console.log(`Laporan ditulis ke ${out} (${sessions.length} sesi)`);
}

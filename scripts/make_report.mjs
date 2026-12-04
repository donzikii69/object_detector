#!/usr/bin/env node
// Membuat laporan sederhana (Markdown) dari berkas JSON hasil sesi yang dibagikan aplikasi.
// Pemakaian: node scripts/make_report.mjs sesi1.json [sesi2.json ...] [-o laporan-a71.md]
import { readFileSync, writeFileSync } from 'node:fs';

const f0 = (n) => (Number.isFinite(n) ? n.toFixed(0) : '–');
const f1 = (n) => (Number.isFinite(n) ? n.toFixed(1) : '–');

export function buildReport(sessions) {
  const L = [];
  L.push('# Laporan Sederhana: Deteksi Barang Meja Kerja Real-Time di Samsung Galaxy A71');
  L.push('');
  L.push('Dasar: Howard dkk. (2019), *Searching for MobileNetV3*, ICCV 2019 (detektor SSDLite dengan backbone MobileNetV3-Large). Runtime: react-native-executorch (XNNPACK, CPU), model FP32 320×320 berbobot torchvision (COCO). Aplikasi hanya menampilkan 13 kelas barang meja kerja.');
  L.push('');
  if (sessions.length === 0) return L.concat('_Tidak ada sesi._', '').join('\n');
  const devices = [...new Set(sessions.map((s) => `${s.device} (Android ${s.osVersion})`))];
  L.push(`Perangkat pada data: ${devices.join('; ')}.`);
  const debug = sessions.filter((s) => s.buildType === 'debug').length;
  if (debug > 0) L.push(`\n> **Peringatan:** ${debug} dari ${sessions.length} sesi berasal dari build *debug*. Angkanya jauh lebih lambat dan tidak boleh dipakai sebagai hasil.`);
  L.push('');
  L.push('## 1. Hasil per sesi');
  L.push('');
  L.push('| Masukan | Durasi (dtk) | Bingkai | FPS | Model rata² (ms) | Model P50 | Model P95 | Model maks | Resize GPU (ms) | UI (ms) | Total rata² (ms) | Total P95 |');
  L.push('|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const s of sessions) {
    L.push(`| ${s.inputSize}px | ${s.durationS} | ${s.frames} | ${f1(s.fpsMean)} | ${f1(s.segmentMeanMs)} | ${f1(s.segmentP50Ms)} | ${f1(s.segmentP95Ms)} | ${f1(s.segmentMaxMs)} | ${f1(s.resizeMeanMs)} | ${f1(s.uiMeanMs)} | ${f1(s.totalMeanMs)} | ${f1(s.totalP95Ms)} |`);
  }
  L.push('');
  L.push('"Model" = praproses + inferensi + NMS di dalam `detectObjectsWorklet` (field JSON `segment*`). "UI" = serah-terima worklet → JS ditambah penyaringan kelas. Waktu menggambar kotak di layar tidak diukur.');
  L.push('');
  L.push('## 2. Perbandingan');
  L.push('');
  L.push('| Sumber | Perangkat | Ukuran / kondisi | Waktu |');
  L.push('|---|---|---|---|');
  L.push('| Jurnal (Howard dkk., 2019), tabel deteksi SSDLite | (isi manual dari jurnal) | 320×320 | (isi manual) |');
  for (const s of sessions) L.push(`| **Pengukuran ini** | ${s.device} | ${s.inputSize}px, model rata² / total rata² | ${f0(s.segmentMeanMs)} ms / ${f0(s.totalMeanMs)} ms |`);
  L.push('');
  L.push('Ukuran masukan dan isi "pipeline" berbeda antar baris, jadi bandingkan sebagai orde besaran, bukan selisih tepat.');
  L.push('');
  L.push('## 3. Kualitas deteksi');
  L.push('');
  L.push('Aplikasi tidak punya label ground truth, jadi mAP tidak dihitung di perangkat. Angka acuan: box mAP 21,3 pada COCO val2017 (bobot torchvision `ssdlite320_mobilenet_v3_large`). Pengamatan visual diisi manual di bawah.');
  L.push('');
  L.push('## 4. Catatan pengujian (isi manual)');
  L.push('');
  L.push('- Varian A71 (SM-A715F Snapdragon 730 / 5G Exynos 980), versi Android: ');
  L.push('- Build (release/debug), suhu ruangan, ponsel dingin di awal sesi? ');
  L.push('- Barang yang diuji dan hasilnya (terdeteksi/terlewat/salah kelas, kestabilan kotak antar bingkai): ');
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

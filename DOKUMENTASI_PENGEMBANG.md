# Dokumentasi Pengembang: Seg Lite

Dokumen ini adalah referensi teknis untuk pengembang yang akan melanjutkan proyek. Isinya menjelaskan cara aplikasi berjalan dari awal sampai akhir, letak semua berkas yang berkaitan dengan model AI, cara model diunduh, dimuat, dan dipanggil, serta cara mengubah atau memperluas aplikasi dengan aman.

Dokumen lain:
- [`PANDUAN.md`](PANDUAN.md): cara kerja untuk pengguna + tutorial pemakaian.
- [`README.md`](README.md): ringkasan + cara build.
- [`INTERPRETASI_JURNAL.md`](INTERPRETASI_JURNAL.md): kesesuaian dengan jurnal.

---

## Daftar isi

1. [Ringkasan](#1-ringkasan)
2. [Teknologi dan versi](#2-teknologi-dan-versi)
3. [Struktur folder](#3-struktur-folder)
4. [Arsitektur runtime](#4-arsitektur-runtime)
5. [Model AI: letak berkas, unduhan, pemuatan, pemanggilan](#5-model-ai-letak-berkas-unduhan-pemuatan-pemanggilan)
6. [Pipeline per bingkai](#6-pipeline-per-bingkai)
7. [Pascaproses dan tampilan](#7-pascaproses-dan-tampilan)
8. [Pengukuran, diagnosa, dan log](#8-pengukuran-diagnosa-dan-log)
9. [Konfigurasi dan build](#9-konfigurasi-dan-build)
10. [Pengujian](#10-pengujian)
11. [Cara mengubah dan memperluas](#11-cara-mengubah-dan-memperluas)
12. [Riwayat masalah dan solusinya](#12-riwayat-masalah-dan-solusinya)
13. [Batasan yang diketahui dan pekerjaan lanjutan](#13-batasan-yang-diketahui-dan-pekerjaan-lanjutan)
14. [Rujukan](#14-rujukan)

---

## 1. Ringkasan

**Seg Lite** adalah aplikasi Android (Expo / React Native) yang menjalankan model visi komputer **sepenuhnya di HP**, secara real-time dari kamera belakang. Dasar ilmiahnya jurnal Howard dkk. (2019), *Searching for MobileNetV3* (`fileJurnal.pdf`).

Aplikasi punya dua mode kamera:

| Mode | Layar | Model | Bagian jurnal | Tampilan |
|---|---|---|---|---|
| **Deteksi** (bawaan) | `src/LiveScreen.tsx` | SSDLite320 + MobileNetV3-Large, COCO, FP32 | §6.3 | Kotak + label untuk 13 barang meja kerja |
| **Segmentasi** | `src/SegmentScreen.tsx` | LR-ASPP + MobileNetV3-Large, PASCAL VOC, INT8 | §6.4 | Kotak + label dari area segmentasi (21 kelas VOC) |

Status pengujian di perangkat (Samsung Galaxy A71, Android 13):
- **Sudah terbukti di HP:** aplikasi terbuka, beranda dan navigasi berjalan, dan jalur kamera → worklet → model berjalan dengan LR-ASPP (±4 bingkai/dtk). Mode deteksi SSDLite juga sudah dipakai pengguna.
- **Belum diuji di HP pada versi terakhir:** tampilan kotak di mode segmentasi dan tombol pindah mode. Lihat bagian 13.

Tidak ada server. Internet hanya dipakai sekali per model untuk mengunduh berkas model dari Hugging Face.

---

## 2. Teknologi dan versi

| Paket | Versi | Peran | Catatan |
|---|---|---|---|
| `expo` | ~57.0.28 | Kerangka aplikasi, prebuild, EAS | SDK 57 |
| `react-native` | 0.86.3 | UI native | New Architecture + Hermes (selalu aktif di SDK 57) |
| `react` | 19.2.3 | | |
| `react-native-executorch` | **0.11.1** | Runtime model (ExecuTorch) + hook + daftar model | Inti AI; lihat bagian 5 |
| `react-native-vision-camera` | 5.2.4 | Kamera + frame output | |
| `react-native-vision-camera-resizer` | 5.2.4 | Resize/rotasi/konversi YUV→RGB di GPU | |
| `react-native-vision-camera-worklets` | 5.2.4 | Menjalankan worklet per bingkai | |
| `react-native-worklets` | **0.10.1** (dipin) | Runtime worklet, `scheduleOnRN` | Harus masuk rentang Expo 57 (`^0.10.0`) dan executorch (`>=0.10.0 <0.14.0`) |
| `react-native-reanimated` | 4.5.1 | Tidak dipakai langsung | **Wajib ada**: Skia 2.6.2 memanggil Reanimated saat diimpor |
| `@shopify/react-native-skia` | 2.6.2 | Tidak dipakai di layar saat ini | Tetap dipasang; dulu untuk overlay masker. Menghapusnya mengubah build native |
| `react-native-nitro-modules` | 0.37.2 | Fondasi VisionCamera v5 | |
| `react-native-blob-util` | ^0.25.0 | Dipakai executorch untuk unduh/cache model | |
| `react-native-device-info` | ^15.0.2 | Nama HP & versi aplikasi | |
| `expo-keep-awake`, `expo-status-bar`, `react-native-safe-area-context` | | Utilitas UI | |
| `expo-build-properties` | ~57.0.22 | `minSdkVersion`, `buildArchs` | |
| `typescript` | ~6.0.3 | | TS 6: `types: ["node"]` wajib di `tsconfig.json` |
| `tsx` | ^4 | Menjalankan tes unit di Node | |

> ⚠️ Jangan menaikkan versi `react-native-worklets`, `react-native-executorch`, atau VisionCamera tanpa mengecek rentang peer dependency satu sama lain. Ketidakcocokan versi pernah membuat `npm ci` di EAS gagal (bagian 12).

---

## 3. Struktur folder

```
Implementasi/
├── App.tsx                      Titik masuk UI: navigasi beranda / deteksi / segmentasi
├── index.ts                     registerRootComponent(App)
├── app.json                     Konfigurasi Expo (paket, izin, arsitektur, iOS)
├── eas.json                     Profil build EAS (preview → APK) + env RNET_TARGET
├── package.json                 Dependensi, skrip npm, konfigurasi fitur executorch
├── babel.config.js              Preset Expo + plugin react-native-worklets (wajib terakhir)
├── metro.config.js              Konfigurasi Metro bawaan Expo
├── tsconfig.json                TypeScript strict
├── .easignore                   Berkas yang tidak diunggah ke EAS
├── src/
│   ├── HomeScreen.tsx           Beranda: penjelasan, cara pakai, daftar barang, tombol Mulai
│   ├── LiveScreen.tsx           MODE DETEKSI: kamera + SSDLite + kotak + HUD + rekam
│   ├── SegmentScreen.tsx        MODE SEGMENTASI: kamera + LR-ASPP + kotak area + HUD + rekam
│   ├── labels.ts                13 kelas meja kerja (COCO→Indonesia) + 21 nama VOC
│   ├── palette.ts               Warna kelas, colormap segmentasi, peta warna→kelas
│   ├── segmentation.ts          RGBA → peta kelas → area terhubung → kotak; porsi kelas
│   ├── geometry.ts              Persegi model → koordinat layar; ukuran bingkai tegak
│   ├── session.ts               Perekam sesi 60 dtk → ringkasan JSON
│   ├── stats.ts                 mean, persentil, jendela geser, penghitung FPS
│   ├── diagnostics.ts           Penghitung bingkai/hasil/galat + keputusan log
│   ├── theme.ts                 Warna UI
│   └── *.test.ts                Tes unit (Node, tanpa HP)
├── scripts/
│   ├── logcat.mjs               `npm run log:android`: log HP via USB, disaring & diwarnai
│   ├── profile_android.mjs      `npm run profile:android`: profil efisiensi (CPU, memori, suhu, energi) via adb
│   ├── profile_lib.mjs          Parser & ringkasan untuk profil dan laporan (murni, dites)
│   └── make_report.mjs          Laporan Markdown: sesi + profil + uji energi + pembanding jurnal
├── android/, ios/               HASIL `npx expo prebuild`. Jangan diedit manual (diabaikan git & EAS)
├── node_modules/                Termasuk pustaka native ExecuTorch (bagian 5.2)
└── *.md, fileJurnal.pdf         Dokumentasi & jurnal
```

> `android/` dan `ios/` dibuat ulang dari `app.json` setiap `npx expo prebuild`. Perubahan native harus lewat `app.json` / config plugin, bukan dengan mengedit folder ini.

---

## 4. Arsitektur runtime

### 4.1 Navigasi dan siklus hidup layar

Navigasi memakai state sederhana di `App.tsx`, tanpa pustaka navigasi:

```ts
type Screen = 'home' | 'live' | 'seg';
{screen === 'home' && <HomeScreen onStart={() => setScreen('live')} />}
{screen === 'live' && <LiveScreen onBack={…'home'} onSwitchMode={…'seg'} />}
{screen === 'seg'  && <SegmentScreen onBack={…'home'} onSwitchMode={…'live'} />}
```

Hanya satu layar yang ter-*mount* dalam satu waktu. Ini disengaja:
- **Saat layar kamera di-mount:** minta izin kamera, mulai unduh/muat model (hook executorch), lalu aktifkan kamera dan `useKeepAwake()`.
- **Saat di-unmount** (kembali ke beranda atau ganti mode): hook executorch memanggil `dispose()` pada model sehingga memori native dilepas, kamera berhenti, interval HUD dibersihkan, dan rekaman yang berjalan dibatalkan.
- Akibatnya **hanya satu model yang ada di memori**: SSDLite atau LR-ASPP, tidak pernah keduanya.

`setTelemetryEnabled(false)` dipanggil sekali di `App.tsx` untuk mematikan event unduhan anonim dari library.

### 4.2 Tiga konteks eksekusi

| Konteks | Apa yang berjalan di sana | Catatan |
|---|---|---|
| **Thread JS** (React) | Render UI, hook, `onResult`/`onStatus`, pascaproses kotak, HUD, sesi | Jangan dibebani pekerjaan berat per piksel bila bisa dihindari |
| **Runtime worklet kamera** (thread VisionCamera, nama runtime seperti `com.margelo.nitro.camera.utils.IdentifiableExecutor`) | Fungsi `onFrame` di `useFrameOutput`: resize GPU, panggil model **sinkron**, kirim hasil | Hanya boleh memanggil fungsi ber-`'worklet'` atau fungsi library yang memang worklet |
| **`ExecuTorchDefaultRuntime`** (runtime worklet milik executorch) | Memuat model (`loadModel`) agar thread JS tidak membeku | Dibuat oleh `react-native-executorch/src/core/runtime.ts` |

Perpindahan antar konteks:
- Thread kamera → JS: `scheduleOnRN(fn, data)` dari `react-native-worklets`. Bersifat asinkron; data disalin.
- JS → thread kamera: closure worklet menangkap nilai (misalnya `resizer`, `segmentWorklet`, `colormap`) saat render.

### 4.3 Diagram alur data

```
                ┌──────────────── Thread kamera (worklet) ────────────────┐
Kamera (YUV) ──►│ resizer.resize(frame)  → RGB uint8 HWC persegi           │
                │ model*Worklet(input)   → hasil (deteksi / RGBA kelas)    │
                │ uprightSize(...)       → ukuran bingkai tegak            │
                │ scheduleOnRN(onResult, {...})                            │
                └───────────────────────────────┬─────────────────────────┘
                                                ▼
                ┌──────────────────── Thread JS ──────────────────────────┐
                │ onResult: saring/olah hasil → setState                   │
                │ render: <Camera/> + kotak & label (View) + HUD           │
                │ setInterval 250 ms: HUD, diagnosa, penutup sesi rekam    │
                └──────────────────────────────────────────────────────────┘
```

---

## 5. Model AI: letak berkas, unduhan, pemuatan, pemanggilan

### 5.1 Daftar model

| | Mode deteksi | Mode segmentasi |
|---|---|---|
| Konstanta di kode | `models.objectDetection.SSDLITE320_MOBILENET_V3_LARGE.XNNPACK_FP32` (`src/LiveScreen.tsx`, `MODEL`) | `models.semanticSegmentation.LRASPP_MOBILENET_V3_LARGE.XNNPACK_INT8` (`src/SegmentScreen.tsx`, `MODEL`) |
| ID di JSON sesi | `ssdlite320-mobilenet-v3-large-xnnpack-fp32` | `lraspp-mobilenet-v3-large-xnnpack-int8` |
| Hook | `useObjectDetector(MODEL)` | `useSemanticSegmenter(MODEL)` |
| Fungsi per bingkai | `detectObjectsWorklet(input, { confidenceThreshold })` | `segmentWorklet(input, colormap)` |
| URL berkas `.pte` | `https://huggingface.co/software-mansion/react-native-executorch-ssdlite320-mobilenet-v3-large/resolve/v0.10.0/xnnpack/ssdlite320_mobilenet_v3_large_xnnpack_fp32.pte` | `https://huggingface.co/software-mansion/react-native-executorch-lraspp/resolve/v0.10.0/xnnpack/lraspp_mobilenet_v3_large_xnnpack_int8.pte` |
| Asal bobot | torchvision `ssdlite320_mobilenet_v3_large` (COCO) | torchvision `lraspp_mobilenet_v3_large` (COCO, subset 21 kelas VOC) |
| Presisi / backend | FP32 / XNNPACK (CPU) | INT8 / XNNPACK (CPU) |
| Ukuran perkiraan | ±14 MB | ±4 MB |
| Masukan dari aplikasi | RGB uint8 HWC **320×320** (`INPUT_SIZE`) | RGB uint8 HWC **256×256** (`INPUT_SIZE`) |
| Praproses di library | resize *stretch* ke resolusi model, skala piksel ×1/255 | resize *stretch*, normalisasi ImageNet |
| Label | `COCO_CLASSES` (91 indeks termasuk `background`/`N/A`) | `PASCAL_VOC_LABELS` (21) |
| Keluaran | Array `{ label, confidence, box: { xmin, ymin, xmax, ymax } }` dalam piksel masukan, setelah NMS | `{ buffer: { data: Uint8Array RGBA, width, height } }` seukuran masukan, setelah ArgMax + pewarnaan |
| Ambang/NMS | skor ≥ 0,4 (`CONFIDENCE` di aplikasi; bawaan model 0,5), NMS IoU 0,55 (bawaan model) | – |

Definisi lengkap model ada di `node_modules/react-native-executorch/src/models.ts`. Cari `SSDLITE320_MOBILENET_V3_LARGE_OPTS` dan `LRASPP_MOBILENET_V3_LARGE_OPTS` untuk label, normalisasi, dan ambang bawaan.

### 5.2 Di mana berkas-berkas AI berada

| Apa | Lokasi | Keterangan |
|---|---|---|
| **Berkas model `.pte`** | **Tidak ada di repo.** Diunduh saat runtime dari URL di 5.1 | Format ExecuTorch (PyTorch yang diekspor) |
| Cache model di HP (Android) | `/storage/emulated/0/Android/data/com.example.seglite/files/react-native-executorch/<hash>_<nama>.pte` | Folder *external files* privat aplikasi. `<hash>` = djb2 dari URL (lihat `cachePathFor` di `node_modules/react-native-executorch/src/fetcher/fetcher.ts`) |
| Cache model di iOS | `<DocumentDir>/react-native-executorch/…` | iOS belum diuji |
| Pustaka native ExecuTorch (Android) | `node_modules/react-native-executorch/third-party/android/libs/executorch/arm64-v8a/libexecutorch.so` dan `libxnnpack_executorch_backend.so` | Diunduh oleh postinstall `scripts/download-libs.js` saat `npm install` / `npm ci` |
| Header C++ ExecuTorch | `node_modules/react-native-executorch/third-party/include/` | Dipakai saat kompilasi modul native |
| Kode C++ jembatan (JSI) | `node_modules/react-native-executorch/cpp/` (`core/model.cpp` memuat `executorch::extension::Module` dalam mode Mmap) | Dikompilasi saat build Android lewat CMake |
| Kode JS/TS library | `node_modules/react-native-executorch/src/` (`hooks/`, `extensions/cv/tasks/`, `fetcher/`, `core/`) | Rujukan perilaku hook & task |
| Konfigurasi pustaka native yang diunduh | `package.json` → `"react-native-executorch": { "features": ["semanticSegmentation"] }` | Fitur ini menurunkan backend XNNPACK (+CoreML iOS) dan OpenCV, yang cukup untuk **kedua** model. Jangan menambah `objectDetection` kecuali perlu Vulkan |
| Target unduhan pustaka di EAS | `eas.json` → `build.preview.env.RNET_TARGET = "android-arm64-v8a"` | Hanya pustaka Android arm64 yang diunduh (berkas iOS/x86_64 dilewati) |

Pustaka `.so` dimuat oleh library saat runtime (`loadLibrary("executorch")` lebih dulu, lalu `libRnExecutorch.so`). Urutan ini penting karena SONAME `libexecutorch.so` adalah `libexecutorch_jni.so`.

### 5.3 Alur unduh dan cache

```
useObjectDetector(MODEL) / useSemanticSegmenter(MODEL)
  └─ useResourceDownload(config)          node_modules/…/src/hooks/useResourceDownload.ts
       └─ download(config, { onProgress }) node_modules/…/src/fetcher/fetcher.ts
            • cari semua URL di config, cek cache (cachePathFor = djb2(url)_nama)
            • cache ada → langsung pakai (tanpa jaringan)
            • cache tidak ada → unduh (bisa dilanjutkan bila terputus), lalu rename ke cache
            • onProgress(0..1) → downloadProgress = progress × 100  ← SKALA 0–100
       → resource = config dengan modelPath diganti jalur lokal
```

Hal penting:
- **`downloadProgress` berskala 0–100**, bukan 0–1. Fase model di aplikasi dihitung dengan `downloadProgress < 100 ? 'unduh' : 'memuat'`.
- **Cache bertahan saat APK diperbarui.** Untuk mengunduh ulang: Pengaturan → Aplikasi → Seg Lite → Penyimpanan → Hapus data, atau `forceDownload: true` di opsi hook (`useObjectDetector(MODEL, { forceDownload: true })`).
- Opsi lain hook: `preventLoad: true` untuk menunda unduh/muat.
- Galat unduhan muncul sebagai `error` dari hook (ditampilkan "Gagal memuat model").

### 5.4 Alur pemuatan

```
useModel(createObjectDetector | createSemanticSegmenter, resource)   …/src/hooks/useModel.ts
  └─ create*(config)                     …/src/extensions/cv/tasks/objectDetection.ts | semanticSegmentation.ts
       ├─ wrapAsync(loadModel)(modelPath)   → dijalankan di ExecuTorchDefaultRuntime
       ├─ validateSpec(model.schema, …)     → cek bentuk tensor masuk/keluar model
       │     deteksi: in f32(1,3,H,W) → out boxes f32(N,4), scores f32(N), classes f32(N)
       │     segmentasi: in f32(1,3,H,W) → out f32(1,K,H,W) (atau peta indeks int32)
       ├─ alokasi tensor keluaran statis + preprocessor gambar
       └─ return { detectObjects, detectObjectsWorklet, dispose }
                 { segment, segmentWorklet, dispose }
  • model siap → isReady = true; galat → error
  • unmount / config berubah → dispose() (memori native dilepas)
```

### 5.5 Cara pemanggilan per bingkai

Model dipanggil **sinkron di thread kamera** dengan versi `*Worklet`. Versi async (`detectObjects`, `segment`) ada, tetapi tidak dipakai untuk kamera.

**Mode deteksi** (`src/LiveScreen.tsx`, di dalam `onFrame`):

```ts
const input: ImageBuffer = {
  data: new Uint8Array(resized.getPixelBuffer()), // RGB uint8, HWC
  width: INPUT_SIZE, height: INPUT_SIZE,          // 320
  format: 'rgb', layout: 'hwc',
};
const found = detectObjectsWorklet(input, { confidenceThreshold: CONFIDENCE }); // 0.4
// found[i] = { label: 'mouse', confidence: 0.87, box: { format: 'xyxy', xmin, ymin, xmax, ymax } } (piksel 0..320)
```

Hasilnya dipetakan **inline** ke objek polos ternormalisasi 0..1 (`x = xmin / INPUT_SIZE`, …), lalu dikirim lewat `scheduleOnRN(onResult, {...})`.

**Mode segmentasi** (`src/SegmentScreen.tsx`):

```ts
const out = segmentWorklet(input, colormap);   // input 256×256 RGB
// out.buffer.data = Uint8Array RGBA 256×256; warna tiap piksel = warna kelasnya (latar = alpha 0)
```

`colormap` dibuat sekali di thread JS dengan `makeColormap(labels, 255)` (`src/palette.ts`). Kelas ke-i diberi warna `classRgb(i)`, sehingga warna dapat dibalik menjadi indeks kelas di thread JS dengan `colorKeyToClass` (bagian 7).

> Model executorch punya pengaman `ResourceBusy`: model tidak boleh dipanggil dua kali bersamaan. Karena `dropFramesWhileBusy: true`, bingkai baru dibuang selama model masih bekerja, jadi kondisi itu tidak terjadi.

---

## 6. Pipeline per bingkai

Langkah yang sama untuk kedua layar; perbedaannya hanya di langkah 4 dan 7.

1. **`useFrameOutput({ pixelFormat: 'yuv', dropFramesWhileBusy: true, onFrame })`.** VisionCamera memanggil `onFrame(frame)` di thread kamera untuk setiap bingkai yang tidak dibuang.
2. **Cek kesiapan.** Bila `resizer` atau fungsi model belum ada, kirim status `skip` (`scheduleOnRN(onStatus, 'skip', 'resizer=…, model=…')`), lalu `frame.dispose()`.
3. **`resizer.resize(frame)`** (`useResizer({ width, height, channelOrder: 'rgb', dataType: 'uint8', scaleMode: 'cover', pixelLayout: 'interleaved' })`). Di GPU, bingkai diputar ke orientasi tegak, persegi tengah dipotong, lalu diubah ke RGB uint8 HWC.
4. **Panggil model** (5.5) dan ukur waktunya dengan `performance.now()`.
5. **`uprightSize(frame.width, frame.height, frame.orientation)`** (`src/geometry.ts`). Fungsi ini ber-`'worklet'` karena dipanggil di thread kamera.
6. **`scheduleOnRN(onResult, {...})`.** Hasil + `frameW/frameH` + `resizeMs`/`modelMs` + `sentAtMs` dikirim ke thread JS.
7. **`onResult` (thread JS):**
   - Deteksi: saring 13 kelas meja (`deskClassIndex`), *clamp* koordinat, urutkan menurut skor, batasi 10 (`MAX_BOXES`), lalu `setDetections`.
   - Segmentasi: `classMapFromRgba(data, 256, 2, keyToClass)` → `componentsFromClassMap(map)` → `setOverlay`; `classShares(map, 4)` → legenda.
   - Keduanya mencatat statistik (FPS, jendela waktu) dan sampel sesi.
8. **`catch (e)`.** Galat dikirim ke HUD/log sebagai `${stage}: ${pesan}`, dengan `stage` ∈ `resize | buffer | deteksi | segment | kirim`.
9. **`finally`.** `resized?.dispose(); frame.dispose();` wajib dijalankan agar buffer kamera tidak bocor.

### Aturan wajib di dalam worklet

- **Setiap fungsi buatan sendiri yang dipanggil di `onFrame` harus diberi direktif `'worklet';`** di baris pertama badannya. Tanpa itu muncul galat `[Worklets] Tried to synchronously call a Remote Function`. Contoh: `uprightSize` di `src/geometry.ts`.
- **Lebih aman menulis pemetaan hasil secara inline** di dalam worklet (seperti di `LiveScreen`) daripada memanggil helper dari modul lain.
- **Fungsi JS biasa hanya boleh dipanggil lewat `scheduleOnRN`** (asinkron), misalnya `onResult` dan `onStatus`.
- **Nilai yang ditangkap closure worklet disalin saat render.** Bila berubah (misalnya model selesai dimuat), worklet dibuat ulang otomatis oleh hook.

---

## 7. Pascaproses dan tampilan

### 7.1 Modul

| Berkas | Fungsi utama | Dipakai oleh |
|---|---|---|
| `src/labels.ts` | `DESK_CLASSES` (13 × `{ coco, name }`), `deskClassIndex(cocoLabel)` (1-based atau `undefined`), `deskClassName(i)`; `VOC_NAMES_ID` (21), `vocClassName(i)` | Deteksi, segmentasi, beranda |
| `src/palette.ts` | `classRgb(i)`: warna HSL sudut emas (i × 137,5°); `makeColormap(labels, alpha)`; `colorKeyToClass(n)`: `Map<0xRRGGBB, kelas>` | Semua |
| `src/segmentation.ts` | `classMapFromRgba(data, size, step, keyToClass)`: hanya warna yang **cocok persis** dihitung, sehingga piksel tepi hasil interpolasi jadi latar; `componentsFromClassMap(map, { minAreaFrac = 0.01, maxComponents = 8 })`: BFS 4-tetangga yang menghasilkan kotak ternormalisasi + luas; `classShares(map, k)` | Segmentasi |
| `src/geometry.ts` | `modelSquareOnScreen(uprightW, uprightH, viewW, viewH)`: posisi persegi model di layar (pratinjau `cover`); `uprightSize(…)` ('worklet') | Kedua layar |

### 7.2 Sistem koordinat

1. Bingkai kamera → (resizer) persegi tengah `INPUT_SIZE × INPUT_SIZE`.
2. Hasil model → koordinat **ternormalisasi 0..1 relatif terhadap persegi itu** (`x, y, w, h`).
3. `rect = modelSquareOnScreen(frameW, frameH, layarW, layarH)` memberi posisi persegi di layar, karena pratinjau kamera juga memakai `resizeMode="cover"`.
4. Posisi kotak di layar: `left = rect.x + x·rect.w`, `top = rect.y + y·rect.h`, `width = w·rect.w`, `height = h·rect.h`.

Bila kotak bergeser dari objek, periksa `orientationSource="interface"` pada `<Camera>` dan `src/geometry.ts` lebih dulu.

### 7.3 Komponen kotak

- `DetectionBox` (`src/LiveScreen.tsx`) dan `AreaBox` (`src/SegmentScreen.tsx`) berupa `View` absolut dengan `borderWidth: 2`, `borderRadius: 4`, dan warna `classRgb(kelas)`.
- Label (tinggi `LABEL_H = 20`) diletakkan di atas sisi kiri atas kotak. Bila `top < LABEL_H`, label pindah ke dalam kotak.
- Warna teks label hitam atau putih, menurut luminans warna (`textOn`).
- Semua lapisan kotak memakai `pointerEvents="none"` agar tidak menghalangi tombol.

---

## 8. Pengukuran, diagnosa, dan log

### 8.1 HUD dan sesi

- Statistik dihitung di thread JS (`src/stats.ts`):
  - `FpsCounter` = jumlah hasil dalam 1 detik terakhir;
  - `RollingWindow(60)` = rata-rata & P95 dari 60 bingkai terakhir.
- HUD diperbarui tiap 250 ms lewat `setInterval` di masing-masing layar.
- **Rekam 60 dtk** (`src/session.ts`, `SessionRecorder`):
  - 2 detik pertama dibuang (`warmupS = 2`);
  - `summarize(meta)` menghasilkan `SessionSummary`;
  - tombol **Bagikan hasil (JSON)** memanggil `Share.share`.
- Field JSON (dirinci di `PANDUAN.md` §1.7):
  - `model`, `inputSize`, `device`, `osVersion`, `buildType`, `threads` (selalu `"otomatis"`);
  - `frames`, `fpsMean`;
  - `resizeMeanMs`, `segment*Ms` (= waktu model untuk **kedua** mode; nama lama dipertahankan agar format tidak berubah), `uiMeanMs`, `total*Ms`.

### 8.2 Diagnosa (`src/diagnostics.ts`)

- `Diagnostics.record(kind, now, msg)` menghitung `result | skip | error` dan mengembalikan baris log yang layak ditulis:
  - bingkai pertama, hasil pertama, perubahan alasan *skip*, dan tiap pesan galat **unik** (maksimal 50).
- `snapshot()` dipakai untuk baris diagnosa HUD (`Kamera N/dtk · Hasil · Lewati · Galat · Model …`).
- `summary()` menghasilkan ringkasan log, paling sering tiap 5 detik dan hanya bila angkanya berubah.
- `describeError(e)` menyertakan `code` dari `RnExecuTorchError`, misalnya `[LOAD_FAILED]`.

### 8.3 Log

- Semua pesan aplikasi diawali `[SegLite]` (mode segmentasi: `[SegLite] [seg]`) dan ditulis lewat `console.log/warn/error`. Build release tetap meneruskannya ke logcat dengan tag `ReactNativeJS`.
- **`npm run log:android -- --start`** (`scripts/logcat.mjs`):
  - memeriksa `adb` dan status HP, membersihkan log, membuka aplikasi;
  - mengikuti log proses aplikasi (PID dilacak ulang tiap 2 dtk + deteksi `Start proc`) dan crash native (`DEBUG` F, `AndroidRuntime`);
  - opsi `--all` untuk semua log aplikasi.
- Cadangan manual: `adb logcat -d -b main,crash | grep -E "SegLite|AndroidRuntime|FATAL"`.

### 8.4 Laporan (`scripts/make_report.mjs`)

```bash
node scripts/make_report.mjs sesi-1.json sesi-2.json -o laporan-a71.md
```

- Sesi dikelompokkan per mode (`modeOf`: `ssdlite` → deteksi, `lraspp` → segmentasi).
- Laporan memuat pembanding jurnal (Tabel 6 dan Tabel 8) dan catatan metodologi.
- `buildReport(sessions)` diekspor, sehingga bisa dipakai dari skrip lain.

---

### 8.5 Profil efisiensi (`scripts/profile_android.mjs`, `scripts/profile_lib.mjs`)

Protokol pemakaian untuk laporan ada di `PANDUAN.md` → "Mengukur efisiensi untuk laporan (USB)". Bagian ini menjelaskan cara kerjanya.

**Log dari aplikasi** (di interval HUD `LiveScreen`/`SegmentScreen`):
- `[SegLite] perf mode=<deteksi|segmentasi> fps=<n> model=<ms> p95=<ms> total=<ms>`, tiap 5 dtk saat model sudah menghasilkan;
- `[SegLite] session {…JSON SessionSummary…}`, sekali saat Rekam 60 dtk selesai. Isinya sama dengan JSON tombol Bagikan.

**Mode profil biasa** (`--label`, `--duration`, `--out`):

| Data | Perintah adb | Frekuensi |
|---|---|---|
| Offset jam HP ↔ komputer | `date +%s` | sekali (presisi ±1 dtk) |
| CPU (inti) | `/proc/<pid>/stat` (utime+stime) ÷ `CLK_TCK` ÷ waktu nyata | 1 dtk |
| RSS | `/proc/<pid>/status` | 1 dtk |
| Daya live | `/sys/class/power_supply/battery/{current_now,voltage_now}` (satuan ditebak) | 1 dtk; **tidak valid saat dicas** |
| Level, suhu baterai, status cas | `dumpsys battery` | 5 dtk |
| Suhu CPU/kulit, status thermal | `dumpsys thermalservice` | 5 dtk |
| PSS, Native Heap | `dumpsys meminfo <pid>` | 10 dtk |
| perf & session | `adb logcat -v epoch ReactNativeJS:I` (buffer diperbesar `-G 16M`) | berkelanjutan |
| Berkas model | `ls -l …/files/react-native-executorch/` | sekali |

- **Keluaran:** `profil/<label>-<waktu>.json` (`kind: "profile"`, `device`, `startMs`/`endMs` dalam jam HP, `samples[]`, `perf[]`, `sessions[]`, `models[]`, `summary`) dan `.csv` (satu baris per detik).

**Mode uji energi** (`--battery-test --minutes N --capacity-mah 4500`):
1. Reset `batterystats`, bersihkan logcat, dan catat level/suhu awal.
2. Tunggu HP hilang dari `adb devices` (kabel dicabut), lalu tunggu muncul lagi.
3. Ambil level/suhu akhir, `dumpsys batterystats` (estimasi mAh UID aplikasi), dan `logcat -d` (perf & session selama uji).
4. Energi = Δlevel × kapasitas × 3,85 V.
- **Keluaran:** `kind: "battery-test"`.

**Laporan** (`make_report.mjs`):
- Menerima berkas sesi, profil, dan uji energi sekaligus. Sesi juga diambil dari `profile.sessions[]` / `battery-test.sessions[]` (deduplikasi menurut `startedAt`).
- `pairSessions` memasangkan sesi dengan profil yang tumpang-tindih ≥ 50%, lalu meringkas sampel profil dalam jendela sesi (tanpa 2 dtk warm-up).
- Daya bersih memakai profil/uji berlabel `idle`.

**Batasan yang perlu diingat:**
- `current_now`/`voltage_now` dan `thermalservice` bisa berbeda format antar vendor. Parser ada di `profile_lib.mjs` dan perlu disesuaikan bila A71 menampilkan format lain.
- Resolusi level baterai 1%.

## 9. Konfigurasi dan build

### 9.1 Berkas konfigurasi

| Berkas | Isi penting |
|---|---|
| `app.json` | `android.package = com.example.seglite`; izin `CAMERA`; `expo-build-properties` → `minSdkVersion 26`, `buildArchs ["arm64-v8a"]` (tidak ada x86_64, sehingga emulator tidak didukung); `orientation: portrait`; iOS `deploymentTarget 17.0` (syarat executorch) + `NSCameraUsageDescription`; `extra.eas.projectId` + `owner` (ditulis `eas init`) |
| `eas.json` | `cli.appVersionSource: local`; profil `preview`: `distribution: internal`, `android.buildType: apk`, `env.RNET_TARGET: android-arm64-v8a` |
| `.easignore` | `node_modules`, `/android`, `/ios`, `.expo`, `.DS_Store` tidak diunggah; EAS menjalankan `npm ci` + prebuild sendiri |
| `babel.config.js` | `plugins: ['react-native-worklets/plugin']`, **harus entri terakhir**. Plugin inilah yang mengubah fungsi ber-`'worklet'` |
| `tsconfig.json` | `strict`, `noUncheckedIndexedAccess`, `types: ["node"]` |
| `package.json` | skrip `typecheck`, `test`, `log:android`; konfigurasi `react-native-executorch.features` |

### 9.2 Build

**EAS (dipakai selama ini; tidak butuh Android SDK di komputer):**

```bash
npm install
eas login
EAS_NO_VCS=1 eas init                                   # sekali; menulis projectId
EAS_NO_VCS=1 eas build -p android --profile preview      # hasil: APK internal
```

- `EAS_NO_VCS=1` dulu diperlukan karena folder belum repo git. Folder ini sekarang sudah repo git: tanpa `EAS_NO_VCS`, EAS akan memakai berkas yang di-*commit*, jadi pastikan perubahan sudah di-commit atau tetap pakai `EAS_NO_VCS=1`.
- Keystore dibuat dan disimpan EAS. APK berikutnya bisa dipasang di atas yang lama.
- Image EAS memakai Node 22 + **npm 10**. Lockfile harus lolos `npm ci` dengan npm 10.

**Lokal lewat USB** (butuh JDK 17, Android SDK + NDK; belum disiapkan di komputer pengembang saat ini):

```bash
npm install
npx expo prebuild -p android
npx expo run:android --variant release
```

Kunci tanda tangan EAS dan lokal berbeda, jadi berpindah cara build mengharuskan uninstall aplikasi.

Tidak bisa memakai Expo Go, karena aplikasi memakai modul native.

---

## 10. Pengujian

| Perintah | Isi |
|---|---|
| `npm test` | Tes unit Node (`tsx --test src/**/*.test.ts scripts/*.test.mjs`): `geometry`, `stats`, `palette` (warna + label meja), `diagnostics`, `segmentation`, `profile_lib` (parser adb & ringkasan). Tidak menyentuh kamera/model |
| `npm run typecheck` | `tsc --noEmit` |
| Uji di HP | Pasang APK release → baris diagnosa HUD + `npm run log:android -- --start` |

Kamera, model, dan worklet **tidak bisa diuji di Node**; logika yang bisa diuji sengaja dipisahkan ke modul murni (`segmentation.ts`, `geometry.ts`, `stats.ts`, `diagnostics.ts`, `labels.ts`).

---

## 11. Cara mengubah dan memperluas

### 11.1 Menambah/mengurangi barang meja kerja

Edit `DESK_CLASSES` di `src/labels.ts`. Nilai `coco` harus **persis** sama dengan nama di `COCO_CLASSES` (`node_modules/react-native-executorch/src/constants.ts`), misalnya `'cell phone'`, `'dining table'`, `'potted plant'`. Urutan array menentukan warna. Beranda dan tes `palette.test.ts` ikut memakai daftar ini.

### 11.2 Mengubah ambang atau jumlah kotak

Di `src/LiveScreen.tsx`:
- `CONFIDENCE`: ambang skor; turunkan untuk lebih banyak deteksi, naikkan untuk lebih sedikit salah deteksi;
- `MAX_BOXES`: jumlah kotak maksimal.

NMS IoU bisa diubah lewat opsi `iouThreshold` di panggilan `detectObjectsWorklet`. Untuk segmentasi, ubah `minAreaFrac`/`maxComponents` di pemanggilan `componentsFromClassMap`.

### 11.3 Mengganti model deteksi

Tersedia di `models.objectDetection` (lihat `node_modules/react-native-executorch/src/models.ts`), misalnya `RFDETR_NANO.XNNPACK_INT8` atau `YOLO26.NANO.SIZE_384.XNNPACK_INT8`. Langkah:
1. Ganti `MODEL`, `MODEL_ID`, dan `INPUT_SIZE` (samakan dengan resolusi model, misalnya 384).
2. **Periksa label.** YOLO26 memakai `COCO_CLASSES_YOLO` (80 kelas, tanpa `N/A`), sedangkan nama kelasnya umumnya sama. Pastikan `deskClassIndex` masih cocok.
3. **Periksa `features` di `package.json`.** Fitur `semanticSegmentation` sudah mencakup XNNPACK + OpenCV, cukup untuk varian XNNPACK. Varian Vulkan/QNN butuh fitur lain, dan itu **mengubah pustaka native yang diunduh**.
4. Build ulang (model baru akan diunduh saat pertama dipakai).

### 11.4 Menambah mode/layar baru

Ikuti pola `SegmentScreen`:
1. Buat layar terpisah dengan props `onBack` + `onSwitchMode`.
2. Tambahkan nilai baru ke `type Screen` di `App.tsx`.
3. Salin bagian izin/diagnosa/HUD/sesi.

Layar terpisah menjamin hanya satu model aktif dan perubahan tidak memengaruhi mode lain.

### 11.5 Mengubah ukuran masukan

`INPUT_SIZE` mengatur ukuran keluaran resizer. Model SSDLite tetap bekerja di 320 (library melakukan resize *stretch*), jadi ukuran lain tidak mempercepat model. Untuk segmentasi, ukuran lebih kecil mempercepat pascaproses di JS, tetapi detail berkurang.

### 11.6 Checklist sebelum build

- [ ] Fungsi baru yang dipanggil di `onFrame` sudah diberi `'worklet'`.
- [ ] `frame.dispose()` dan `resized?.dispose()` tetap di `finally`.
- [ ] Versi paket tidak dinaikkan sembarangan (bagian 2).
- [ ] `npm test` / `npm run typecheck` (opsional, tetapi disarankan).
- [ ] Bila mengubah dependensi: lockfile diperbarui dan lolos `npm ci` dengan npm 10.

---

## 12. Riwayat masalah dan solusinya

| Gejala | Penyebab | Solusi (sudah diterapkan) |
|---|---|---|
| `pod install` gagal: executorch butuh deployment target lebih tinggi | Podspec executorch mensyaratkan iOS 17 | `ios.deploymentTarget: "17.0"` di `app.json` |
| `npm ci` di EAS gagal (`Missing: react-native-worklets@…`) | worklets 0.13 di luar rentang Expo 57; npm 10 menyelesaikan peer opsional berbeda dari npm 11 | Pin `react-native-worklets` ke **0.10.1** |
| Aplikasi release langsung tertutup saat dibuka | `@shopify/react-native-skia` 2.6.2 memanggil `Rea.createWorkletRuntime` saat diimpor (`useVideoLoading.js`), sedangkan Reanimated tidak terpasang → `JavascriptException: react-native-reanimated is not installed!` | Pasang `react-native-reanimated` 4.5.1 |
| Teks "Mengunduh model… xx%" tidak terlihat | `downloadProgress` berskala 0–100, tetapi kode memperlakukannya 0–1 | Kondisi diganti `downloadProgress < 100` |
| Kamera menyala, FPS 0, galat diam | `catch {}` kosong menelan galat di worklet | Diagnosa HUD + log `[SegLite]` (`src/diagnostics.ts`) |
| `Galat: kirim: [Worklets] Tried to synchronously call a Remote Function` | `uprightSize` (fungsi JS biasa) dipanggil di thread kamera | Tambah `'worklet';` di `uprightSize` |
| `npm ci` di EAS gagal: HTTP 500 dari GitHub untuk `core-ios.tar.gz` | Postinstall executorch mengunduh pustaka semua platform | `RNET_TARGET=android-arm64-v8a` di `eas.json`; ulangi build bila GitHub 5xx |
| "Mengunduh model…" tidak muncul setelah update | Cache model bertahan saat APK diperbarui | Normal; hapus data aplikasi untuk mengulang |
| Masker warna dinilai tidak jelas | Keputusan UI | Kedua mode memakai kotak + label |

---

## 13. Batasan yang diketahui dan pekerjaan lanjutan

- **Kelas terbatas pada dataset.**
  - Deteksi hanya mengenal kelas COCO: tumbler tidak ada (muncul sebagai botol/gelas), "Meja" = *dining table*, dan lampu/kipas/rak/headset tidak dikenali.
  - Segmentasi hanya mengenal 21 kelas VOC.
  - Untuk barang lain perlu melatih ulang model (di luar aplikasi), lalu mengekspornya ke `.pte`.
- **Hanya persegi tengah** bingkai yang dianalisis (sisi atas/bawah layar portrait tidak).
- **SSDLite FP32.** Library tidak menyediakan varian INT8 untuk model ini.
- **Thread inferensi tidak bisa diatur dari JS.** ExecuTorch memilih otomatis. Mengubahnya butuh menambal C++ (`_unsafe_reset_threadpool`), yang berisiko dan belum tentu efektif karena `libexecutorch.so` dan `libxnnpack_executorch_backend.so` punya salinan threadpool masing-masing.
- **Kotak segmentasi** dibentuk dari area terhubung, sehingga objek sekelas yang bersentuhan bisa tergabung.
- **Belum diuji:** tampilan kotak mode segmentasi dan tombol pindah mode di HP (versi terakhir), iOS, serta RAM/suhu (pembanding: `adb shell dumpsys meminfo com.example.seglite`).
- **Skia** terpasang tetapi tidak dipakai layar mana pun. Menghapusnya (beserta Reanimated) akan menyederhanakan build, tetapi mengubah native dan perlu diuji ulang.
- **Ide lanjutan:** pelacakan objek antarbingkai agar kotak tidak berkedip; pilihan ambang di UI; mode model lain (YOLO26/RF-DETR) untuk perbandingan.

---

## 14. Rujukan

- Jurnal: Howard dkk. (2019), *Searching for MobileNetV3*, ICCV, hlm. 1314–1324 (`fileJurnal.pdf`).
- `INTERPRETASI_JURNAL.md`: pemetaan jurnal ↔ proyek dan perbedaannya.
- `PANDUAN.md`: cara kerja untuk pengguna, tutorial, pemecahan masalah, log USB.
- `README.md`: ringkasan dan cara build.
- Kode library: `node_modules/react-native-executorch/src/`
  - `models.ts`: daftar model + URL;
  - `hooks/`: `useObjectDetector`, `useSemanticSegmenter`, `useResourceDownload`, `useModel`;
  - `extensions/cv/tasks/`: `objectDetection.ts`, `semanticSegmentation.ts`;
  - `fetcher/fetcher.ts`: unduh & cache;
  - `core/runtime.ts`: runtime worklet;
  - `scripts/download-libs.js`: pustaka native.
- Repo library: https://github.com/software-mansion/react-native-executorch

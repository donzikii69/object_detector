# Seg Lite — Deteksi Barang Meja Kerja Real-Time (Expo React Native)

Implementasi jurnal **Howard dkk. (2019), *Searching for MobileNetV3*** (ICCV 2019, hlm. 1314–1324): detektor objek **SSDLite** dengan backbone MobileNetV3-Large, dilatih ulang untuk 16 barang meja kerja (model v1), dijalankan di Android lewat [`react-native-executorch`](https://github.com/software-mansion/react-native-executorch) (MIT). Perangkat uji: Samsung Galaxy A71.

## Dokumentasi

📑 **Ringkasan presentasi** (jurnal, latar belakang, metode, hasil, dan kesimpulan penelitian; berbahasa Inggris): lihat [PRESENTATION_SUMMARY.pdf](PRESENTATION_SUMMARY.pdf).

📄 **Sumber jurnal:** Howard dkk., *Searching for MobileNetV3*, ICCV 2019 — [PDF (CVF Open Access)](https://openaccess.thecvf.com/content_ICCV_2019/papers/Howard_Searching_for_MobileNetV3_ICCV_2019_paper.pdf).

📚 **Dokumentasi jurnal (torchvision MobileNetV3):** [docs.pytorch.org/vision/0.27/models/mobilenetv3.html](https://docs.pytorch.org/vision/0.27/models/mobilenetv3.html).

Tidak ada AGPL, lisensi komersial, atau layanan berbayar. Satu-satunya jaringan: model deteksi [`model_v1.pte`](https://github.com/donzikii69/seg-lite-models/releases/download/v1/model_v1.pte) (±10 MB) diunduh sekali dari GitHub Release lalu tersimpan di perangkat, dan [`labels.json`](https://github.com/donzikii69/seg-lite-models/releases/download/v1/labels.json) diambil tiap kali mode deteksi dibuka. Model segmentasi LR-ASPP tetap diunduh dari Hugging Face.

> ⚠️ **Status:** jalur kamera → model sudah berjalan di A71 dengan model segmentasi LR-ASPP versi sebelumnya. Versi deteksi SSDLite ini **belum diuji di perangkat**.

## Kenapa ini lebih sederhana dari versi sebelumnya

Praproses, inferensi, dan NMS berjalan di C++ library (satu pemanggilan `detectObjectsWorklet`). Model v1 mengenali 16 barang meja kerja (`labels.json`, dipetakan ke nama Indonesia di `src/labels.ts`): buku, laptop, mouse, keyboard, monitor, HP, botol/tumbler, mug, gelas kopi, gunting, remote, lampu, headphone, pena, kalkulator, kacamata. Fitur `semanticSegmentation` di `package.json` tetap dipakai karena sudah mencakup backend XNNPACK + OpenCV yang dibutuhkan SSDLite; fitur `objectDetection` akan ikut mengunduh Vulkan yang tidak perlu. Tidak ada konversi model, graf yang ditambal, atau Skia di dalam worklet. Versi dependensi mengikuti Expo SDK 57 (React Native 0.86.3, Skia 2.6.2, Reanimated 4.5.1, worklets 0.10.1). `react-native-reanimated` wajib ada walaupun tidak dipakai langsung: Skia 2.6.2 memanggil Reanimated begitu diimpor (`useVideoLoading`), dan tanpa paket itu aplikasi release langsung tertutup saat dibuka. `react-native-worklets` sengaja dipin ke 0.10.1: versi itu masuk rentang Expo SDK 57 (`^0.10.0`) sekaligus `react-native-executorch` (`>=0.10.0 <0.14.0`); versi 0.13.0 yang dipakai sebelumnya berada di luar rentang Expo dan membuat `npm ci` dengan npm 10 (dipakai EAS) gagal. Aplikasi punya beranda dan dua mode kamera (deteksi dan segmentasi). Kamera dan model baru aktif setelah tombol **Mulai Deteksi** ditekan.

## Alur

```
Kamera (VisionCamera v5) → GPU resizer (putar tegak, potong persegi tengah, YUV→RGB uint8 320×320)
  → detectObjectsWorklet (SSDLite MobileNetV3-Large v1, XNNPACK CPU, NMS)     [thread worklet]
  → scheduleOnRN → saring 16 kelas meja kerja → kotak + label                 [thread JS]
```

Mode kedua (tombol **⇄ Segmentasi** di layar kamera) menerapkan LR-ASPP (§6.4 jurnal):

```
Kamera → GPU resizer (256×256) → segmentWorklet (LR-ASPP INT8, ArgMax, warna per kelas)   [thread worklet]
  → peta kelas → area terhubung per kelas → kotak + label                                  [thread JS]
```

Kedua mode berada di layar terpisah (`LiveScreen` dan `SegmentScreen`), dan hanya satu model yang dimuat dalam satu waktu.

## Menjalankan

Tidak bisa Expo Go (ada native module). A71 harus **Android 13** (pembaruan terakhirnya). Kedua cara di bawah menghasilkan APK **release** (debug jauh lebih lambat). Build dibatasi ke `arm64-v8a` (`buildArchs` di `app.json`), jadi emulator x86_64 tidak didukung.

### Opsi A: EAS Build (tanpa Android SDK di komputer)

Butuh akun Expo; kode proyek diunggah ke server Expo dan memakai kuota build.

```bash
npm install
eas login
EAS_NO_VCS=1 eas init             # sekali saja; menulis projectId ke app.json
EAS_NO_VCS=1 eas build -p android --profile preview
```

`EAS_NO_VCS=1` diperlukan selama folder ini bukan repo git. Profil `preview` di `eas.json` memasang `RNET_TARGET=android-arm64-v8a`, sehingga `react-native-executorch` hanya mengunduh pustaka native Android arm64 dari GitHub (tanpa berkas iOS/x86_64). Bila `npm ci` gagal karena GitHub mengembalikan galat 5xx, ulangi build beberapa menit kemudian. Setujui saat ditawari membuat keystore. Setelah selesai, buka URL build di A71 dan pasang APK-nya. Secara bawaan, siapa pun yang memiliki URL itu bisa mengunduh APK.

### Opsi B: build lokal lewat USB

Butuh JDK, Android SDK/NDK, dan USB debugging aktif.

```bash
npm install
npx expo prebuild -p android               # tanpa -p android, iOS (CocoaPods) ikut disiapkan
npx expo run:android --variant release
```

Kunci tanda tangan Opsi A dan B berbeda, jadi berpindah opsi mengharuskan uninstall aplikasi lebih dulu. iOS memerlukan minimal **iOS 17** (syarat `react-native-executorch`, diatur lewat `ios.deploymentTarget`).

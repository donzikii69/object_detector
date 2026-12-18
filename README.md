# Seg Lite — Real-Time Desk Object Detection (Expo React Native)

Implementation of **Howard et al. (2019), *Searching for MobileNetV3*** (ICCV 2019, pp. 1314–1324): an **SSDLite** object detector with a MobileNetV3-Large backbone, fine-tuned for 16 desk items (model v1), running on Android via [`react-native-executorch`](https://github.com/software-mansion/react-native-executorch) (MIT). Test device: Samsung Galaxy A71.

## 📱 Download & Try the App

Scan the QR code with your Android phone to download the APK, then install it:

<p align="center">
  <img src="assets/apps_download.png" alt="QR code to download the Seg Lite APK" width="250">
</p>

**Requirements:** an Android phone with an arm64-v8a CPU (Android 13 recommended). x86_64 emulators are not supported. Allow *Install unknown apps* when your phone asks. The detection model (~10 MB) is downloaded once on first launch, so you need an internet connection the first time.

**How to try it:** open the app → tap **Mulai Deteksi** (*Start Detection*) → allow camera access → point the camera at your desk. Tap **⇄ Segmentasi** (*Segmentation*) on the camera screen to switch to segmentation mode.

## Documentation

📑 **Explaination Summary** (paper, background, method, results, and conclusions of this study): see [Explain.pdf](Explain.pdf).

📄 **Journal source:** Howard et al., *Searching for MobileNetV3*, ICCV 2019 — [PDF (CVF Open Access)](https://openaccess.thecvf.com/content_ICCV_2019/papers/Howard_Searching_for_MobileNetV3_ICCV_2019_paper.pdf).

📚 **Journal documentation (torchvision MobileNetV3):** [docs.pytorch.org/vision/0.27/models/mobilenetv3.html](https://docs.pytorch.org/vision/0.27/models/mobilenetv3.html).

No AGPL, commercial licenses, or paid services. The only network access: the detection model [`model_v1.pte`](https://github.com/donzikii69/seg-lite-models/releases/download/v1/model_v1.pte) (~10 MB) is downloaded once from a GitHub Release and then stored on the device, and [`labels.json`](https://github.com/donzikii69/seg-lite-models/releases/download/v1/labels.json) is fetched every time detection mode is opened. The LR-ASPP segmentation model is still downloaded from Hugging Face.

> ✅ **Status:** the SSDLite v1 detection version has been tested on the Samsung A71 (release build): ~20.5 FPS with a 44.1 ms average model latency. The LR-ASPP segmentation mode runs at ~4.1 FPS. See section 7 of [README.md](README.md) and [`output_device/output_60scn.json`](output_device/output_60scn.json).

## Fine-tuning Notebook

📓 **Notebook:** [`notebook`](output_device/finetune_ssdlite_seg_lite.ipynb) — fine-tunes SSDLite320 + MobileNetV3-Large (§6.3 of the paper) from COCO pretrained weights, computes mAP@[.5:.95] and mAP@.5, then exports `model.pte` + `labels.json` for the app (ExecuTorch 1.4.1).

🖨️ **PDF version (with Colab output):** [`pdf_notebook`](output_device/finetune_ssdlite_seg_lite.ipynb%20-%20Colab.pdf).


## Why this is simpler than the previous version

Preprocessing, inference, and NMS run in the C++ library (a single `detectObjectsWorklet` call). Model v1 recognizes 16 desk items (`labels.json`, mapped to Indonesian names in `src/labels.ts`): book, laptop, mouse, keyboard, monitor, mobile phone, bottle/tumbler, mug, coffee cup, scissors, remote control, lamp, headphones, pen, calculator, glasses. The `semanticSegmentation` feature in `package.json` is still used because it already includes the XNNPACK + OpenCV backend that SSDLite needs; the `objectDetection` feature would also download Vulkan, which is not needed. There is no model conversion, no patched graph, and no Skia inside the worklet. Dependency versions follow Expo SDK 57 (React Native 0.86.3, Skia 2.6.2, Reanimated 4.5.1, worklets 0.10.1). `react-native-reanimated` is required even though it is not used directly: Skia 2.6.2 calls Reanimated as soon as it is imported (`useVideoLoading`), and without that package the release app closes immediately on launch. `react-native-worklets` is intentionally pinned to 0.10.1: that version falls within the range of both Expo SDK 57 (`^0.10.0`) and `react-native-executorch` (`>=0.10.0 <0.14.0`); version 0.13.0, used previously, is outside Expo's range and made `npm ci` with npm 10 (used by EAS) fail. The app has a home screen and two camera modes (detection and segmentation). The camera and the model only start after the **Mulai Deteksi** button is pressed.

## Pipeline

```
Camera (VisionCamera v5) → GPU resizer (rotate upright, center square crop, YUV→RGB uint8 320×320)
  → detectObjectsWorklet (SSDLite MobileNetV3-Large v1, XNNPACK CPU, NMS)     [worklet thread]
  → scheduleOnRN → filter 16 desk classes → boxes + labels                    [JS thread]
```

The second mode (the **⇄ Segmentasi** button on the camera screen) applies LR-ASPP (§6.4 of the paper):

```
Camera → GPU resizer (256×256) → segmentWorklet (LR-ASPP INT8, ArgMax, color per class)   [worklet thread]
  → class map → connected regions per class → boxes + labels                               [JS thread]
```

The two modes live on separate screens (`LiveScreen` and `SegmentScreen`), and only one model is loaded at a time.

## Running

Expo Go is not supported (the app uses native modules). The A71 must be on **Android 13** (its last update). Both options below produce a **release** APK (debug builds are much slower). The build is limited to `arm64-v8a` (`buildArchs` in `app.json`), so x86_64 emulators are not supported.

### Option A: EAS Build (no Android SDK on your computer)

Requires an Expo account; the project code is uploaded to Expo's servers and uses build quota.

```bash
npm install
eas login
EAS_NO_VCS=1 eas init             # once only; writes projectId to app.json
EAS_NO_VCS=1 eas build -p android --profile preview
```

`EAS_NO_VCS=1` is needed as long as this folder is not a git repository. The `preview` profile in `eas.json` sets `RNET_TARGET=android-arm64-v8a`, so `react-native-executorch` only downloads the Android arm64 native libraries from GitHub (no iOS/x86_64 files). If `npm ci` fails because GitHub returns a 5xx error, retry the build a few minutes later. Accept when offered to create a keystore. When the build finishes, open the build URL on the A71 and install the APK. By default, anyone with that URL can download the APK.

### Option B: local build over USB

Requires a JDK, the Android SDK/NDK, and USB debugging enabled.

```bash
npm install
npx expo prebuild -p android               # without -p android, iOS (CocoaPods) is prepared too
npx expo run:android --variant release
```

Options A and B use different signing keys, so switching between them requires uninstalling the app first. iOS requires at least **iOS 17** (a `react-native-executorch` requirement, set via `ios.deploymentTarget`).



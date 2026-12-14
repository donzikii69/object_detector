import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Platform, Pressable, Share, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import DeviceInfo from 'react-native-device-info';
import { useKeepAwake } from 'expo-keep-awake';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Camera, CommonResolutions, useCameraDevice, useCameraPermission, useFrameOutput, type Frame } from 'react-native-vision-camera';
import { useResizer, type GPUFrame } from 'react-native-vision-camera-resizer';
import { scheduleOnRN } from 'react-native-worklets';
import { models, useInstanceSegmenter, useObjectDetector, type InstanceSegmenterModel, type ObjectDetectorModel } from 'react-native-executorch';
import type { ImageBuffer } from 'react-native-executorch/cv';

import { describeError, Diagnostics, type DiagKind, type LogLevel } from './diagnostics';
import { boxOnScreen, labelBox, modelSquareOnScreen, uprightSize } from './geometry';
import { parseRemoteLabels, type ClassTable } from './labels';
import { MASK_ALPHA, MASK_GRID, paintMask } from './maskOverlay';
import { MaskOverlay } from './MaskCanvas';
import { SSDLITE, YOLO26N_SEG, type DetectorProfile } from './models';
import { classRgb } from './palette';
import { SessionRecorder, type SessionSummary } from './session';
import { FpsCounter, RollingWindow } from './stats';
import { BoxTracker, type DeskBox } from './tracking';
import { colors } from './theme';

const MAX_BOXES = 10;
const SESSION_SECONDS = 60;
const LABEL_H = 20;
const BUILD_TYPE = __DEV__ ? 'debug' : 'release';
/**
 * Resolusi bingkai untuk model. Rasionya harus sama dengan pratinjau (CameraX memakai 4:3 secara bawaan);
 * bila berbeda (mis. bawaan VisionCamera 16:9), area yang dilihat model tidak sama dengan yang tampil di layar
 * dan kotak meleset makin jauh dari tengah.
 */
const FRAME_RESOLUTION = CommonResolutions.VGA_4_3;
/** Build debug: tampilkan garis persegi yang dilihat model, untuk mengecek posisi kotak. */
const SHOW_MODEL_AREA = __DEV__;

/** Log ke logcat (tag ReactNativeJS); saring di terminal dengan `npm run log:android`. */
function log(level: LogLevel, msg: string) {
  console[level](`[SegLite] ${msg}`);
}

/** Satu deteksi mentah dari worklet: label COCO, skor, kotak ternormalisasi 0..1 terhadap persegi masukan. */
interface RawDetection {
  label: string;
  score: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Hasil satu bingkai dari worklet ke thread JS. */
interface Result {
  dets: RawDetection[];
  mask: Uint8Array | null;
  frameW: number;
  frameH: number;
  resizeMs: number;
  modelMs: number;
  sentAtMs: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Unduh `labels.json` (`string[]` atau `{ "labels": string[] }`) sekali saat layar dibuka. */
function useRemoteLabels(url: string) {
  const [labels, setLabels] = useState<string[] | null>(null);
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => {
    setLabels(null);
    setError(null);
    const controller = new AbortController();
    fetch(url, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`label HTTP ${res.status}`);
        return res.json();
      })
      .then((json: unknown) => setLabels(parseRemoteLabels(json)))
      .catch((e) => {
        if (controller.signal.aborted) return;
        setError(e instanceof Error ? e : new Error(String(e)));
      });
    return () => controller.abort();
  }, [url]);
  return { labels, error };
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

/** Teks hitam di atas warna terang, putih di atas warna gelap. */
function textOn([r, g, b]: [number, number, number]) {
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#000' : '#fff';
}

function DetectionBox({
  box,
  classes,
  area,
  view,
}: {
  box: DeskBox;
  classes: ClassTable;
  area: { x: number; y: number; w: number; h: number };
  view: { width: number; height: number };
}) {
  // Koordinat layar dipotong ke batas layar (persegi model bisa lebih lebar dari layar).
  const r = boxOnScreen(box, area, view.width, view.height);
  if (!r) return null;
  const rgb = classRgb(box.cls);
  const color = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
  // Label di atas sisi kiri atas kotak; bila tidak muat, di dalam kotak. Lebarnya dibatasi tepi kanan layar.
  const lb = labelBox(r, view.width, LABEL_H);
  return (
    <View pointerEvents="none" style={[styles.box, { left: r.x, top: r.y, width: r.w, height: r.h, borderColor: color }]}>
      <View style={[styles.boxLabel, { backgroundColor: color, top: lb.top, maxWidth: lb.maxWidth }]}>
        <Text style={[styles.boxLabelText, { color: textOn(rgb) }]} numberOfLines={1}>
          {classes.name(box.cls)}
        </Text>
      </View>
    </View>
  );
}

function BackButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable style={styles.back} onPress={onPress} hitSlop={8}>
      <Text style={styles.chipText}>← Beranda</Text>
    </Pressable>
  );
}

export interface LiveScreenProps {
  profile: DetectorProfile;
  onBack: () => void;
  onSwitchMode?: () => void;
  switchModeLabel?: string;
  onSwitchModel?: () => void;
}

export function LiveScreen({ profile, onBack, onSwitchMode, switchModeLabel = '⇄ Segmentasi', onSwitchModel }: LiveScreenProps) {
  useKeepAwake();
  const insets = useSafeAreaInsets();
  const { hasPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice('back');

  const inputSize = profile.inputSize;
  const confidence = profile.confidence;
  const isSegment = profile.task === 'segment';

  const [view, setView] = useState({ width: 0, height: 0 });
  const [active, setActive] = useState(true);
  const [detections, setDetections] = useState<{ boxes: DeskBox[]; mask: Uint8Array | null; frameW: number; frameH: number } | null>(null);
  const [hud, setHud] = useState({ fps: 0, modelMs: 0, modelP95: 0, totalMs: 0 });
  const [summary, setSummary] = useState<SessionSummary | null>(null);
  const [recording, setRecording] = useState(false);
  const diag = useRef(new Diagnostics()).current;
  const [diagView, setDiagView] = useState(() => diag.snapshot(0));

  const { labels, error: labelsError } = useRemoteLabels(profile.labelsUrl);
  // Selama label belum ada, model belum diunduh (preventLoad); config dikunci pada nilainya oleh library.
  const detConfig = useMemo<ObjectDetectorModel<'xyxy', string>>(
    () => ({
      modelPath: isSegment ? SSDLITE.modelPath : profile.modelPath,
      modelOpts: { ...(profile.detectorOpts ?? SSDLITE.detectorOpts!), labels: labels ?? [] },
    }),
    [isSegment, profile, labels],
  );
  const segConfig = useMemo<InstanceSegmenterModel<'xyxy', string>>(
    () => ({
      modelPath: isSegment ? profile.modelPath : YOLO26N_SEG.modelPath,
      modelOpts: { ...(profile.segmenterOpts ?? YOLO26N_SEG.segmenterOpts!), labels: labels ?? [] },
    }),
    [isSegment, profile, labels],
  );
  const detector = useObjectDetector(detConfig, { preventLoad: isSegment || labels === null });
  const segmenter = useInstanceSegmenter(segConfig, { preventLoad: !isSegment || labels === null });
  const activeHook = isSegment ? segmenter : detector;
  const { isReady, downloadProgress } = activeHook;
  const error = labelsError ?? activeHook.error;
  const detectObjectsWorklet = isSegment ? undefined : detector.detectObjectsWorklet;
  const segmentInstancesWorklet = isSegment ? segmenter.segmentInstancesWorklet : undefined;

  const { resizer } = useResizer({
    width: inputSize,
    height: inputSize,
    channelOrder: 'rgb',
    dataType: 'uint8',
    scaleMode: 'cover',
    pixelLayout: 'interleaved', // HWC, sesuai ImageBuffer
  });

  // Peta label -> RGB untuk mewarnai mask di worklet agar sama persis dengan warna kotak.
  const colorByLabel = useMemo(() => {
    const out: Record<string, readonly [number, number, number]> = {};
    for (const c of profile.classes.entries) {
      const idx = profile.classes.index(c.label);
      if (idx !== undefined) out[c.label] = classRgb(idx);
    }
    return out;
  }, [profile]);

  // Fase model untuk HUD dan log. downloadProgress dari library berskala 0–100.
  const modelPhase = error ? 'gagal' : isReady ? 'siap' : labels === null ? 'label' : downloadProgress < 100 ? 'unduh' : 'memuat';
  const modelLabel = modelPhase === 'unduh' ? `unduh ${Math.round(downloadProgress)}%` : modelPhase;

  // --- statistik HUD (di thread JS) ---
  const fps = useRef(new FpsCounter()).current;
  const modelWin = useRef(new RollingWindow(60)).current;
  const totalWin = useRef(new RollingWindow(60)).current;
  const recorder = useRef<SessionRecorder | null>(null);
  const startedIso = useRef('');
  const lastPerfLog = useRef(0);
  const tracker = useRef(new BoxTracker()).current;
  // Penghalusan bisa dimatikan dari layar untuk membandingkan; dibaca lewat ref agar `onResult` tidak dibuat ulang.
  const [smooth, setSmooth] = useState(true);
  const smoothRef = useRef(smooth);
  const toggleSmooth = () => {
    smoothRef.current = !smoothRef.current;
    tracker.reset();
    setSmooth(smoothRef.current);
  };

  const track = useCallback(
    (kind: DiagKind, msg?: string) => {
      for (const [level, line] of diag.record(kind, performance.now(), msg)) log(level, line);
    },
    [diag],
  );
  const onStatus = useCallback((kind: 'skip' | 'error', msg: string) => track(kind, msg), [track]);

  const onResult = useCallback(
    (r: Result) => {
      const t0 = performance.now();
      // Hanya barang meja kerja yang dikenal `profile.classes`; label lain dibuang.
      const boxes: DeskBox[] = [];
      for (const d of r.dets) {
        const cls = profile.classes.index(d.label);
        if (cls === undefined) continue;
        const x = clamp01(d.x);
        const y = clamp01(d.y);
        boxes.push({ cls, score: d.score, x, y, w: clamp01(d.x + d.w) - x, h: clamp01(d.y + d.h) - y });
      }
      // Haluskan antar-frame: kotak tidak loncat-loncat dan deteksi satu-frame tidak berkedip.
      const shown = (smoothRef.current ? tracker.update(boxes, t0) : boxes.sort((a, b) => b.score - a.score)).slice(0, MAX_BOXES);
      track('result');
      setDetections({ boxes: shown, mask: r.mask, frameW: r.frameW, frameH: r.frameH });

      const now = performance.now();
      const uiMs = Math.max(0, Date.now() - r.sentAtMs) + (now - t0);
      fps.tick(now);
      modelWin.push(r.modelMs);
      totalWin.push(r.resizeMs + r.modelMs + uiMs);
      // Nama field `segmentMs` dipertahankan agar format JSON sesi tetap sama; isinya waktu model.
      recorder.current?.add({ resizeMs: r.resizeMs, segmentMs: r.modelMs, uiMs }, now);
    },
    [fps, modelWin, totalWin, track, tracker, profile],
  );

  const frameOutput = useFrameOutput({
    targetResolution: FRAME_RESOLUTION,
    pixelFormat: 'yuv',
    dropFramesWhileBusy: true,
    onFrame(frame: Frame) {
      'worklet';
      const runDet = detectObjectsWorklet;
      const runSeg = segmentInstancesWorklet;
      if (!resizer || (isSegment ? !runSeg : !runDet)) {
        scheduleOnRN(onStatus, 'skip', `resizer=${resizer ? 'ada' : 'tidak'}, model=${(isSegment ? runSeg : runDet) ? 'ada' : 'tidak'}`);
        frame.dispose();
        return;
      }
      let resized: GPUFrame | undefined;
      let stage = 'resize';
      try {
        const t0 = performance.now();
        // 1) GPU: putar ke tegak, potong persegi tengah, YUV → RGB uint8 `inputSize×inputSize`.
        resized = resizer.resize(frame);
        stage = 'buffer';
        const input: ImageBuffer = {
          data: new Uint8Array(resized.getPixelBuffer()),
          width: inputSize,
          height: inputSize,
          format: 'rgb',
          layout: 'hwc',
        };
        const t1 = performance.now();
        // 2) Model: praproses + inferensi + NMS (serta ekstraksi mask bila mode segmentasi), sinkron di thread ini.
        stage = isSegment ? 'segment' : 'deteksi';
        const dets: RawDetection[] = [];
        let maskOut: Uint8Array | null = null;
        if (isSegment) {
          const found = runSeg!(input, { confidenceThreshold: confidence });
          const t2 = performance.now();
          stage = 'kirim';
          const rgba = new Uint8Array(MASK_GRID * MASK_GRID * 4);
          let painted = false;
          for (const d of found) {
            const b = d.box;
            const label = String(d.label);
            dets.push({
              label,
              score: d.confidence,
              x: b.xmin / inputSize,
              y: b.ymin / inputSize,
              w: (b.xmax - b.xmin) / inputSize,
              h: (b.ymax - b.ymin) / inputSize,
            });
            const rgb = colorByLabel[label];
            if (rgb) {
              paintMask(rgba, MASK_GRID, d.mask.data, d.mask.width, d.mask.height, b, rgb, MASK_ALPHA);
              painted = true;
            }
          }
          if (painted) maskOut = rgba;
          const up = uprightSize(frame.width, frame.height, frame.orientation);
          scheduleOnRN(onResult, {
            dets,
            mask: maskOut,
            frameW: up.w,
            frameH: up.h,
            resizeMs: t1 - t0,
            modelMs: t2 - t1,
            sentAtMs: Date.now(),
          });
        } else {
          const found = runDet!(input, { confidenceThreshold: confidence });
          const t2 = performance.now();
          stage = 'kirim';
          for (const d of found) {
            const b = d.box;
            dets.push({
              label: String(d.label),
              score: d.confidence,
              x: b.xmin / inputSize,
              y: b.ymin / inputSize,
              w: (b.xmax - b.xmin) / inputSize,
              h: (b.ymax - b.ymin) / inputSize,
            });
          }
          const up = uprightSize(frame.width, frame.height, frame.orientation);
          scheduleOnRN(onResult, {
            dets,
            mask: null,
            frameW: up.w,
            frameH: up.h,
            resizeMs: t1 - t0,
            modelMs: t2 - t1,
            sentAtMs: Date.now(),
          });
        }
      } catch (e) {
        // Jangan ditelan diam-diam: kirim ke HUD dan logcat. (Galat saat kamera dilepas juga lewat sini.)
        const m = (e as { message?: unknown } | null)?.message;
        scheduleOnRN(onStatus, 'error', `${stage}: ${String(m ?? e)}`);
      } finally {
        resized?.dispose();
        frame.dispose();
      }
    },
  });

  useEffect(() => {
    if (!hasPermission) requestPermission();
  }, [hasPermission, requestPermission]);

  // --- log transisi penting (terbaca lewat `npm run log:android`) ---
  useEffect(() => log('log', `izin kamera: ${hasPermission ? 'diberikan' : 'belum'}`), [hasPermission]);
  const deviceId = device?.id;
  useEffect(() => log(deviceId ? 'log' : 'warn', deviceId ? `kamera belakang: id ${deviceId}` : 'kamera belakang tidak ditemukan'), [deviceId]);
  const progressBucket = Math.floor(downloadProgress / 10) * 10;
  useEffect(() => {
    if (modelPhase === 'unduh') log('log', `mengunduh model ${progressBucket}%`);
  }, [modelPhase, progressBucket]);
  useEffect(() => {
    if (modelPhase === 'gagal') log('error', `model gagal: ${describeError(error)}`);
    else log('log', `model: ${modelPhase}`);
  }, [modelPhase, error]);
  useEffect(() => log('log', `resizer ${inputSize}px: ${resizer ? 'siap' : 'belum'}`), [inputSize, resizer]);
  const frameW = detections?.frameW ?? 0;
  const frameH = detections?.frameH ?? 0;
  useEffect(() => {
    if (!frameW || !frameH) return;
    // Pratinjau 4:3 → bingkai tegak 3:4. Rasio lain berarti kotak tidak akan pas dengan objek di layar.
    const ok = Math.abs(frameW / frameH - 3 / 4) < 0.01;
    log(ok ? 'log' : 'warn', `bingkai ${frameW}×${frameH}${ok ? '' : ' — rasio bukan 3:4, kotak bisa meleset dari pratinjau'}`);
  }, [frameW, frameH]);

  // Tombol Back Android kembali ke beranda (kamera ikut dimatikan saat layar ini dilepas).
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);

  // HUD 4 Hz dan penutup sesi rekam.
  useEffect(() => {
    const id = setInterval(() => {
      const now = performance.now();
      setHud({ fps: fps.fps(now), modelMs: modelWin.mean(), modelP95: modelWin.p95(), totalMs: totalWin.mean() });
      setDiagView(diag.snapshot(now));
      const sum = diag.summary(now);
      if (sum) log('log', sum);
      // Baris kinerja tiap 5 dtk untuk `npm run profile:android` (FPS & latensi selama uji panjang).
      if (now - lastPerfLog.current >= 5000 && modelWin.mean() > 0) {
        lastPerfLog.current = now;
        log(
          'log',
          `perf mode=${profile.key} fps=${fps.fps(now)} model=${modelWin.mean().toFixed(1)} p95=${modelWin.p95().toFixed(1)} total=${totalWin.mean().toFixed(1)}`,
        );
      }
      const rec = recorder.current;
      if (rec && rec.done(now)) {
        recorder.current = null;
        setRecording(false);
        const done = rec.summarize(
            {
              model: profile.modelId,
              inputSize: profile.inputSize,
              device: DeviceInfo.getModel(),
              osVersion: String(Platform.Version),
              buildType: BUILD_TYPE,
              note: '',
              threads: 'otomatis',
            },
            startedIso.current,
          );
        setSummary(done);
        // Satu baris JSON di logcat agar `npm run profile:android` menangkap hasil sesi tanpa tombol Bagikan.
        log('log', `session ${JSON.stringify(done)}`);
      }
    }, 250);
    return () => clearInterval(id);
  }, [fps, modelWin, totalWin, diag, profile]);

  const startSession = () => {
    setSummary(null);
    startedIso.current = new Date().toISOString();
    recorder.current = new SessionRecorder(performance.now(), SESSION_SECONDS);
    setRecording(true);
  };

  const rect = detections ? modelSquareOnScreen(detections.frameW, detections.frameH, view.width, view.height) : null;
  const legend = (detections?.boxes ?? []).slice(0, 4);
  const onLayout = (e: LayoutChangeEvent) => setView({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height });

  if (!hasPermission) {
    return (
      <View style={styles.center}>
        <Text style={styles.msg}>Izin kamera diperlukan.</Text>
        <Pressable style={styles.btn} onPress={() => requestPermission()}>
          <Text style={styles.btnText}>Berikan izin kamera</Text>
        </Pressable>
        <Text style={styles.sub}>Bila dialog tidak muncul lagi, aktifkan izin kamera di Pengaturan → Aplikasi → Seg Lite.</Text>
        <BackButton onPress={onBack} />
      </View>
    );
  }
  if (!device) {
    return (
      <View style={styles.center}>
        <Text style={styles.msg}>Kamera belakang tidak ditemukan.</Text>
        <BackButton onPress={onBack} />
      </View>
    );
  }

  return (
    <View style={styles.fill} onLayout={onLayout}>
      <Camera
        style={StyleSheet.absoluteFill}
        device={device}
        isActive={active}
        outputs={[frameOutput]}
        orientationSource="interface"
        resizeMode="cover"
      />

      {SHOW_MODEL_AREA && rect && (
        <View pointerEvents="none" style={[styles.modelArea, { left: rect.x, top: rect.y, width: rect.w, height: rect.h }]} />
      )}
      {detections?.mask && rect && <MaskOverlay rgba={detections.mask} grid={MASK_GRID} area={rect} />}
      {detections && rect && (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          {detections.boxes.map((b, i) => (
            <DetectionBox key={`${b.cls}-${i}`} box={b} classes={profile.classes} area={rect} view={view} />
          ))}
        </View>
      )}

      <View style={[styles.top, { top: insets.top + 8 }]} pointerEvents="box-none">
        <View style={styles.topBar} pointerEvents="box-none">
          <BackButton onPress={onBack} />
          <View style={styles.topActions} pointerEvents="box-none">
            <Pressable style={styles.back} onPress={toggleSmooth} hitSlop={8}>
              <Text style={styles.chipText}>Halus: {smooth ? 'on' : 'off'}</Text>
            </Pressable>
            {onSwitchModel && (
              <Pressable style={styles.back} onPress={onSwitchModel} hitSlop={8}>
                <Text style={styles.chipText}>Model: {profile.title}</Text>
              </Pressable>
            )}
            {onSwitchMode && (
              <Pressable style={styles.back} onPress={onSwitchMode} hitSlop={8}>
                <Text style={styles.chipText}>{switchModeLabel}</Text>
              </Pressable>
            )}
          </View>
        </View>
        <View style={styles.panel} pointerEvents="none">
          <Text style={styles.mode}>{profile.subtitle}</Text>
          <View style={styles.row}>
            <Metric label="FPS" value={String(hud.fps)} />
            <Metric label="Model" value={`${hud.modelMs.toFixed(0)} ms`} />
            <Metric label="Model P95" value={`${hud.modelP95.toFixed(0)} ms`} />
            <Metric label="Total" value={`${hud.totalMs.toFixed(0)} ms`} />
          </View>
          {legend.length > 0 && (
            <Text style={styles.legend} numberOfLines={1}>
              {legend.map((b) => `${profile.classes.name(b.cls)} ${Math.round(b.score * 100)}%`).join(' · ')}
            </Text>
          )}
          <Text style={styles.diag} numberOfLines={1}>
            Kamera {diagView.camFps}/dtk · Hasil {diagView.results} · Lewati {diagView.skips} · Galat {diagView.errors} · Model {modelLabel}
            {frameW > 0 ? ` · Bingkai ${frameW}×${frameH}` : ''}
          </Text>
          {diagView.lastError !== '' && (
            <Text style={styles.diagErr} numberOfLines={3}>
              Galat: {diagView.lastError}
            </Text>
          )}
          {diagView.lastError === '' && diagView.results === 0 && diagView.skips > 0 && (
            <Text style={styles.diagWarn} numberOfLines={2}>
              Dilewati: {diagView.lastSkip}
            </Text>
          )}
        </View>
      </View>

      {!isReady && !error && (
        <View style={styles.center} pointerEvents="none">
          <ActivityIndicator color={colors.accent} />
          <Text style={styles.msg}>
            {labels === null
              ? 'Mengunduh label…'
              : downloadProgress < 100
                ? `Mengunduh model… ${Math.round(downloadProgress)}%`
                : 'Memuat model…'}
          </Text>
        </View>
      )}
      {error && (
        <View style={styles.center}>
          <Text style={[styles.msg, { color: colors.bad }]}>Gagal memuat model: {describeError(error)}</Text>
          <Text style={styles.sub}>Butuh internet untuk label; unduhan model pertama ±{profile.downloadMb} MB.</Text>
          <BackButton onPress={onBack} />
        </View>
      )}

      <View style={[styles.bottom, { paddingBottom: insets.bottom + 10 }]}>
        {summary && (
          <View style={styles.panel}>
            <Text style={styles.sum}>
              Sesi {summary.durationS} dtk · {summary.frames} bingkai · {summary.fpsMean.toFixed(1)} FPS{'\n'}
              Model: {summary.segmentMeanMs.toFixed(0)} ms (P95 {summary.segmentP95Ms.toFixed(0)}) · Total: {summary.totalMeanMs.toFixed(0)} ms
              {BUILD_TYPE === 'debug' ? '\nBuild DEBUG: angka tidak valid, ukur dengan build release.' : ''}
            </Text>
            <Pressable style={styles.btn} onPress={() => Share.share({ message: JSON.stringify(summary, null, 2) })}>
              <Text style={styles.btnText}>Bagikan hasil (JSON)</Text>
            </Pressable>
          </View>
        )}
        <View style={styles.row}>
          <Pressable style={[styles.btn, { flex: 1 }]} disabled={!isReady || recording} onPress={startSession}>
            <Text style={styles.btnText}>{recording ? 'Merekam…' : `● Rekam ${SESSION_SECONDS} dtk`}</Text>
          </Pressable>
          <Pressable style={styles.chip} onPress={() => setActive((a) => !a)}>
            <Text style={styles.chipText}>{active ? '⏸' : '▶'}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#000' },
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  msg: { color: colors.text, textAlign: 'center', fontSize: 14 },
  sub: { color: colors.muted, textAlign: 'center', fontSize: 12 },
  top: { position: 'absolute', left: 10, right: 10, gap: 8 },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
  topActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'flex-end' },
  back: { backgroundColor: colors.panel, borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingVertical: 8, paddingHorizontal: 12 },
  bottom: { position: 'absolute', left: 10, right: 10, bottom: 0, gap: 8 },
  panel: { backgroundColor: colors.panel, borderRadius: 12, padding: 10, borderWidth: 1, borderColor: colors.border, gap: 8 },
  mode: { color: colors.accent, fontSize: 11, fontWeight: '700', textAlign: 'center' },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'space-between' },
  metric: { alignItems: 'center', flex: 1 },
  metricLabel: { color: colors.muted, fontSize: 10 },
  metricValue: { color: colors.text, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  legend: { color: colors.text, fontSize: 11, textAlign: 'center' },
  box: { position: 'absolute', borderWidth: 2, borderRadius: 4 },
  modelArea: { position: 'absolute', borderWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.5)' },
  boxLabel: { position: 'absolute', left: 0, height: LABEL_H, paddingHorizontal: 6, justifyContent: 'center', borderRadius: 4, maxWidth: 200 },
  boxLabelText: { fontSize: 12, fontWeight: '700' },
  diag: { color: colors.muted, fontSize: 10, textAlign: 'center', fontVariant: ['tabular-nums'] },
  diagErr: { color: colors.bad, fontSize: 11 },
  diagWarn: { color: colors.warn, fontSize: 11 },
  sum: { color: colors.text, fontSize: 12, lineHeight: 18 },
  btn: { backgroundColor: colors.accent, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 14, alignItems: 'center' },
  btnText: { color: '#04140D', fontWeight: '700' },
  chip: { backgroundColor: colors.panel, borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingVertical: 12, paddingHorizontal: 12 },
  chipText: { color: colors.text, fontWeight: '600' },
});

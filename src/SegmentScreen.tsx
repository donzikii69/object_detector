/**
 * Mode segmentasi semantik: LR-ASPP + MobileNetV3-Large (Howard dkk., 2019, §6.4), dilatih ulang untuk
 * kendaraan ODOL (`v1_odol`, masukan 256×256).
 *
 * Layar terpisah dari mode deteksi (`LiveScreen`) agar perubahan di sini tidak memengaruhi mode deteksi.
 * Hasil ditampilkan sebagai kotak (frame) pembatas tiap area terhubung per kelas + label nama di kiri atas kotak.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Platform, Pressable, Share, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import DeviceInfo from 'react-native-device-info';
import { useKeepAwake } from 'expo-keep-awake';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Camera, CommonResolutions, useCameraDevice, useCameraPermission, useFrameOutput, type Frame } from 'react-native-vision-camera';
import { useResizer, type GPUFrame } from 'react-native-vision-camera-resizer';
import { scheduleOnRN } from 'react-native-worklets';
import { useSemanticSegmenter } from 'react-native-executorch';
import type { ImageBuffer } from 'react-native-executorch/cv';

import { describeError, Diagnostics, type DiagKind, type LogLevel } from './diagnostics';
import { boxOnScreen, labelBox, modelSquareOnScreen, uprightSize } from './geometry';
import { odolLabelName } from './labels';
import { SEG_MODEL_ID, SEG_MODEL_URL, useRemoteLabels } from './odol';
import { classRgb, colorKeyToClass, makeColormap } from './palette';
import { classMapFromRgba, classShares, componentsFromClassMap, type Component } from './segmentation';
import { SessionRecorder, type SessionSummary } from './session';
import { FpsCounter, RollingWindow } from './stats';
import { colors } from './theme';

/**
 * Praproses model ODOL: normalisasi ImageNet sudah di dalam model, jadi aplikasi cukup memberi RGB 0..1.
 * (Opsi LR-ASPP bawaan library memakai normalisasi ImageNet di luar model, sehingga tidak bisa dipakai ulang.)
 */
const SEG_OPTS = {
  resizeMode: 'stretch',
  interpolation: 'linear',
  outInterpolation: 'linear',
  normalizeOpts: { alpha: 1 / 255, beta: 0 },
} as const;
const MODEL_ID = SEG_MODEL_ID;
/** Ukuran masukan (persegi) yang dihasilkan resizer; sama dengan ukuran ekspor model (256). */
const INPUT_SIZE = 256;
/** Alpha warna kelas dari model; hanya dipakai untuk membedakan piksel berkelas dari latar. */
const MASK_ALPHA = 255;
const SESSION_SECONDS = 60;
const LABEL_H = 20;
const BUILD_TYPE = __DEV__ ? 'debug' : 'release';

function log(level: LogLevel, msg: string) {
  console[level](`[SegLite] [seg] ${msg}`);
}

/** Hasil satu bingkai dari worklet ke thread JS. */
interface Result {
  data: Uint8Array;
  frameW: number;
  frameH: number;
  resizeMs: number;
  modelMs: number;
  sentAtMs: number;
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

function TopButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable style={styles.topBtn} onPress={onPress} hitSlop={8}>
      <Text style={styles.chipText}>{label}</Text>
    </Pressable>
  );
}

/** Teks hitam di atas warna terang, putih di atas warna gelap. */
function textOn([r, g, b]: [number, number, number]) {
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#000' : '#fff';
}

/** Kotak pembatas satu area segmentasi + nama kelas di kiri atas (gaya sama dengan mode deteksi). */
function AreaBox({
  comp,
  name,
  area,
  view,
}: {
  comp: Component;
  name: string;
  area: { x: number; y: number; w: number; h: number };
  view: { width: number; height: number };
}) {
  // Koordinat layar dipotong ke batas layar (persegi model bisa lebih lebar dari layar).
  const r = boxOnScreen(comp, area, view.width, view.height);
  if (!r) return null;
  const rgb = classRgb(comp.cls);
  const color = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
  // Label di atas sisi kiri atas kotak; bila tidak muat, di dalam kotak. Lebarnya dibatasi tepi kanan layar.
  const lb = labelBox(r, view.width, LABEL_H);
  return (
    <View pointerEvents="none" style={[styles.box, { left: r.x, top: r.y, width: r.w, height: r.h, borderColor: color }]}>
      <View style={[styles.label, { backgroundColor: color, top: lb.top, maxWidth: lb.maxWidth }]}>
        <Text style={[styles.labelText, { color: textOn(rgb) }]} numberOfLines={1}>
          {name}
        </Text>
      </View>
    </View>
  );
}

export function SegmentScreen({ onBack, onSwitchMode }: { onBack: () => void; onSwitchMode: () => void }) {
  useKeepAwake();
  const insets = useSafeAreaInsets();
  const { hasPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice('back');

  const [view, setView] = useState({ width: 0, height: 0 });
  const [active, setActive] = useState(true);
  const [overlay, setOverlay] = useState<{ comps: Component[]; frameW: number; frameH: number } | null>(null);
  const [legend, setLegend] = useState<[number, number][]>([]);
  const [hud, setHud] = useState({ fps: 0, modelMs: 0, modelP95: 0, totalMs: 0 });
  const [summary, setSummary] = useState<SessionSummary | null>(null);
  const [recording, setRecording] = useState(false);
  const diag = useRef(new Diagnostics()).current;
  const [diagView, setDiagView] = useState(() => diag.snapshot(0));

  const { labels: remoteLabels, error: labelsError } = useRemoteLabels();
  // Selama label belum ada, model belum diunduh (preventLoad); config dikunci pada nilainya oleh library.
  const modelConfig = useMemo(
    () => ({ modelPath: SEG_MODEL_URL, modelOpts: { ...SEG_OPTS, labels: remoteLabels ?? [] } }),
    [remoteLabels],
  );
  const segmenter = useSemanticSegmenter(modelConfig, { preventLoad: remoteLabels === null });
  const { isReady, downloadProgress, segmentWorklet, labels } = segmenter;
  const error = labelsError ?? segmenter.error;
  /** Nama tampilan kelas ke-i menurut urutan `labels.json`. */
  const nameOf = useCallback((i: number) => odolLabelName(String(labels[i] ?? `Kelas ${i}`)), [labels]);
  const { resizer } = useResizer({
    width: INPUT_SIZE,
    height: INPUT_SIZE,
    channelOrder: 'rgb',
    dataType: 'uint8',
    scaleMode: 'cover',
    pixelLayout: 'interleaved', // HWC, sesuai ImageBuffer
  });

  const modelPhase = error ? 'gagal' : isReady ? 'siap' : remoteLabels === null ? 'label' : downloadProgress < 100 ? 'unduh' : 'memuat';
  const modelLabel = modelPhase === 'unduh' ? `unduh ${Math.round(downloadProgress)}%` : modelPhase;

  const colormap = useMemo(() => makeColormap(labels as readonly string[], MASK_ALPHA), [labels]);
  const keyToClass = useMemo(() => colorKeyToClass(labels.length), [labels.length]);

  const fps = useRef(new FpsCounter()).current;
  const modelWin = useRef(new RollingWindow(60)).current;
  const totalWin = useRef(new RollingWindow(60)).current;
  const recorder = useRef<SessionRecorder | null>(null);
  const startedIso = useRef('');
  const lastPerfLog = useRef(0);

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
      // Peta kelas (tiap 2 piksel) → area terhubung per kelas → kotak + label; porsi kelas untuk legenda.
      const map = classMapFromRgba(r.data, INPUT_SIZE, 2, keyToClass);
      track('result');
      setOverlay({ comps: componentsFromClassMap(map), frameW: r.frameW, frameH: r.frameH });
      setLegend(classShares(map, 4));

      const now = performance.now();
      const uiMs = Math.max(0, Date.now() - r.sentAtMs) + (now - t0);
      fps.tick(now);
      modelWin.push(r.modelMs);
      totalWin.push(r.resizeMs + r.modelMs + uiMs);
      recorder.current?.add({ resizeMs: r.resizeMs, segmentMs: r.modelMs, uiMs }, now);
    },
    [fps, modelWin, totalWin, keyToClass, track],
  );

  const frameOutput = useFrameOutput({
    // Rasio 4:3 sama dengan pratinjau CameraX, agar area model = area yang tampil di layar (lihat LiveScreen).
    targetResolution: CommonResolutions.VGA_4_3,
    pixelFormat: 'yuv',
    dropFramesWhileBusy: true,
    onFrame(frame: Frame) {
      'worklet';
      if (!resizer || !segmentWorklet) {
        scheduleOnRN(onStatus, 'skip', `resizer=${resizer ? 'ada' : 'tidak'}, model=${segmentWorklet ? 'ada' : 'tidak'}`);
        frame.dispose();
        return;
      }
      let resized: GPUFrame | undefined;
      let stage = 'resize';
      try {
        const t0 = performance.now();
        // 1) GPU: putar ke tegak, potong persegi tengah, YUV → RGB uint8.
        resized = resizer.resize(frame);
        stage = 'buffer';
        const input: ImageBuffer = {
          data: new Uint8Array(resized.getPixelBuffer()),
          width: INPUT_SIZE,
          height: INPUT_SIZE,
          format: 'rgb',
          layout: 'hwc',
        };
        const t1 = performance.now();
        // 2) Model: praproses + inferensi LR-ASPP + ArgMax + pewarnaan, sinkron di thread ini.
        stage = 'segment';
        const out = segmentWorklet(input, colormap);
        const t2 = performance.now();
        stage = 'kirim';
        const up = uprightSize(frame.width, frame.height, frame.orientation);
        scheduleOnRN(onResult, {
          data: out.buffer.data,
          frameW: up.w,
          frameH: up.h,
          resizeMs: t1 - t0,
          modelMs: t2 - t1,
          sentAtMs: Date.now(),
        });
      } catch (e) {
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
  const progressBucket = Math.floor(downloadProgress / 10) * 10;
  useEffect(() => {
    if (modelPhase === 'unduh') log('log', `mengunduh model ${progressBucket}%`);
  }, [modelPhase, progressBucket]);
  useEffect(() => {
    if (modelPhase === 'gagal') log('error', `model gagal: ${describeError(error)}`);
    else log('log', `model: ${modelPhase}`);
  }, [modelPhase, error]);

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
          `perf mode=segmentasi fps=${fps.fps(now)} model=${modelWin.mean().toFixed(1)} p95=${modelWin.p95().toFixed(1)} total=${totalWin.mean().toFixed(1)}`,
        );
      }
      const rec = recorder.current;
      if (rec && rec.done(now)) {
        recorder.current = null;
        setRecording(false);
        const done = rec.summarize(
            {
              model: MODEL_ID,
              inputSize: INPUT_SIZE,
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
  }, [fps, modelWin, totalWin, diag]);

  const startSession = () => {
    setSummary(null);
    startedIso.current = new Date().toISOString();
    recorder.current = new SessionRecorder(performance.now(), SESSION_SECONDS);
    setRecording(true);
  };

  const rect = overlay ? modelSquareOnScreen(overlay.frameW, overlay.frameH, view.width, view.height) : null;
  const onLayout = (e: LayoutChangeEvent) => setView({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height });

  if (!hasPermission) {
    return (
      <View style={styles.center}>
        <Text style={styles.msg}>Izin kamera diperlukan.</Text>
        <Pressable style={styles.btn} onPress={() => requestPermission()}>
          <Text style={styles.btnText}>Berikan izin kamera</Text>
        </Pressable>
        <TopButton label="← Beranda" onPress={onBack} />
      </View>
    );
  }
  if (!device) {
    return (
      <View style={styles.center}>
        <Text style={styles.msg}>Kamera belakang tidak ditemukan.</Text>
        <TopButton label="← Beranda" onPress={onBack} />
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

      {overlay && rect && (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          {overlay.comps.map((c, i) => (
            <AreaBox key={`${c.cls}-${i}`} comp={c} name={nameOf(c.cls)} area={rect} view={view} />
          ))}
        </View>
      )}

      <View style={[styles.top, { top: insets.top + 8 }]} pointerEvents="box-none">
        <View style={styles.topBar} pointerEvents="box-none">
          <TopButton label="← Beranda" onPress={onBack} />
          <TopButton label="⇄ Deteksi" onPress={onSwitchMode} />
        </View>
        <View style={styles.panel} pointerEvents="none">
          <Text style={styles.mode}>Mode segmentasi · LR-ASPP (ODOL 3 kelas)</Text>
          <View style={styles.row}>
            <Metric label="FPS" value={String(hud.fps)} />
            <Metric label="Model" value={`${hud.modelMs.toFixed(0)} ms`} />
            <Metric label="Model P95" value={`${hud.modelP95.toFixed(0)} ms`} />
            <Metric label="Total" value={`${hud.totalMs.toFixed(0)} ms`} />
          </View>
          {legend.length > 0 && (
            <Text style={styles.legend} numberOfLines={1}>
              {legend.map(([c, s]) => `${nameOf(c)} ${Math.round(s * 100)}%`).join(' · ')}
            </Text>
          )}
          <Text style={styles.diag} numberOfLines={1}>
            Kamera {diagView.camFps}/dtk · Hasil {diagView.results} · Lewati {diagView.skips} · Galat {diagView.errors} · Model {modelLabel}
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
            {remoteLabels === null
              ? 'Mengunduh label…'
              : downloadProgress < 100
                ? `Mengunduh model segmentasi… ${Math.round(downloadProgress)}%`
                : 'Memuat model segmentasi…'}
          </Text>
        </View>
      )}
      {error && (
        <View style={styles.center}>
          <Text style={[styles.msg, { color: colors.bad }]}>Gagal memuat model: {describeError(error)}</Text>
          <Text style={styles.sub}>Butuh internet untuk label; unduhan model pertama ±13 MB.</Text>
          <TopButton label="← Beranda" onPress={onBack} />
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
  topBar: { flexDirection: 'row', justifyContent: 'space-between' },
  topBtn: { backgroundColor: colors.panel, borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingVertical: 8, paddingHorizontal: 12 },
  bottom: { position: 'absolute', left: 10, right: 10, bottom: 0, gap: 8 },
  panel: { backgroundColor: colors.panel, borderRadius: 12, padding: 10, borderWidth: 1, borderColor: colors.border, gap: 8 },
  mode: { color: colors.accent, fontSize: 11, fontWeight: '700', textAlign: 'center' },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'space-between' },
  metric: { alignItems: 'center', flex: 1 },
  metricLabel: { color: colors.muted, fontSize: 10 },
  metricValue: { color: colors.text, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  legend: { color: colors.text, fontSize: 11, textAlign: 'center' },
  box: { position: 'absolute', borderWidth: 2, borderRadius: 4 },
  label: { position: 'absolute', left: 0, height: LABEL_H, paddingHorizontal: 6, justifyContent: 'center', borderRadius: 4, maxWidth: 200 },
  labelText: { fontSize: 12, fontWeight: '700' },
  diag: { color: colors.muted, fontSize: 10, textAlign: 'center', fontVariant: ['tabular-nums'] },
  diagErr: { color: colors.bad, fontSize: 11 },
  diagWarn: { color: colors.warn, fontSize: 11 },
  sum: { color: colors.text, fontSize: 12, lineHeight: 18 },
  btn: { backgroundColor: colors.accent, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 14, alignItems: 'center' },
  btnText: { color: '#04140D', fontWeight: '700' },
  chip: { backgroundColor: colors.panel, borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingVertical: 12, paddingHorizontal: 12 },
  chipText: { color: colors.text, fontWeight: '600' },
});

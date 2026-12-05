// Fungsi murni untuk skrip profil (`scripts/profile_android.mjs`) dan laporan (`scripts/make_report.mjs`).
// Tidak memanggil adb, sehingga bisa diuji di Node: `npm test`.

/** Rata-rata; `null` bila kosong. */
export function mean(xs) {
  const v = xs.filter((x) => Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

/** Simpangan baku sampel; `null` bila < 2 nilai. */
export function stdev(xs) {
  const v = xs.filter((x) => Number.isFinite(x));
  if (v.length < 2) return null;
  const m = mean(v);
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
}

export function max(xs) {
  const v = xs.filter((x) => Number.isFinite(x));
  return v.length ? Math.max(...v) : null;
}

/** `/proc/<pid>/stat` → { utime, stime } dalam clock tick. Nama proses bisa berisi spasi, jadi potong setelah ')'. */
export function parseProcStat(text) {
  const close = text.lastIndexOf(')');
  if (close < 0) return null;
  // Setelah ')' : state(3) ppid(4) … utime(14) stime(15). Indeks 0 di sini = field 3.
  const f = text.slice(close + 2).trim().split(/\s+/);
  const utime = Number(f[11]);
  const stime = Number(f[12]);
  return Number.isFinite(utime) && Number.isFinite(stime) ? { utime, stime } : null;
}

/** `/proc/<pid>/status` → VmRSS dalam kB. */
export function parseVmRssKb(text) {
  const m = /VmRSS:\s+(\d+)\s*kB/.exec(text);
  return m ? Number(m[1]) : null;
}

/** `dumpsys meminfo <pid>` → { pssKb, nativeHeapKb } (format Android 10–14). */
export function parseMeminfo(text) {
  let pss = /TOTAL PSS:\s+([\d,]+)/.exec(text);
  if (!pss) pss = /^\s*TOTAL\s+([\d,]+)/m.exec(text);
  const native = /^\s*Native Heap\s+([\d,]+)/m.exec(text);
  const num = (m) => (m ? Number(m[1].replace(/,/g, '')) : null);
  return { pssKb: num(pss), nativeHeapKb: num(native) };
}

/** `dumpsys battery` → { level, tempC, charging, status }. */
export function parseBattery(text) {
  const get = (k) => new RegExp(`^\\s*${k}:\\s*(.+)$`, 'm').exec(text)?.[1]?.trim();
  const powered = ['AC powered', 'USB powered', 'Wireless powered', 'Dock powered'].some((k) => get(k) === 'true');
  const status = Number(get('status'));
  const temp = Number(get('temperature'));
  const level = Number(get('level'));
  return {
    level: Number.isFinite(level) ? level : null,
    tempC: Number.isFinite(temp) ? temp / 10 : null,
    // status 2 = BATTERY_STATUS_CHARGING, 5 = FULL
    charging: powered || status === 2,
    status: Number.isFinite(status) ? status : null,
  };
}

/**
 * Arus & tegangan baterai dari sysfs → daya (W, nilai absolut).
 * Satuan berbeda antar vendor: arus µA atau mA, tegangan µV atau mV. Ditebak dari besarannya.
 */
export function powerWatts(currentRaw, voltageRaw) {
  const i = Math.abs(Number(String(currentRaw).trim()));
  const v = Math.abs(Number(String(voltageRaw).trim()));
  if (!Number.isFinite(i) || !Number.isFinite(v) || i === 0 || v === 0) return null;
  const amps = i > 10000 ? i / 1e6 : i / 1e3; // >10000 → µA, selain itu mA
  const volts = v > 100000 ? v / 1e6 : v / 1e3; // >100000 → µV, selain itu mV
  return amps * volts;
}

/** Tipe suhu Android: 0 CPU, 1 GPU, 2 BATTERY, 3 SKIN. */
const THERMAL_TYPES = { 0: 'cpu', 1: 'gpu', 2: 'battery', 3: 'skin' };

/** `dumpsys thermalservice` → { status, cpuMaxC, gpuMaxC, skinC } (bagian "Current temperatures from HAL"). */
export function parseThermal(text) {
  const status = Number(/Thermal Status:\s*(\d+)/.exec(text)?.[1]);
  const section = text.split(/Current temperatures from HAL:/)[1]?.split(/Current cooling devices|Temperature static thresholds/)[0] ?? '';
  const byType = { cpu: [], gpu: [], battery: [], skin: [] };
  for (const m of section.matchAll(/Temperature\{mValue=([-\d.]+),\s*mType=(\d+)/g)) {
    const t = THERMAL_TYPES[Number(m[2])];
    const v = Number(m[1]);
    if (t && Number.isFinite(v)) byType[t].push(v);
  }
  return {
    status: Number.isFinite(status) ? status : null,
    cpuMaxC: max(byType.cpu),
    gpuMaxC: max(byType.gpu),
    skinC: max(byType.skin),
  };
}

/** Baris `[SegLite] perf mode=… fps=… model=… p95=… total=…` → objek, atau null. */
export function parsePerfLine(msg) {
  const m = /\[SegLite\].*?perf mode=(\S+) fps=([\d.]+) model=([\d.]+) p95=([\d.]+) total=([\d.]+)/.exec(msg);
  return m ? { mode: m[1], fps: Number(m[2]), modelMs: Number(m[3]), p95Ms: Number(m[4]), totalMs: Number(m[5]) } : null;
}

/** Baris `adb logcat -v epoch` → { tMs, msg }, atau null. */
export function parseEpochLogLine(line) {
  const m = /^\s*(\d+\.\d+)\s+\d+\s+\d+\s+[VDIWEF]\s+[^:]*:\s?(.*)$/.exec(line);
  return m ? { tMs: Math.round(Number(m[1]) * 1000), msg: m[2] } : null;
}

/** `ls -l` (toybox) → [{ name, bytes }] untuk berkas `.pte`. */
export function parseLsModels(text) {
  const out = [];
  for (const line of text.split('\n')) {
    const f = line.trim().split(/\s+/);
    if (f.length < 8 || !f[f.length - 1].endsWith('.pte')) continue;
    const bytes = Number(f[4]);
    if (Number.isFinite(bytes)) out.push({ name: f[f.length - 1], bytes });
  }
  return out;
}

/** Sampel di dalam rentang waktu [fromMs, toMs]. */
export function within(samples, fromMs, toMs) {
  return samples.filter((s) => s.t >= fromMs && s.t <= toMs);
}

/** Ringkasan satu profil (atau sebagian sampelnya). */
export function summarizeSamples(samples, perf = []) {
  const pick = (k) => samples.map((s) => s[k]).filter((v) => v !== null && v !== undefined);
  const first = (k) => pick(k)[0] ?? null;
  const last = (k) => pick(k).at(-1) ?? null;
  const t0 = samples[0]?.t ?? 0;
  const t1 = samples.at(-1)?.t ?? 0;
  const charging = samples.some((s) => s.charging === true);
  const minute = (from, to) => perf.filter((p) => p.t >= from && p.t <= to);
  const perfFirst = minute(t0, t0 + 60_000);
  const perfLast = minute(t1 - 60_000, t1);
  return {
    durationS: samples.length ? (t1 - t0) / 1000 : 0,
    cpuCoresMean: mean(pick('cpuCores')),
    cpuCoresMax: max(pick('cpuCores')),
    rssMbMean: mean(pick('rssKb').map((k) => k / 1024)),
    rssMbMax: max(pick('rssKb').map((k) => k / 1024)),
    pssMbMean: mean(pick('pssKb').map((k) => k / 1024)),
    pssMbMax: max(pick('pssKb').map((k) => k / 1024)),
    nativeHeapMbMax: max(pick('nativeHeapKb').map((k) => k / 1024)),
    powerWMean: charging ? null : mean(pick('powerW')),
    powerValid: !charging && pick('powerW').length > 0,
    charging,
    levelStart: first('level'),
    levelEnd: last('level'),
    battTempStartC: first('battTempC'),
    battTempEndC: last('battTempC'),
    cpuTempStartC: first('cpuTempC'),
    cpuTempEndC: last('cpuTempC'),
    skinTempStartC: first('skinTempC'),
    skinTempEndC: last('skinTempC'),
    thermalStatusMax: max(pick('thermalStatus')),
    perfCount: perf.length,
    fpsFirstMin: mean(perfFirst.map((p) => p.fps)),
    fpsLastMin: mean(perfLast.map((p) => p.fps)),
    modelMsFirstMin: mean(perfFirst.map((p) => p.modelMs)),
    modelMsLastMin: mean(perfLast.map((p) => p.modelMs)),
  };
}

const CSV_COLS = ['t', 'cpuCores', 'rssKb', 'pssKb', 'nativeHeapKb', 'powerW', 'level', 'battTempC', 'cpuTempC', 'skinTempC', 'thermalStatus', 'charging'];

export function toCsv(samples, perf = []) {
  const rows = [CSV_COLS.join(',') + ',fps,modelMs'];
  // FPS/latensi terakhir yang diketahui pada tiap sampel.
  let pi = 0;
  let cur = null;
  for (const s of samples) {
    while (pi < perf.length && perf[pi].t <= s.t) cur = perf[pi++];
    const vals = CSV_COLS.map((c) => (s[c] === null || s[c] === undefined ? '' : s[c]));
    rows.push([...vals, cur?.fps ?? '', cur?.modelMs ?? ''].join(','));
  }
  return rows.join('\n') + '\n';
}

/** Lama tumpang-tindih (ms) dua rentang waktu. */
export function overlapMs(a0, a1, b0, b1) {
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
}

/** Baris `[SegLite] [seg]? session {json}` → objek ringkasan sesi, atau null. */
export function parseSessionLine(msg) {
  const i = msg.indexOf('session {');
  if (i < 0 || !msg.includes('[SegLite]')) return null;
  try {
    const s = JSON.parse(msg.slice(i + 'session '.length));
    return s && typeof s.startedAt === 'string' ? s : null;
  } catch {
    return null;
  }
}

/** `dumpsys package <pkg>` → UID aplikasi (mis. 10321), atau null. */
export function parseAppUid(text) {
  const m = /userId=(\d+)/.exec(text) ?? /appId=(\d+)/.exec(text);
  return m ? Number(m[1]) : null;
}

/** UID Android → nama di batterystats (10321 → "u0a321"). */
export function uidLabel(uid) {
  return uid >= 10000 ? `u0a${uid - 10000}` : String(uid);
}

/**
 * Estimasi konsumsi aplikasi (mAh) dari `dumpsys batterystats`.
 * Mencari baris "UID u0a321: 12.3 ( … )" di bagian "Estimated power use"; formatnya berbeda antar versi Android.
 */
export function parseBatterystatsMah(text, uid) {
  if (uid === null || uid === undefined) return null;
  const label = uidLabel(uid);
  const esc = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`UID ${esc}:\\s*([\\d.]+)`).exec(text);
  return m ? Number(m[1]) : null;
}

/** Energi uji baterai dari penurunan level: Δ% × kapasitas (mAh) × tegangan nominal (V) → Wh. */
export function energyFromLevelWh(levelStart, levelEnd, capacityMah, nominalV = 3.85) {
  if (!Number.isFinite(levelStart) || !Number.isFinite(levelEnd)) return null;
  const drop = levelStart - levelEnd;
  return drop > 0 ? (drop / 100) * (capacityMah / 1000) * nominalV : 0;
}

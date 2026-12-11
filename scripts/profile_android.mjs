#!/usr/bin/env node
// Merekam efisiensi Seg Lite di HP Android lewat adb: CPU, memori, daya baterai, suhu/throttling,
// serta FPS & latensi model (dari log `[SegLite] perf`). Hasilnya JSON + CSV untuk `make_report.mjs`.
//
// Pemakaian (HP tersambung kabel USB):
//   npm run profile:android -- --label deteksi --duration 75
//   npm run profile:android -- --label idle --duration 60          (pembanding: aplikasi di beranda)
//   npm run profile:android -- --label deteksi-10min --duration 600 (uji ketahanan)
// Opsi: --label <nama> (bawaan "sesi"), --duration <dtk> (bawaan 70), --out <folder> (bawaan "profil").
// Ctrl+C menghentikan lebih awal; data yang sudah terkumpul tetap disimpan.
//
// Selama kabel USB tersambung, HP dicas sehingga daya "live" tidak valid (metrik lain tetap valid).
// Untuk energi, pakai uji baterai: kabel dilepas selama uji lalu dicolok lagi untuk mengambil data:
//   npm run profile:android -- --battery-test --label energi-deteksi --minutes 10 [--capacity-mah 4500]
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  energyFromLevelWh,
  mean,
  parseAppUid,
  parseBatterystatsMah,
  parseSessionLine,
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
  toCsv,
} from './profile_lib.mjs';

const PKG = 'com.example.seglite.odol';
const MODEL_DIR = `/storage/emulated/0/Android/data/${PKG}/files/react-native-executorch`;
const PS = '/sys/class/power_supply/battery';

// ---- argumen ----
const argv = process.argv.slice(2);
const opt = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
};
if (argv.includes('-h') || argv.includes('--help')) {
  console.log('Pemakaian: npm run profile:android -- [--label nama] [--duration dtk] [--out folder]');
  process.exit(0);
}
const LABEL = opt('label', 'sesi').replace(/[^\w.-]+/g, '_');
const DURATION_S = Number(opt('duration', '70'));
const OUT_DIR = opt('out', 'profil');
const BATTERY_TEST = argv.includes('--battery-test');
// Berhenti otomatis 3 dtk setelah sesi Rekam 60 dtk pertama tertangkap (batas atas tetap --duration).
const UNTIL_SESSION = argv.includes('--until-session');
const MINUTES = Number(opt('minutes', '10'));
const CAPACITY_MAH = Number(opt('capacity-mah', '4500')); // Samsung Galaxy A71: 4500 mAh

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (c, s) => (color ? `\x1b[${c}m${s}\x1b[0m` : s);
const red = (s) => paint('31', s);
const yellow = (s) => paint('33', s);
const cyan = (s) => paint('36', s);
const green = (s) => paint('32', s);

let serialArgs = [];
const adb = (...a) => spawnSync('adb', [...serialArgs, ...a], { encoding: 'utf8' });
const sh = (cmd) => adb('shell', cmd).stdout ?? '';

function fail(lines) {
  console.error(lines.join('\n'));
  process.exit(1);
}

// ---- cek adb & HP ----
if (adb('version').error) fail([red('adb tidak ditemukan.'), 'Pasang: brew install --cask android-platform-tools']);
const devices = (adb('devices').stdout ?? '').split('\n').slice(1).map((l) => l.trim().split(/\s+/)).filter((p) => p[0]);
const ready = devices.filter((p) => p[1] === 'device');
if (ready.length === 0) {
  fail([
    red('HP tidak tersambung lewat adb.'),
    'Aktifkan Opsi pengembang → USB debugging, sambungkan kabel data, buka kunci HP, lalu ketuk "Izinkan".',
    'Cek dengan: adb devices',
  ]);
}
const serial = process.env.ANDROID_SERIAL ?? ready[0][0];
serialArgs = ['-s', serial];
if (!sh(`pm path ${PKG}`).includes('package:')) fail([red(`Aplikasi ${PKG} belum terpasang.`)]);

// ---- info perangkat & jam HP ----
const prop = (k) => sh(`getprop ${k}`).trim();
const device = {
  model: prop('ro.product.model'),
  android: prop('ro.build.version.release'),
  soc: prop('ro.soc.model') || prop('ro.board.platform'),
  // Jumlah inti fisik ("0-7" → 8); `nproc` bisa lebih kecil saat Android mematikan inti karena panas.
  cores: (() => {
    const m = /(\d+)-(\d+)/.exec(sh('cat /sys/devices/system/cpu/possible'));
    return m ? Number(m[2]) - Number(m[1]) + 1 : Number(sh('nproc').trim()) || null;
  })(),
  coresOnline: Number(sh('nproc').trim()) || null,
  serial,
};
const clkTck = Number(sh('getconf CLK_TCK 2>/dev/null').trim()) || 100;
// Selisih jam HP − jam komputer (presisi ±1 dtk), agar waktu sampel sama dengan waktu sesi di aplikasi.
const phoneSec = Number(sh('date +%s').trim());
const clockOffsetMs = Number.isFinite(phoneSec) ? phoneSec * 1000 - Date.now() : 0;
const phoneNow = () => Date.now() + clockOffsetMs;

const models = parseLsModels(sh(`ls -l ${MODEL_DIR} 2>/dev/null`));
console.log(cyan(`HP: ${device.model} · Android ${device.android} · ${device.soc} · ${device.cores ?? '?'} inti (${device.coresOnline ?? '?'} aktif) · serial ${serial}`));
console.log(cyan(`Profil "${LABEL}" selama ${DURATION_S} dtk. Ctrl+C untuk berhenti lebih awal.`));
if (models.length) console.log(cyan(`Model tersimpan: ${models.map((m) => `${m.name} (${(m.bytes / 1048576).toFixed(1)} MB)`).join(', ')}`));

// Buffer logcat diperbesar agar log perf/sesi tidak terdorong keluar selama uji panjang.
adb('logcat', '-G', '16M');

/** Saring baris logcat (-v epoch) menjadi log perf & ringkasan sesi. */
function collect(lines, perfOut, sessionsOut) {
  for (const line of lines) {
    const e = parseEpochLogLine(line);
    if (!e) continue;
    const p = parsePerfLine(e.msg);
    if (p) perfOut.push({ t: e.tMs, ...p });
    const ses = parseSessionLine(e.msg);
    if (ses && !sessionsOut.some((x) => x.startedAt === ses.startedAt)) sessionsOut.push(ses);
  }
}

const sessions = [];
if (BATTERY_TEST) await batteryTest();

// ---- log perf dari aplikasi ----
const perf = [];
let logBuf = '';
const logcat = spawn('adb', [...serialArgs, 'logcat', '-v', 'epoch', '-T', '1', 'ReactNativeJS:I', '*:S'], { stdio: ['ignore', 'pipe', 'ignore'] });
logcat.stdout.setEncoding('utf8');
logcat.stdout.on('data', (chunk) => {
  logBuf += chunk;
  const lines = logBuf.split('\n');
  logBuf = lines.pop() ?? '';
  collect(lines, perf, sessions);
});

// ---- sampling ----
const samples = [];
let pid = null;
let prevCpu = null;
let tick = 0;
let warnedCharging = false;
const startedHost = Date.now();

function sample() {
  const now = Date.now();
  const t = phoneNow();
  const newPid = sh(`pidof ${PKG}`).trim().split(/\s+/)[0] || null;
  if (newPid !== pid) {
    pid = newPid;
    prevCpu = null;
    console.log(pid ? cyan(`── aplikasi berjalan (pid ${pid})`) : yellow('── aplikasi tidak berjalan; menunggu…'));
  }
  const s = { t };

  // Satu panggilan adb untuk data ringan (lebih sedikit beban pada HP).
  const parts = sh(
    [
      pid ? `cat /proc/${pid}/stat` : 'echo',
      'echo @@',
      pid ? `cat /proc/${pid}/status` : 'echo',
      'echo @@',
      `cat ${PS}/current_now 2>/dev/null`,
      'echo @@',
      `cat ${PS}/voltage_now 2>/dev/null`,
    ].join('; '),
  ).split('@@');

  if (pid) {
    const st = parseProcStat(parts[0] ?? '');
    if (st) {
      const total = st.utime + st.stime;
      if (prevCpu) s.cpuCores = (total - prevCpu.total) / clkTck / ((now - prevCpu.at) / 1000);
      prevCpu = { total, at: now };
    }
    s.rssKb = parseVmRssKb(parts[1] ?? '');
  }
  s.powerW = powerWatts(parts[2] ?? '', parts[3] ?? '');

  if (tick % 5 === 0) {
    const b = parseBattery(sh('dumpsys battery'));
    Object.assign(s, { level: b.level, battTempC: b.tempC, charging: b.charging });
    if (b.charging && !warnedCharging) {
      warnedCharging = true;
      console.log(yellow('⚠ HP sedang dicas lewat kabel: daya live profil ini ditandai TIDAK VALID (metrik lain tetap valid). Energi diukur dengan --battery-test.'));
    }
    const th = parseThermal(sh('dumpsys thermalservice'));
    Object.assign(s, { thermalStatus: th.status, cpuTempC: th.cpuMaxC, skinTempC: th.skinC });
  }
  if (pid && tick % 10 === 0) {
    const mi = parseMeminfo(sh(`dumpsys meminfo ${pid}`));
    Object.assign(s, { pssKb: mi.pssKb, nativeHeapKb: mi.nativeHeapKb });
  }

  samples.push(s);
  tick++;
  if (tick % 10 === 0) {
    const last = perf.at(-1);
    const cpu = s.cpuCores != null ? s.cpuCores.toFixed(2) : '–';
    const rss = s.rssKb != null ? (s.rssKb / 1024).toFixed(0) : '–';
    const pw = s.powerW != null ? s.powerW.toFixed(2) : '–';
    console.log(`  ${tick}s · CPU ${cpu} inti · RSS ${rss} MB · daya ${pw} W${last ? ` · FPS ${last.fps} · model ${last.modelMs} ms` : ''}`);
  }
}

let stopped = false;
function finish() {
  if (stopped) return;
  stopped = true;
  clearInterval(timer);
  logcat.kill();
  const startMs = samples[0]?.t ?? phoneNow();
  const endMs = samples.at(-1)?.t ?? startMs;
  const summary = summarizeSamples(samples, perf);
  const stamp = new Date(startedHost).toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const base = join(OUT_DIR, `${LABEL}-${stamp}`);
  mkdirSync(OUT_DIR, { recursive: true });
  const result = {
    kind: 'profile',
    label: LABEL,
    package: PKG,
    device,
    startMs,
    endMs,
    clockOffsetMs,
    clkTck,
    models,
    summary,
    samples,
    perf,
    sessions,
  };
  writeFileSync(`${base}.json`, JSON.stringify(result, null, 2));
  writeFileSync(`${base}.csv`, toCsv(samples, perf));

  const f = (v, d = 1) => (v == null ? '–' : v.toFixed(d));
  console.log(green(`\nRingkasan "${LABEL}" (${f(summary.durationS, 0)} dtk):`));
  console.log(`  CPU       : rata² ${f(summary.cpuCoresMean, 2)} inti, puncak ${f(summary.cpuCoresMax, 2)} inti`);
  console.log(`  Memori    : RSS rata² ${f(summary.rssMbMean, 0)} MB (puncak ${f(summary.rssMbMax, 0)}), PSS puncak ${f(summary.pssMbMax, 0)} MB`);
  console.log(`  Daya      : ${summary.powerValid ? `${f(summary.powerWMean, 2)} W` : 'tidak valid (dicas / tidak terbaca)'}`);
  console.log(`  Suhu      : baterai ${f(summary.battTempStartC)}→${f(summary.battTempEndC)} °C, CPU ${f(summary.cpuTempStartC)}→${f(summary.cpuTempEndC)} °C, status thermal maks ${summary.thermalStatusMax ?? '–'}`);
  if (summary.perfCount) {
    console.log(`  FPS/model : menit pertama ${f(summary.fpsFirstMin)} FPS / ${f(summary.modelMsFirstMin, 0)} ms → menit terakhir ${f(summary.fpsLastMin)} FPS / ${f(summary.modelMsLastMin, 0)} ms`);
  } else {
    console.log(yellow('  FPS/model : tidak ada log `perf` (aplikasi belum di layar kamera, atau APK lama).'));
  }
  if (sessions.length) console.log(green(`  Sesi Rekam tertangkap: ${sessions.length} (${sessions.map((x) => `${x.model.split('-')[0]} ${x.fpsMean.toFixed(1)} FPS`).join(', ')})`));
  if (summary.charging) console.log(yellow('  Catatan: HP dicas lewat kabel selama profil ini → daya tidak dipakai; ukur energi dengan --battery-test.'));
  console.log(green(`Tersimpan: ${base}.json dan ${base}.csv`));
  process.exit(0);
}

// ---- uji energi: kabel dilepas selama uji ----
function isConnected() {
  const out = spawnSync('adb', ['devices'], { encoding: 'utf8' }).stdout ?? '';
  return out.split('\n').some((l) => l.startsWith(serial) && /\sdevice$/.test(l.trim()));
}
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function batteryTest() {
  const uid = parseAppUid(sh(`dumpsys package ${PKG}`));
  const b0 = parseBattery(sh('dumpsys battery'));
  const th0 = parseThermal(sh('dumpsys thermalservice'));
  sh('dumpsys batterystats --reset');
  adb('logcat', '-c');
  console.log(cyan(`\nUJI ENERGI "${LABEL}" · level awal ${b0.level}% · suhu baterai ${b0.tempC} °C · UID aplikasi ${uid ?? '?'}`));
  console.log(yellow(`1. CABUT kabel USB sekarang.`));
  console.log(yellow(`2. Buka Seg Lite → layar kamera (mode yang diuji), arahkan ke adegan yang sama, biarkan ±${MINUTES} menit.`));
  console.log(yellow(`3. Colok kabel lagi. Skrip akan mengambil data otomatis.`));
  console.log(cyan('Menunggu kabel dicabut…'));
  while (isConnected()) await sleep(1000);
  const unpluggedHost = Date.now();
  console.log(cyan(`Kabel dicabut (${new Date(unpluggedHost).toLocaleTimeString()}). Menunggu kabel dicolok lagi…`));
  while (!isConnected()) await sleep(2000);
  const replugHost = Date.now();
  await sleep(1500); // beri waktu adb siap
  const durationS = (replugHost - unpluggedHost) / 1000;
  const b1 = parseBattery(sh('dumpsys battery'));
  const th1 = parseThermal(sh('dumpsys thermalservice'));
  const bs = sh(`dumpsys batterystats ${PKG}`);
  const appMah = parseBatterystatsMah(bs, uid) ?? parseBatterystatsMah(sh('dumpsys batterystats'), uid);
  const perfAll = [];
  collect((adb('logcat', '-d', '-v', 'epoch', 'ReactNativeJS:I', '*:S').stdout ?? '').split('\n'), perfAll, sessions);
  const from = unpluggedHost + clockOffsetMs;
  const to = replugHost + clockOffsetMs;
  const perfIn = perfAll.filter((p) => p.t >= from && p.t <= to);
  const fpsMean = mean(perfIn.map((p) => p.fps));
  const energyWh = energyFromLevelWh(b0.level, b1.level, CAPACITY_MAH);
  const powerW = energyWh !== null && durationS > 0 ? (energyWh * 3600) / durationS : null;
  const frames = fpsMean ? fpsMean * durationS : null;
  const result = {
    kind: 'battery-test',
    label: LABEL,
    package: PKG,
    device,
    startMs: from,
    endMs: to,
    durationS,
    capacityMah: CAPACITY_MAH,
    levelStart: b0.level,
    levelEnd: b1.level,
    battTempStartC: b0.tempC,
    battTempEndC: b1.tempC,
    cpuTempStartC: th0.cpuMaxC,
    cpuTempEndC: th1.cpuMaxC,
    thermalStatusEnd: th1.status,
    energyWh,
    powerW,
    appBatterystatsMah: appMah,
    fpsMean,
    modelMsMean: mean(perfIn.map((p) => p.modelMs)),
    mode: perfIn[0]?.mode ?? null,
    energyPerFrameMJ: energyWh !== null && frames ? ((energyWh * 3600) / frames) * 1000 : null,
    perf: perfIn,
    sessions,
    models,
  };
  mkdirSync(OUT_DIR, { recursive: true });
  const stamp = new Date(unpluggedHost).toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = join(OUT_DIR, `${LABEL}-${stamp}.json`);
  writeFileSync(file, JSON.stringify(result, null, 2));
  const f = (v, d = 1) => (v == null ? '–' : v.toFixed(d));
  console.log(green(`\nHasil uji energi "${LABEL}" (${f(durationS / 60)} menit, mode ${result.mode ?? '?'}):`));
  console.log(`  Baterai   : ${b0.level}% → ${b1.level}% · energi ≈ ${f(energyWh, 3)} Wh · daya rata² ≈ ${f(powerW, 2)} W (seluruh HP)`);
  console.log(`  batterystats aplikasi : ${appMah == null ? 'tidak terbaca' : `${f(appMah)} mAh`}`);
  console.log(`  FPS / model : ${f(fpsMean)} FPS / ${f(result.modelMsMean, 0)} ms · energi per bingkai ≈ ${f(result.energyPerFrameMJ, 0)} mJ`);
  console.log(`  Suhu      : baterai ${f(b0.tempC)}→${f(b1.tempC)} °C, CPU ${f(th0.cpuMaxC)}→${f(th1.cpuMaxC)} °C`);
  if (!perfIn.length) console.log(yellow('  Tidak ada log perf selama uji (layar kamera tidak dibuka, atau APK lama tanpa log perf).'));
  if (b0.level === b1.level) console.log(yellow('  Level baterai tidak turun: uji terlalu singkat (resolusi 1%). Ulangi lebih lama.'));
  console.log(green(`Tersimpan: ${file}`));
  process.exit(0);
}

sample();
let sessionSeenAt = null;
const timer = setInterval(() => {
  if (UNTIL_SESSION && sessions.length && sessionSeenAt === null) {
    sessionSeenAt = Date.now();
    console.log(green('Sesi Rekam tertangkap; profil berhenti sebentar lagi.'));
  }
  if (sessionSeenAt !== null && Date.now() - sessionSeenAt >= 3000) return finish();
  if (Date.now() - startedHost >= DURATION_S * 1000) return finish();
  sample();
}, 1000);
process.on('SIGINT', finish);

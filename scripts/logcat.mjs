#!/usr/bin/env node
// Menampilkan log Seg Lite dari HP Android (USB debugging) dengan rapi di terminal.
//
// Pemakaian:
//   npm run log:android                 ikuti log aplikasi yang sedang/akan berjalan
//   npm run log:android -- --start      bersihkan log lama, buka aplikasi, lalu ikuti lognya
//   npm run log:android -- --all        tampilkan semua baris aplikasi (tanpa saringan tag)
//
// Ctrl+C untuk berhenti.
import { spawn, spawnSync } from 'node:child_process';

const PKG = 'com.example.seglite.odol';
const args = new Set(process.argv.slice(2));

if (args.has('-h') || args.has('--help')) {
  console.log('Pemakaian: npm run log:android [-- --start] [-- --all]');
  console.log('  --start  bersihkan log lama lalu buka aplikasi di HP');
  console.log('  --all    tampilkan semua log proses aplikasi, bukan hanya yang penting');
  process.exit(0);
}
const START = args.has('--start');
const ALL = args.has('--all');

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code, s) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
const red = (s) => paint('31', s);
const yellow = (s) => paint('33', s);
const green = (s) => paint('32', s);
const cyan = (s) => paint('36', s);
const dim = (s) => paint('2', s);

let serialArgs = [];
const adb = (...a) => spawnSync('adb', [...serialArgs, ...a], { encoding: 'utf8' });

function fail(lines) {
  console.error(lines.join('\n'));
  process.exit(1);
}

// 1) adb tersedia?
if (adb('version').error) {
  fail([
    red('adb tidak ditemukan.'),
    'Pasang Android platform-tools, misalnya: brew install --cask android-platform-tools',
  ]);
}

// 2) HP tersambung dan diizinkan?
const devices = (adb('devices').stdout ?? '')
  .split('\n')
  .slice(1)
  .map((l) => l.trim().split(/\s+/))
  .filter((p) => p[0]);
const ready = devices.filter((p) => p[1] === 'device');
if (ready.length === 0) {
  if (devices.some((p) => p[1] === 'unauthorized')) {
    fail([
      yellow('HP tersambung, tetapi USB debugging belum diizinkan.'),
      'Buka kunci HP, lalu ketuk "Izinkan" pada dialog "Izinkan USB debugging?".',
      'Bila dialog tidak muncul: cabut lalu colok ulang kabelnya.',
    ]);
  }
  fail([
    red('HP tidak tersambung.'),
    'Langkah:',
    '  1. Pengaturan → Tentang ponsel → Informasi perangkat lunak → ketuk "Nomor build" 7 kali.',
    '  2. Pengaturan → Opsi pengembang → aktifkan "USB debugging".',
    '  3. Sambungkan HP ke komputer dengan kabel data (bukan kabel khusus cas).',
    '  4. Buka kunci HP dan ketuk "Izinkan" pada dialog USB debugging.',
    'Cek dengan: adb devices',
  ]);
}
const serial = process.env.ANDROID_SERIAL ?? ready[0][0];
serialArgs = ['-s', serial];

// 3) Aplikasi terpasang?
if (!(adb('shell', 'pm', 'path', PKG).stdout ?? '').includes('package:')) {
  fail([red(`Aplikasi ${PKG} belum terpasang di HP ini.`), 'Pasang APK hasil build EAS terlebih dahulu.']);
}
const prop = (k) => (adb('shell', 'getprop', k).stdout ?? '').trim();
const version = /versionName=(\S+)/.exec(adb('shell', 'dumpsys', 'package', PKG).stdout ?? '')?.[1] ?? '?';
console.log(cyan(`HP: ${prop('ro.product.model')} (Android ${prop('ro.build.version.release')}) · Seg Lite v${version} · serial ${serial}`));

// 4) Opsional: bersihkan log dan buka aplikasi.
if (START) {
  adb('logcat', '-b', 'all', '-c');
  const r = adb('shell', 'am', 'start', '-n', `${PKG}/.MainActivity`);
  console.log(cyan(r.status === 0 ? 'Aplikasi dibuka di HP. Tekan "Mulai Deteksi".' : `Gagal membuka aplikasi: ${r.stderr}`));
}
console.log(dim(`Menampilkan log ${ALL ? 'lengkap' : 'penting'} aplikasi. Ctrl+C untuk berhenti.\n`));

// 5) Lacak PID aplikasi (berubah tiap kali aplikasi dibuka ulang).
let pids = new Set();
function refreshPids() {
  const now = new Set((adb('shell', 'pidof', PKG).stdout ?? '').trim().split(/\s+/).filter(Boolean));
  const same = now.size === pids.size && [...now].every((p) => pids.has(p));
  if (!same) {
    console.log(now.size ? cyan(`── aplikasi berjalan (pid ${[...now].join(', ')})`) : yellow('── aplikasi tidak berjalan'));
    pids = now;
  }
}
refreshPids();
const timer = setInterval(refreshPids, 2000);

// 6) Saring dan warnai logcat.
// Format threadtime: "12-01 05:33:00.123  1234  5678 I ReactNativeJS: pesan"
const LINE = /^(\d\d-\d\d) (\d\d:\d\d:\d\d\.\d+)\s+(\d+)\s+(\d+)\s+([VDIWEF])\s+(.*?)\s*: ?(.*)$/;
const KEEP_TAG = /ReactNative|VisionCamera|executorch|ExecuTorch|Nitro|worklets|Reanimated|Skia|AndroidRuntime|libc|DEBUG|CameraX|Camera2|SoLoader|linker/i;
const START_PROC = new RegExp(`Start proc (\\d+):${PKG.replace(/\./g, '\\.')}`);

function show(time, level, tag, msg) {
  const lvl = { E: red('E'), F: red('F'), W: yellow('W'), I: 'I', D: dim('D'), V: dim('V') }[level] ?? level;
  let text = msg;
  if (level === 'E' || level === 'F') text = red(msg);
  else if (level === 'W') text = yellow(msg);
  else if (msg.startsWith('[SegLite]')) text = green(msg);
  console.log(`${dim(time)} ${lvl} ${cyan(tag.padEnd(16).slice(0, 16))} ${text}`);
}

let buf = '';
const logcat = spawn('adb', [...serialArgs, 'logcat', '-v', 'threadtime', '-b', 'main,system,crash', ...(START ? [] : ['-T', '1'])], {
  stdio: ['ignore', 'pipe', 'inherit'],
});
logcat.stdout.setEncoding('utf8');
logcat.stdout.on('data', (chunk) => {
  buf += chunk;
  const lines = buf.split('\n');
  buf = lines.pop() ?? '';
  for (const raw of lines) {
    const m = LINE.exec(raw.replace(/\r$/, ''));
    if (!m) continue;
    const [, , time, pid, , level, tag, msg] = m;

    // Proses baru dimulai: tambahkan PID segera, jangan tunggu pidof.
    const sp = START_PROC.exec(msg);
    if (sp) {
      pids.add(sp[1]);
      console.log(cyan(`── aplikasi dimulai (pid ${sp[1]})`));
      continue;
    }
    // Crash native dicatat oleh proses crash_dump (tag DEBUG), bukan PID aplikasi.
    const crash = (tag === 'DEBUG' && level === 'F') || (tag === 'AndroidRuntime' && msg.includes(PKG));
    const ours = pids.has(pid);
    if (!crash && !ours) continue;
    if (!ALL && !crash && !KEEP_TAG.test(tag) && level !== 'W' && level !== 'E' && level !== 'F') continue;
    show(time, level, tag, msg);
  }
});

function stop(code) {
  clearInterval(timer);
  logcat.kill();
  process.exit(code);
}
process.on('SIGINT', () => stop(0));
logcat.on('exit', (code) => {
  console.log(yellow(`\nlogcat berhenti (kode ${code}). HP terputus? Sambungkan lagi lalu jalankan ulang.`));
  stop(code ?? 1);
});

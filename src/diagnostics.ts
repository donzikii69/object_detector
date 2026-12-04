/**
 * Diagnosa jalur kamera → model (murni, bisa diuji di Node).
 *
 * Worklet kamera melaporkan tiap bingkai sebagai 'result' (overlay jadi), 'skip' (resizer/model belum siap),
 * atau 'error' (galat di salah satu tahap). Kelas ini menghitungnya untuk HUD dan memutuskan apa yang perlu
 * ditulis ke log tanpa membanjiri logcat.
 */
import { FpsCounter } from './stats';

export type DiagKind = 'result' | 'skip' | 'error';
export type LogLevel = 'log' | 'warn' | 'error';

export interface DiagSnapshot {
  /** Bingkai kamera yang sampai ke JS per detik (hasil + dilewati + galat). */
  camFps: number;
  results: number;
  skips: number;
  errors: number;
  lastError: string;
  lastSkip: string;
}

const MAX_UNIQUE_ERRORS = 50;
const SUMMARY_EVERY_MS = 5000;

export class Diagnostics {
  private fps = new FpsCounter();
  private results = 0;
  private skips = 0;
  private errors = 0;
  private lastError = '';
  private lastSkip = '';
  private seenErrors = new Set<string>();
  private lastSummaryMs = -Infinity;
  private lastSummaryKey = '';

  /** Catat satu bingkai; kembalikan baris log baru yang layak ditulis. */
  record(kind: DiagKind, nowMs: number, msg = ''): [LogLevel, string][] {
    const out: [LogLevel, string][] = [];
    if (this.results + this.skips + this.errors === 0) out.push(['log', 'bingkai kamera pertama diterima']);
    this.fps.tick(nowMs);
    if (kind === 'result') {
      if (this.results === 0) out.push(['log', 'hasil deteksi pertama diterima']);
      this.results++;
    } else if (kind === 'skip') {
      if (msg !== this.lastSkip) out.push(['log', `bingkai dilewati (${msg})`]);
      this.skips++;
      this.lastSkip = msg;
    } else {
      this.errors++;
      this.lastError = msg;
      if (!this.seenErrors.has(msg) && this.seenErrors.size < MAX_UNIQUE_ERRORS) {
        this.seenErrors.add(msg);
        out.push(['warn', `galat worklet: ${msg}`]);
      }
    }
    return out;
  }

  snapshot(nowMs: number): DiagSnapshot {
    return {
      camFps: this.fps.fps(nowMs),
      results: this.results,
      skips: this.skips,
      errors: this.errors,
      lastError: this.lastError,
      lastSkip: this.lastSkip,
    };
  }

  /** Ringkasan berkala (paling sering tiap 5 dtk, dan hanya bila angkanya berubah). */
  summary(nowMs: number): string | null {
    if (nowMs - this.lastSummaryMs < SUMMARY_EVERY_MS) return null;
    const key = `${this.results}|${this.skips}|${this.errors}`;
    if (key === this.lastSummaryKey) return null;
    this.lastSummaryMs = nowMs;
    this.lastSummaryKey = key;
    return `kamera ${this.fps.fps(nowMs)}/dtk · hasil ${this.results} · lewati ${this.skips} · galat ${this.errors}`;
  }
}

/** Teks galat yang informatif, termasuk `code` milik RnExecuTorchError bila ada. */
export function describeError(e: unknown): string {
  if (e instanceof Error) {
    const code = (e as { code?: unknown }).code;
    return `${code !== undefined ? `[${String(code)}] ` : ''}${e.name}: ${e.message}`;
  }
  return String(e);
}

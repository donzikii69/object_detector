import { mean, percentile } from './stats';

/** Waktu satu bingkai (ms). */
export interface FrameSample {
  /** GPU resize + konversi (di dalam worklet). */
  resizeMs: number;
  /** Waktu model: praproses + inferensi + NMS (detectObjectsWorklet). Nama field dipertahankan dari versi segmentasi. */
  segmentMs: number;
  /** Serah-terima worklet → JS + penyaringan kelas. */
  uiMs: number;
}

export interface SessionSummary {
  startedAt: string;
  durationS: number;
  model: string;
  inputSize: number;
  device: string;
  osVersion: string;
  buildType: 'release' | 'debug';
  note: string;
  /** Jumlah thread inferensi. 'otomatis' = diatur ExecuTorch (library tidak menyediakan pengaturan dari JS). */
  threads: string;
  frames: number;
  fpsMean: number;
  resizeMeanMs: number;
  segmentMeanMs: number;
  segmentP50Ms: number;
  segmentP95Ms: number;
  segmentMaxMs: number;
  uiMeanMs: number;
  totalMeanMs: number;
  totalP95Ms: number;
}

/** Merekam satu sesi pendek. 2 detik pertama dibuang (warm-up model dan kamera). */
export class SessionRecorder {
  private samples: FrameSample[] = [];
  constructor(
    readonly startMs: number,
    readonly durationS: number,
    private readonly warmupS = 2,
  ) {}

  add(s: FrameSample, nowMs: number) {
    if ((nowMs - this.startMs) / 1000 < this.warmupS) return;
    this.samples.push(s);
  }

  done(nowMs: number) {
    return (nowMs - this.startMs) / 1000 >= this.durationS;
  }

  summarize(meta: Pick<SessionSummary, 'model' | 'inputSize' | 'device' | 'osVersion' | 'buildType' | 'note' | 'threads'>, startedAtIso: string): SessionSummary {
    const seg = this.samples.map((s) => s.segmentMs);
    const total = this.samples.map((s) => s.resizeMs + s.segmentMs + s.uiMs);
    const measuredS = Math.max(0.001, this.durationS - this.warmupS);
    return {
      startedAt: startedAtIso,
      durationS: this.durationS,
      ...meta,
      frames: this.samples.length,
      fpsMean: this.samples.length / measuredS,
      resizeMeanMs: mean(this.samples.map((s) => s.resizeMs)),
      segmentMeanMs: mean(seg),
      segmentP50Ms: percentile(seg, 50),
      segmentP95Ms: percentile(seg, 95),
      segmentMaxMs: seg.length ? Math.max(...seg) : 0,
      uiMeanMs: mean(this.samples.map((s) => s.uiMs)),
      totalMeanMs: mean(total),
      totalP95Ms: percentile(total, 95),
    };
  }
}

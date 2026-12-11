/**
 * Penghalusan kotak deteksi antar-frame.
 *
 * Detektor dijalankan per frame tanpa ingatan, jadi kotak untuk objek yang sama sedikit bergeser setiap frame
 * dan deteksi lemah muncul-hilang. `BoxTracker` mencocokkan kotak baru ke kotak frame sebelumnya (kelas sama,
 * IoU cukup), merata-ratakan posisinya (EMA), hanya menampilkan objek yang muncul di beberapa frame berturut-turut,
 * dan menahan kotak sebentar bila objek hilang satu-dua frame.
 */

/** Barang meja kerja yang ditampilkan; koordinat ternormalisasi 0..1 terhadap persegi masukan model. */
export interface DeskBox {
  cls: number;
  score: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TrackerOptions {
  /** IoU minimum agar kotak baru dianggap objek yang sama dengan track lama. */
  iouMatch: number;
  /** Bobot kotak baru pada rata-rata eksponensial (1 = tanpa penghalusan). */
  alpha: number;
  /** Jumlah frame minimum sebelum track baru ditampilkan. */
  minHits: number;
  /** Lama track tetap ditampilkan setelah objek tidak terdeteksi (ms). */
  holdMs: number;
}

/**
 * Bawaan dibuat ringan agar kotak tidak tertinggal saat objek bergerak: kotak baru langsung tampil,
 * posisi didominasi deteksi terbaru, dan kotak lama hanya ditahan sebentar (±3–4 frame pada 23 FPS).
 */
export const DEFAULT_TRACKER_OPTIONS: TrackerOptions = { iouMatch: 0.3, alpha: 0.8, minHits: 1, holdMs: 150 };

interface Track {
  box: DeskBox;
  hits: number;
  lastSeenMs: number;
}

export function iou(a: DeskBox, b: DeskBox): number {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const inter = ix * iy;
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

/** Pusat `b` berada dalam jarak 1,5× ukuran kotak dari pusat `a`. */
function nearby(a: DeskBox, b: DeskBox): boolean {
  const dx = a.x + a.w / 2 - (b.x + b.w / 2);
  const dy = a.y + a.h / 2 - (b.y + b.h / 2);
  const r = 1.5 * Math.max(a.w, a.h, b.w, b.h);
  return dx * dx + dy * dy <= r * r;
}

export class BoxTracker {
  private tracks: Track[] = [];
  private readonly opts: TrackerOptions;

  constructor(opts: Partial<TrackerOptions> = {}) {
    this.opts = { ...DEFAULT_TRACKER_OPTIONS, ...opts };
  }

  /** Masukkan deteksi satu frame; kembalikan kotak yang dihaluskan dan layak ditampilkan (skor tertinggi dulu). */
  update(boxes: readonly DeskBox[], nowMs: number): DeskBox[] {
    const { iouMatch, alpha, minHits, holdMs } = this.opts;
    const unmatched = new Set(this.tracks);
    const born: Track[] = [];

    // Greedy: deteksi dengan skor tertinggi memilih track lebih dulu.
    for (const b of [...boxes].sort((p, q) => q.score - p.score)) {
      let best: Track | undefined;
      let bestIou = iouMatch;
      for (const t of unmatched) {
        if (t.box.cls !== b.cls) continue;
        const v = iou(t.box, b);
        if (v >= bestIou) {
          bestIou = v;
          best = t;
        }
      }
      if (!best) {
        born.push({ box: { ...b }, hits: 1, lastSeenMs: nowMs });
        continue;
      }
      unmatched.delete(best);
      const o = best.box;
      const mix = (prev: number, next: number) => prev + alpha * (next - prev);
      best.box = { cls: b.cls, score: b.score, x: mix(o.x, b.x), y: mix(o.y, b.y), w: mix(o.w, b.w), h: mix(o.h, b.h) };
      best.hits += 1;
      best.lastSeenMs = nowMs;
    }

    // Track yang tidak terdeteksi: tetap bila masih dalam masa tahan dan sudah pernah tampil, KECUALI ada
    // kotak baru sekelas di dekatnya — itu objek yang sama yang bergerak cepat, dan kotak lamanya akan
    // terlihat sebagai "bayangan" yang tertinggal.
    const movedTo = (t: Track) => born.some((n) => n.box.cls === t.box.cls && nearby(t.box, n.box));
    this.tracks = [
      ...this.tracks.filter(
        (t) => !unmatched.has(t) || (nowMs - t.lastSeenMs <= holdMs && t.hits >= minHits && !movedTo(t)),
      ),
      ...born,
    ];

    return this.tracks
      .filter((t) => t.hits >= minHits)
      .map((t) => t.box)
      .sort((p, q) => q.score - p.score);
  }

  reset() {
    this.tracks = [];
  }
}

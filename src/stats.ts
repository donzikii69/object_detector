/** Statistik kecil tanpa dependensi (murni, bisa diuji di Node). */

export function mean(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}

/** Persentil dengan interpolasi linear; p dalam 0..100. */
export function percentile(xs: readonly number[], p: number): number {
  if (xs.length === 0) return 0;
  const a = [...xs].sort((x, y) => x - y);
  const pos = (Math.min(100, Math.max(0, p)) / 100) * (a.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return a[lo]! + (a[hi]! - a[lo]!) * (pos - lo);
}

/** Jendela geser berukuran tetap untuk angka HUD. */
export class RollingWindow {
  private xs: number[] = [];
  constructor(private readonly size: number) {}
  push(x: number) {
    this.xs.push(x);
    if (this.xs.length > this.size) this.xs.shift();
  }
  mean() {
    return mean(this.xs);
  }
  p95() {
    return percentile(this.xs, 95);
  }
  clear() {
    this.xs = [];
  }
}

/** FPS = jumlah hasil yang tiba dalam 1 detik terakhir. */
export class FpsCounter {
  private t: number[] = [];
  tick(nowMs: number) {
    this.t.push(nowMs);
    this.trim(nowMs);
  }
  fps(nowMs: number) {
    this.trim(nowMs);
    return this.t.length;
  }
  clear() {
    this.t = [];
  }
  private trim(nowMs: number) {
    const cutoff = nowMs - 1000;
    let i = 0;
    while (i < this.t.length && this.t[i]! < cutoff) i++;
    if (i > 0) this.t.splice(0, i);
  }
}

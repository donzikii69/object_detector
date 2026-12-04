/** Warna kotak dan label per kelas. */

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  s /= 100;
  l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [Math.round(255 * f(0)), Math.round(255 * f(8)), Math.round(255 * f(4))];
}

/** Warna kelas ke-i (i ≥ 1); sudut emas agar kelas bertetangga mudah dibedakan. */
export function classRgb(i: number): [number, number, number] {
  return hslToRgb((i * 137.5) % 360, 85, 55);
}

export type Rgba = [number, number, number, number];

/**
 * Peta warna untuk `segmentWorklet` (mode segmentasi): label pertama (latar) transparan,
 * label ke-i berwarna `classRgb(i)` dengan `alpha` 0..255.
 */
export function makeColormap<L extends string>(labels: readonly L[], alpha: number): Record<L, Rgba> {
  const out = {} as Record<L, Rgba>;
  labels.forEach((l, i) => {
    out[l] = i === 0 ? [0, 0, 0, 0] : [...classRgb(i), alpha];
  });
  return out;
}

/** Peta warna RGB (kunci 0xRRGGBB) → indeks kelas, untuk kelas 1..labelCount-1. */
export function colorKeyToClass(labelCount: number): Map<number, number> {
  const keyToClass = new Map<number, number>();
  for (let i = 1; i < labelCount; i++) {
    const [r, g, b] = classRgb(i);
    keyToClass.set((r << 16) | (g << 8) | b, i);
  }
  return keyToClass;
}

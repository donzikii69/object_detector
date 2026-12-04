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

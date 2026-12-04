/**
 * Pascaproses mode segmentasi (LR-ASPP), di thread JS. Fungsi murni, bisa diuji di Node.
 *
 * Masukan: buffer RGBA `size`×`size` dari `segmentWorklet` yang diwarnai dengan `makeColormap`.
 * Keluaran: peta kelas, garis tepi (kontur) per kelas, area terhubung (untuk posisi label), dan porsi kelas.
 */

export interface ClassMap {
  data: Uint8Array;
  w: number;
  h: number;
}

/** Area terhubung satu kelas; koordinat kotak pembatas ternormalisasi 0..1 terhadap persegi masukan. */
export interface Component {
  cls: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Porsi luas persegi yang ditempati area ini (0..1). */
  area: number;
}

/**
 * RGBA → peta kelas beresolusi `size/step`. Hanya warna yang cocok persis yang dihitung,
 * sehingga piksel tepi hasil interpolasi dianggap latar.
 */
export function classMapFromRgba(data: Uint8Array, size: number, step: number, keyToClass: Map<number, number>): ClassMap {
  const w = Math.floor(size / step);
  const h = w;
  const out = new Uint8Array(w * h);
  for (let gy = 0; gy < h; gy++) {
    const row = gy * step * size;
    for (let gx = 0; gx < w; gx++) {
      const o = (row + gx * step) << 2;
      if (data[o + 3] === 0) continue;
      const c = keyToClass.get((data[o]! << 16) | (data[o + 1]! << 8) | data[o + 2]!);
      if (c !== undefined) out[gy * w + gx] = c;
    }
  }
  return { data: out, w, h };
}

/**
 * Garis tepi: piksel berkelas (≠ 0) yang salah satu tetangga-4-nya berbeda kelas (atau berada di tepi gambar)
 * diberi warna kelasnya dengan alpha 255; piksel lain transparan. Hasil RGBA `w`×`h`.
 */
export function contourRgba(map: ClassMap, colorOf: (cls: number) => [number, number, number]): Uint8Array {
  const { data, w, h } = map;
  const out = new Uint8Array(w * h * 4);
  const cache = new Map<number, [number, number, number]>();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const c = data[p]!;
      if (c === 0) continue;
      const edge =
        x === 0 || y === 0 || x === w - 1 || y === h - 1 ||
        data[p - 1] !== c || data[p + 1] !== c || data[p - w] !== c || data[p + w] !== c;
      if (!edge) continue;
      let rgb = cache.get(c);
      if (!rgb) {
        rgb = colorOf(c);
        cache.set(c, rgb);
      }
      const o = p << 2;
      out[o] = rgb[0];
      out[o + 1] = rgb[1];
      out[o + 2] = rgb[2];
      out[o + 3] = 255;
    }
  }
  return out;
}

export interface ComponentOptions {
  /** Area yang lebih kecil dari porsi ini dibuang (serpihan/noise). */
  minAreaFrac?: number;
  maxComponents?: number;
}

/** Area terhubung (4-tetangga) per kelas ≠ 0, terurut dari yang terluas. */
export function componentsFromClassMap(map: ClassMap, { minAreaFrac = 0.01, maxComponents = 8 }: ComponentOptions = {}): Component[] {
  const { data, w, h } = map;
  const n = w * h;
  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  const minCells = Math.max(1, Math.ceil(minAreaFrac * n));
  const found: Component[] = [];

  for (let start = 0; start < n; start++) {
    const cls = data[start]!;
    if (cls === 0 || seen[start]) continue;
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    let minX = w, minY = h, maxX = -1, maxY = -1, count = 0;
    while (top > 0) {
      const p = stack[--top]!;
      const x = p % w;
      const y = (p - x) / w;
      count++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x > 0 && !seen[p - 1] && data[p - 1] === cls) { seen[p - 1] = 1; stack[top++] = p - 1; }
      if (x < w - 1 && !seen[p + 1] && data[p + 1] === cls) { seen[p + 1] = 1; stack[top++] = p + 1; }
      if (y > 0 && !seen[p - w] && data[p - w] === cls) { seen[p - w] = 1; stack[top++] = p - w; }
      if (y < h - 1 && !seen[p + w] && data[p + w] === cls) { seen[p + w] = 1; stack[top++] = p + w; }
    }
    if (count < minCells) continue;
    found.push({ cls, x: minX / w, y: minY / h, w: (maxX - minX + 1) / w, h: (maxY - minY + 1) / h, area: count / n });
  }

  found.sort((a, b) => b.area - a.area);
  return found.slice(0, maxComponents);
}

/** [kelas, porsi 0..1] per kelas ≠ 0, terurut dari yang terbesar, maksimal `k`. */
export function classShares(map: ClassMap, k: number): [number, number][] {
  const counts = new Map<number, number>();
  for (const c of map.data) if (c !== 0) counts.set(c, (counts.get(c) ?? 0) + 1);
  const n = map.data.length || 1;
  return [...counts.entries()]
    .map(([c, v]) => [c, v / n] as [number, number])
    .sort((a, b) => b[1] - a[1])
    .slice(0, k);
}

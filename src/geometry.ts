/**
 * Persegi tengah yang dilihat model, dalam koordinat layar.
 *
 * Resizer VisionCamera memutar bingkai ke orientasi tegak lalu memotong persegi tengah (`cover`).
 * Pratinjau kamera juga `cover` pada layar W×H. Maka persegi model berada di:
 *   skala s = max(W/uw, H/uh), offset (W-uw·s)/2, (H-uh·s)/2, sisi L = min(uw, uh)·s.
 */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function modelSquareOnScreen(uprightW: number, uprightH: number, viewW: number, viewH: number): Rect | null {
  if (uprightW <= 0 || uprightH <= 0 || viewW <= 0 || viewH <= 0) return null;
  const s = Math.max(viewW / uprightW, viewH / uprightH);
  const ox = (viewW - uprightW * s) / 2;
  const oy = (viewH - uprightH * s) / 2;
  const side = Math.min(uprightW, uprightH);
  const sx = (uprightW - side) / 2;
  const sy = (uprightH - side) / 2;
  return { x: ox + sx * s, y: oy + sy * s, w: side * s, h: side * s };
}

/** Ukuran bingkai setelah dirotasi tegak: orientasi 'left'/'right' menukar lebar dan tinggi. */
export function uprightSize(width: number, height: number, orientation: string): { w: number; h: number } {
  // Dipanggil dari thread kamera (worklet); tanpa direktif ini worklets menolak pemanggilan sinkronnya.
  'worklet';
  const swap = orientation === 'left' || orientation === 'right';
  return swap ? { w: height, h: width } : { w: width, h: height };
}

/**
 * Kotak ternormalisasi (0..1 terhadap persegi model) → koordinat layar, DIPOTONG ke batas layar.
 * Persegi model bisa lebih lebar dari layar (pratinjau `cover` di layar tinggi), jadi tanpa pemotongan
 * kotak di dekat tepi gambar akan tergambar di luar layar. Mengembalikan null bila sisa kotak < minSize.
 */
export function boxOnScreen(
  norm: { x: number; y: number; w: number; h: number },
  area: Rect,
  viewW: number,
  viewH: number,
  minSize = 8,
): Rect | null {
  const x0 = Math.max(0, area.x + norm.x * area.w);
  const y0 = Math.max(0, area.y + norm.y * area.h);
  const x1 = Math.min(viewW, area.x + (norm.x + norm.w) * area.w);
  const y1 = Math.min(viewH, area.y + (norm.y + norm.h) * area.h);
  if (x1 - x0 < minSize || y1 - y0 < minSize) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * Posisi label relatif terhadap kotak: di atas kotak bila muat, selain itu di dalam kotak;
 * lebar maksimum dibatasi agar tidak melewati tepi kanan layar.
 */
export function labelBox(box: Rect, viewW: number, labelH: number, maxW = 200): { top: number; maxWidth: number } {
  return {
    top: box.y >= labelH ? -labelH : 0,
    maxWidth: Math.max(0, Math.min(maxW, viewW - box.x)),
  };
}

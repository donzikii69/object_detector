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

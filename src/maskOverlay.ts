/**
 * Helper murni (worklet-safe) untuk merasterisasi mask biner instans ke kanvas RGBA `grid×grid`.
 * Grid 96×96 cocok dengan resolusi proto YOLO26n-seg (384 / 4), menjaga ukuran transfer ke JS ±36 KB/frame.
 */

export const MASK_GRID = 96;
export const MASK_ALPHA = 115; // ≈ 45% opacity

export interface PixelBox {
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
}

/**
 * Gambar satu mask instans (`mask`, gray uint8 ukuran `mw×mh`) ke buffer RGBA `out` (`grid×grid×4`)
 * dengan membatasi loop pada bounding box `box`. Piksel dengan nilai `< 128` dilewati (transparan).
 */
export function paintMask(
  out: Uint8Array,
  grid: number,
  mask: Uint8Array,
  mw: number,
  mh: number,
  box: PixelBox,
  rgb: readonly [number, number, number],
  alpha: number,
): void {
  'worklet';
  if (grid <= 0 || mw <= 0 || mh <= 0) return;
  const gx0 = Math.max(0, Math.floor((box.xmin / mw) * grid));
  const gx1 = Math.min(grid, Math.ceil((box.xmax / mw) * grid));
  const gy0 = Math.max(0, Math.floor((box.ymin / mh) * grid));
  const gy1 = Math.min(grid, Math.ceil((box.ymax / mh) * grid));
  if (gx1 <= gx0 || gy1 <= gy0) return;

  for (let gy = gy0; gy < gy1; gy++) {
    const sy = Math.min(mh - 1, Math.floor(((gy + 0.5) * mh) / grid));
    const rowOff = sy * mw;
    for (let gx = gx0; gx < gx1; gx++) {
      const sx = Math.min(mw - 1, Math.floor(((gx + 0.5) * mw) / grid));
      if ((mask[rowOff + sx] ?? 0) < 128) continue;
      const o = (gy * grid + gx) * 4;
      out[o] = rgb[0];
      out[o + 1] = rgb[1];
      out[o + 2] = rgb[2];
      out[o + 3] = alpha;
    }
  }
}

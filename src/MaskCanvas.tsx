import { useEffect, useMemo } from 'react';
import { AlphaType, Canvas, ColorType, Image as SkiaImage, Skia } from '@shopify/react-native-skia';

import type { Rect } from './geometry';

/**
 * Menggambar overlay mask RGBA (`grid×grid`) di atas area persegi model pada thread JS.
 * Gambar Skia dibebaskan (`dispose`) saat frame berikutnya tiba atau komponen dilepas.
 */
export function MaskOverlay({ rgba, grid, area }: { rgba: Uint8Array; grid: number; area: Rect }) {
  const img = useMemo(
    () =>
      Skia.Image.MakeImage(
        { width: grid, height: grid, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul },
        Skia.Data.fromBytes(rgba),
        grid * 4,
      ),
    [rgba, grid],
  );

  useEffect(() => () => img?.dispose(), [img]);

  if (!img) return null;
  return (
    <Canvas pointerEvents="none" style={{ position: 'absolute', left: area.x, top: area.y, width: area.w, height: area.h }}>
      <SkiaImage image={img} x={0} y={0} width={area.w} height={area.h} fit="fill" />
    </Canvas>
  );
}

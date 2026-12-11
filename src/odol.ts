/**
 * Sumber model & label aplikasi Seg Lite ODOL (GitHub Release `v1_odol`).
 * Model dilatih dengan notebook `fine_tune/odol/finetune_odol_mobilenetv3.ipynb` pada "Dataset Utama ODOL"
 * (Roboflow Universe, CC BY 4.0). Kedua model memakai `labels.json` yang sama.
 */
import { useEffect, useState } from 'react';

const RELEASE = 'https://github.com/donzikii69/seg-lite-odol_model/releases/download/v1_odol';

export const LABELS_URL = `${RELEASE}/labels.json`;
/** SSDLite320 + MobileNetV3-Large, FP32. Masukan 320×320 RGB 0..1; keluaran box xyxy piksel, skor, kelas. */
export const DET_MODEL_URL = `${RELEASE}/ssdlite320_mobilenet_v3_large_odol_xnnpack_fp32.pte`;
export const DET_MODEL_ID = 'ssdlite320-mobilenet-v3-large-odol-v1-xnnpack-fp32';
/** LR-ASPP + MobileNetV3-Large, FP32. Masukan 256×256 RGB 0..1 (normalisasi ImageNet di dalam model); keluaran logits. */
export const SEG_MODEL_URL = `${RELEASE}/lraspp_mobilenet_v3_large_odol_256_xnnpack_fp32.pte`;
export const SEG_MODEL_ID = 'lraspp-mobilenet-v3-large-odol-256-v1-xnnpack-fp32';

/** Unduh `labels.json` (`{ "labels": string[] }`) sekali saat layar dibuka. */
export function useRemoteLabels(url: string = LABELS_URL) {
  const [labels, setLabels] = useState<string[] | null>(null);
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`label HTTP ${res.status}`);
        return res.json();
      })
      .then((json: unknown) => {
        const list = (json as { labels?: unknown } | null)?.labels;
        if (!Array.isArray(list) || list.length === 0 || !list.every((l) => typeof l === 'string')) {
          throw new Error('format labels.json tidak valid (butuh { "labels": string[] })');
        }
        setLabels(list);
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        setError(e instanceof Error ? e : new Error(String(e)));
      });
    return () => controller.abort();
  }, [url]);
  return { labels, error };
}

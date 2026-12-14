import { models, type InstanceSegmenterModel, type ObjectDetectorModel } from 'react-native-executorch';

import { SSDLITE_CLASSES, YOLO_CLASSES, type ClassTable } from './labels';

const SSDLITE_RELEASE_BASE = 'https://github.com/donzikii69/seg-lite-models/releases/download/v1';
const YOLO_RELEASE_BASE = 'https://github.com/donzikii69/yolo26_objt_detect/releases/download/v11';

/** Seluruh asset release v11 hasil notebook training YOLO26n & YOLO26n-seg. */
export const YOLO_RELEASE_URLS = {
  labels: `${YOLO_RELEASE_BASE}/labels.json`,
  detModel: `${YOLO_RELEASE_BASE}/yolo26n_desk_384_xnnpack_fp32.pte`,
  segModel: `${YOLO_RELEASE_BASE}/yolo26n_seg_desk_384_xnnpack_fp32.pte`,
  detMetrics: `${YOLO_RELEASE_BASE}/metrics_det.json`,
  segMetrics: `${YOLO_RELEASE_BASE}/metrics_seg.json`,
} as const;

const YOLO_COMMON_OPTS = {
  boxFormat: 'xyxy' as const,
  interpolation: 'linear' as const,
  normalizeOpts: { alpha: 1 / 255.0, beta: 0.0 },
  defaultConfidenceThreshold: 0.25,
  defaultIouThreshold: 0.7,
};

export type DetectorModelKey = 'ssdlite' | 'yolo26n' | 'yolo26n-seg';

export interface DetectorProfile {
  readonly key: DetectorModelKey;
  readonly task: 'detect' | 'segment';
  /** Teks pendek untuk chip ganti model dan header HUD. */
  readonly title: string;
  /** Deskripsi ringkas model di panel HUD. */
  readonly subtitle: string;
  /** ID model di JSON sesi rekam & `make_report.mjs`. */
  readonly modelId: string;
  readonly inputSize: number;
  readonly confidence: number;
  readonly classes: ClassTable;
  readonly labelsUrl: string;
  readonly modelPath: string;
  readonly detectorOpts?: Omit<ObjectDetectorModel<'xyxy', string>['modelOpts'], 'labels'>;
  readonly segmenterOpts?: Omit<InstanceSegmenterModel<'xyxy', string>['modelOpts'], 'labels'>;
  readonly downloadMb: number;
}

const SSDLITE_BASE_OPTS = models.objectDetection.SSDLITE320_MOBILENET_V3_LARGE.XNNPACK_FP32.modelOpts;

export const SSDLITE: DetectorProfile = {
  key: 'ssdlite',
  task: 'detect',
  title: 'SSDLite',
  subtitle: 'Mode deteksi · SSDLite MobileNetV3 (16 kelas)',
  modelId: 'model-v1-ssdlite320-mobilenet-v3-large',
  inputSize: 320,
  /**
   * Ambang skor deteksi (bawaan model 0,5). Diturunkan agar kelas yang skornya rendah pada model v1
   * (Buku, Gunting, Pena, Kacamata) tetap muncul; konsekuensinya sedikit lebih banyak kotak palsu.
   */
  confidence: 0.4,
  classes: SSDLITE_CLASSES,
  labelsUrl: `${SSDLITE_RELEASE_BASE}/labels.json`,
  modelPath: `${SSDLITE_RELEASE_BASE}/model_v1.pte`,
  detectorOpts: SSDLITE_BASE_OPTS,
  downloadMb: 10,
};

export const YOLO26N: DetectorProfile = {
  key: 'yolo26n',
  task: 'detect',
  title: 'YOLO26n',
  subtitle: 'Mode deteksi · YOLO26n 384 (12 kelas)',
  modelId: 'yolo26n-desk-384-xnnpack-fp32',
  inputSize: 384,
  confidence: 0.25,
  classes: YOLO_CLASSES,
  labelsUrl: YOLO_RELEASE_URLS.labels,
  modelPath: YOLO_RELEASE_URLS.detModel,
  detectorOpts: { ...YOLO_COMMON_OPTS, resizeMode: 'letterbox' },
  downloadMb: 10,
};

export const YOLO26N_SEG: DetectorProfile = {
  key: 'yolo26n-seg',
  task: 'segment',
  title: 'YOLO26n-seg',
  subtitle: 'Mode segmentasi · YOLO26n-seg 384 (12 kelas)',
  modelId: 'yolo26n-seg-desk-384-xnnpack-fp32',
  inputSize: 384,
  confidence: 0.25,
  classes: YOLO_CLASSES,
  labelsUrl: YOLO_RELEASE_URLS.labels,
  modelPath: YOLO_RELEASE_URLS.segModel,
  segmenterOpts: { ...YOLO_COMMON_OPTS, resizeMode: 'stretch', defaultMaskThreshold: 0.5 },
  downloadMb: 11,
};

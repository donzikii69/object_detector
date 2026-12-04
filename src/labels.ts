/**
 * Barang meja kerja yang ditampilkan, dipilih dari 80 kelas COCO milik SSDLite.
 * Deteksi kelas COCO lain (orang, kendaraan, hewan, makanan, …) dibuang.
 * COCO tidak punya kelas "tumbler": tumbler biasanya terdeteksi sebagai `bottle` atau `cup`.
 */
export const DESK_CLASSES = [
  { coco: 'book', name: 'Buku' },
  { coco: 'dining table', name: 'Meja' },
  { coco: 'tv', name: 'Monitor' },
  { coco: 'laptop', name: 'Laptop' },
  { coco: 'mouse', name: 'Mouse' },
  { coco: 'keyboard', name: 'Keyboard' },
  { coco: 'cell phone', name: 'HP' },
  { coco: 'bottle', name: 'Botol/Tumbler' },
  { coco: 'cup', name: 'Gelas' },
  { coco: 'chair', name: 'Kursi' },
  { coco: 'clock', name: 'Jam' },
  { coco: 'scissors', name: 'Gunting' },
  { coco: 'remote', name: 'Remote' },
] as const;

const INDEX_BY_COCO = new Map<string, number>(DESK_CLASSES.map((c, i) => [c.coco, i + 1]));

/** Indeks kelas meja kerja (1-based, dipakai untuk warna `classRgb`), atau `undefined` bila bukan barang meja kerja. */
export function deskClassIndex(cocoLabel: string): number | undefined {
  return INDEX_BY_COCO.get(cocoLabel);
}

/** Nama tampilan untuk indeks dari `deskClassIndex`. */
export function deskClassName(i: number): string {
  return DESK_CLASSES[i - 1]?.name ?? `Kelas ${i}`;
}

/** Mode segmentasi (LR-ASPP): nama Indonesia 21 kelas PASCAL VOC, urutan sama dengan label model (0 = latar). */
export const VOC_NAMES_ID = [
  'Latar',
  'Pesawat', 'Sepeda', 'Burung', 'Perahu', 'Botol', 'Bus', 'Mobil', 'Kucing', 'Kursi', 'Sapi',
  'Meja makan', 'Anjing', 'Kuda', 'Motor', 'Orang', 'Tanaman pot', 'Domba', 'Sofa', 'Kereta', 'TV/monitor',
] as const;

export function vocClassName(i: number): string {
  return VOC_NAMES_ID[i] ?? `Kelas ${i}`;
}

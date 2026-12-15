/**
 * Barang meja kerja yang dikenali model deteksi v1 (SSDLite MobileNetV3-Large dilatih ulang).
 * `label` sama persis dengan isi `labels.json` di release model (indeks 0 = `background` tidak ditampilkan).
 * Label yang tidak ada di daftar ini dibuang.
 */
export const DESK_CLASSES = [
  { label: 'Book', name: 'Buku' },
  { label: 'Laptop', name: 'Laptop' },
  { label: 'Computer mouse', name: 'Mouse' },
  { label: 'Computer keyboard', name: 'Keyboard' },
  { label: 'Computer monitor', name: 'Monitor' },
  { label: 'Mobile phone', name: 'HP' },
  { label: 'Bottle', name: 'Botol/Tumbler' },
  { label: 'Mug', name: 'Mug' },
  { label: 'Coffee cup', name: 'Gelas Kopi' },
  { label: 'Scissors', name: 'Gunting' },
  { label: 'Remote control', name: 'Remote' },
  { label: 'Lamp', name: 'Lampu' },
  { label: 'Headphones', name: 'Headphone' },
  { label: 'Pen', name: 'Pena' },
  { label: 'Calculator', name: 'Kalkulator' },
  { label: 'Glasses', name: 'Kacamata' },
] as const;

const INDEX_BY_LABEL = new Map<string, number>(DESK_CLASSES.map((c, i) => [c.label, i + 1]));

/** Indeks kelas meja kerja (1-based, dipakai untuk warna `classRgb`), atau `undefined` bila bukan barang meja kerja. */
export function deskClassIndex(label: string): number | undefined {
  return INDEX_BY_LABEL.get(label);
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

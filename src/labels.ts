export interface ClassEntry {
  readonly label: string;
  readonly name: string;
}

export interface ClassTable {
  readonly entries: readonly ClassEntry[];
  readonly labels: readonly string[];
  readonly names: readonly string[];
  /** Indeks 1-based (dipakai untuk warna `classRgb`), atau `undefined` bila label tidak ada di tabel. */
  index(label: string): number | undefined;
  /** Nama tampilan Indonesia untuk indeks 1-based dari `index`. */
  name(i: number): string;
}

/** Bangun tabel lookup label model → indeks warna 1-based & nama tampilan Indonesia. */
export function makeClassTable(entries: readonly ClassEntry[]): ClassTable {
  const byLabel = new Map<string, number>(entries.map((c, i) => [c.label, i + 1]));
  return {
    entries,
    labels: entries.map((c) => c.label),
    names: entries.map((c) => c.name),
    index: (label) => byLabel.get(label),
    name: (i) => entries[i - 1]?.name ?? `Kelas ${i}`,
  };
}

/**
 * Parse isi `labels.json` jarak jauh: menerima format array `string[]` (rilis YOLO26 v11)
 * maupun objek `{ "labels": string[] }` (rilis SSDLite v1).
 */
export function parseRemoteLabels(json: unknown): string[] {
  const raw = Array.isArray(json)
    ? json
    : json && typeof json === 'object' && 'labels' in json
      ? (json as { labels?: unknown }).labels
      : undefined;
  if (!Array.isArray(raw) || raw.length === 0 || !raw.every((l) => typeof l === 'string')) {
    throw new Error('format labels.json tidak valid (butuh string[] atau { "labels": string[] })');
  }
  return raw;
}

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

export const SSDLITE_CLASSES = makeClassTable(DESK_CLASSES);

/** Indeks kelas meja kerja (1-based, dipakai untuk warna `classRgb`), atau `undefined` bila bukan barang meja kerja. */
export function deskClassIndex(label: string): number | undefined {
  return SSDLITE_CLASSES.index(label);
}

/** Nama tampilan untuk indeks dari `deskClassIndex`. */
export function deskClassName(i: number): string {
  return SSDLITE_CLASSES.name(i);
}

/**
 * 12 kelas benda sekitar meja pada model YOLO26n & YOLO26n-seg (subset COCO 2017).
 * Urutan sama persis dengan `CLASSES` di notebook dan `labels.json` pada release v11.
 */
export const YOLO_DESK_CLASSES = [
  { label: 'laptop', name: 'Laptop' },
  { label: 'mouse', name: 'Mouse' },
  { label: 'keyboard', name: 'Keyboard' },
  { label: 'tv', name: 'Monitor/TV' },
  { label: 'cell phone', name: 'HP' },
  { label: 'remote', name: 'Remote' },
  { label: 'book', name: 'Buku' },
  { label: 'bottle', name: 'Botol/Tumbler' },
  { label: 'cup', name: 'Gelas/Mug' },
  { label: 'scissors', name: 'Gunting' },
  { label: 'clock', name: 'Jam' },
  { label: 'chair', name: 'Kursi' },
] as const;

export const YOLO_CLASSES = makeClassTable(YOLO_DESK_CLASSES);

/** Mode segmentasi (LR-ASPP): nama Indonesia 21 kelas PASCAL VOC, urutan sama dengan label model (0 = latar). */
export const VOC_NAMES_ID = [
  'Latar',
  'Pesawat', 'Sepeda', 'Burung', 'Perahu', 'Botol', 'Bus', 'Mobil', 'Kucing', 'Kursi', 'Sapi',
  'Meja makan', 'Anjing', 'Kuda', 'Motor', 'Orang', 'Tanaman pot', 'Domba', 'Sofa', 'Kereta', 'TV/monitor',
] as const;

export function vocClassName(i: number): string {
  return VOC_NAMES_ID[i] ?? `Kelas ${i}`;
}

/**
 * Kelas kendaraan ODOL (Over Dimension Over Loading) dari model `v1_odol`.
 * `label` sama persis dengan isi `labels.json` di release model, dengan urutan yang sama (indeks 0 = `background`
 * tidak ditampilkan), sehingga indeks di sini + 1 = indeks kelas model = indeks warna `classRgb`.
 */
export const ODOL_CLASSES = [
  { label: 'Bak_Normal', name: 'Bak Normal' },
  { label: 'Bak_Overload', name: 'Bak Overload (ODOL)' },
  { label: 'Truk_Boks', name: 'Truk Boks' },
] as const;

const INDEX_BY_LABEL = new Map<string, number>(ODOL_CLASSES.map((c, i) => [c.label, i + 1]));

/** Indeks kelas ODOL (1-based), atau `undefined` bila label tidak dikenal / `background`. */
export function odolClassIndex(label: string): number | undefined {
  return INDEX_BY_LABEL.get(label);
}

/** Nama tampilan untuk indeks dari `odolClassIndex`. */
export function odolClassName(i: number): string {
  return ODOL_CLASSES[i - 1]?.name ?? `Kelas ${i}`;
}

/** Nama tampilan untuk label mentah model (mode segmentasi); label tak dikenal ditampilkan apa adanya. */
export function odolLabelName(label: string): string {
  const i = odolClassIndex(label);
  return i === undefined ? label : odolClassName(i);
}

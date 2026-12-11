import type { ReactNode } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import DeviceInfo from 'react-native-device-info';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ODOL_CLASSES } from './labels';
import { classRgb } from './palette';
import { colors } from './theme';

/** Kelas kendaraan ODOL yang dikenali; indeks di sini + 1 = indeks warna (`classRgb`). */
const CLASSES = ODOL_CLASSES.map((c) => c.name);

const STEPS = [
  'Tekan "Mulai Deteksi" dan izinkan akses kamera.',
  'Tunggu label dan model selesai diunduh (deteksi ±9 MB, segmentasi ±13 MB; hanya sekali, butuh internet).',
  'Arahkan kamera belakang ke truk dari samping atau belakang, usahakan seluruh bak terlihat.',
  'Kotak berwarna menandai truk beserta kelasnya; tombol "⇄ Segmentasi" menandai area bak per piksel.',
  'Tekan "Rekam 60 dtk" bila ingin mengukur kecepatan model.',
];

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{title}</Text>
      {children}
    </View>
  );
}

export function HomeScreen({ onStart }: { onStart: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 24, paddingBottom: 24 }]}>
        <View style={styles.header}>
          <View style={styles.brand}>
            <Image source={require('../assets/odol.jpeg')} style={styles.logo} accessibilityLabel="Logo Seg Lite ODOL" />
            <Text style={styles.title}>Seg Lite ODOL</Text>
          </View>
          <Text style={styles.subtitle}>Deteksi & segmentasi truk ODOL real-time di perangkat</Text>
        </View>

        <Card title="Tentang">
          <Text style={styles.body}>
            Aplikasi ini membantu mengenali kendaraan ODOL (Over Dimension Over Loading), yaitu truk yang muatannya
            melebihi dimensi atau beban bak, langsung dari kamera. Mode deteksi memakai SSDLite dan mode segmentasi memakai
            LR-ASPP, keduanya dengan backbone MobileNetV3-Large (Howard dkk., 2019,{' '}
            <Text style={styles.italic}>Searching for MobileNetV3</Text>, §6.3 dan §6.4). Kedua model dilatih ulang pada
            "Dataset Utama ODOL" (Roboflow Universe, CC BY 4.0) dan dijalankan sepenuhnya di HP dengan ExecuTorch (XNNPACK,
            CPU). Tidak ada gambar yang dikirim ke server.
          </Text>
        </Card>

        <Card title="Cara pakai">
          {STEPS.map((s, i) => (
            <View key={i} style={styles.step}>
              <Text style={styles.stepNum}>{i + 1}</Text>
              <Text style={[styles.body, styles.stepText]}>{s}</Text>
            </View>
          ))}
        </Card>

        <Card title="Kelas yang dikenali">
          <View style={styles.chips}>
            {CLASSES.map((c, i) => {
              const [r, g, b] = classRgb(i + 1);
              return (
                <View key={c} style={styles.chip}>
                  <View style={[styles.dot, { backgroundColor: `rgb(${r},${g},${b})` }]} />
                  <Text style={styles.chipText}>{c}</Text>
                </View>
              );
            })}
          </View>
          <Text style={styles.note}>
            Kendaraan lain diabaikan. Hasilnya alat bantu visual, bukan pengukuran dimensi atau berat resmi.
          </Text>
        </Card>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <Pressable style={({ pressed }) => [styles.btn, pressed && styles.btnPressed]} onPress={onStart}>
          <Text style={styles.btnText}>Mulai Deteksi</Text>
        </Pressable>
        <Text style={styles.version}>
          v{DeviceInfo.getVersion()} · SSDLite + LR-ASPP MobileNetV3 · model v1_odol
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: 16, gap: 14 },
  header: { gap: 4, marginBottom: 6 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logo: { width: 56, height: 56, borderRadius: 14 },
  title: { color: colors.accent, fontSize: 28, fontWeight: '800', flexShrink: 1 },
  subtitle: { color: colors.muted, fontSize: 14 },
  card: { backgroundColor: '#121923', borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 10 },
  cardTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  body: { color: colors.text, fontSize: 13, lineHeight: 20 },
  italic: { fontStyle: 'italic' },
  step: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  stepNum: {
    color: '#04140D', backgroundColor: colors.accent, width: 22, height: 22, borderRadius: 11,
    textAlign: 'center', lineHeight: 22, fontWeight: '700', fontSize: 12, overflow: 'hidden',
  },
  stepText: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, borderWidth: 1, borderColor: colors.border,
    paddingVertical: 4, paddingHorizontal: 10,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  chipText: { color: colors.text, fontSize: 12 },
  note: { color: colors.muted, fontSize: 12 },
  footer: { paddingHorizontal: 16, paddingTop: 12, gap: 8, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.bg },
  btn: { backgroundColor: colors.accent, borderRadius: 12, paddingVertical: 15, alignItems: 'center' },
  btnPressed: { opacity: 0.8 },
  btnText: { color: '#04140D', fontWeight: '800', fontSize: 16 },
  version: { color: colors.muted, fontSize: 11, textAlign: 'center' },
});

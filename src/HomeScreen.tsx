import type { ReactNode } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import DeviceInfo from 'react-native-device-info';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DESK_CLASSES } from './labels';
import { classRgb } from './palette';
import { colors } from './theme';

/** Barang meja kerja yang dikenali; indeks di sini + 1 = indeks warna (`classRgb`). */
const CLASSES = DESK_CLASSES.map((c) => c.name);

const STEPS = [
  'Tekan "Mulai Deteksi" dan izinkan akses kamera.',
  'Tunggu model selesai diunduh (±14 MB, hanya sekali, butuh internet).',
  'Arahkan kamera belakang ke meja kerja; barang yang dikenali ditandai kotak dengan namanya di kiri atas.',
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
            <Image source={require('../assets/logo.png')} style={styles.logo} accessibilityLabel="Logo Seg Lite" />
            <Text style={styles.title}>Seg Lite</Text>
          </View>
          <Text style={styles.subtitle}>Deteksi barang meja kerja real-time di perangkat</Text>
        </View>

        <Card title="Tentang">
          <Text style={styles.body}>
            Aplikasi ini mendeteksi barang di meja kerja lewat kamera secara langsung dan menandainya dengan kotak berlabel.
            Modelnya SSDLite dengan backbone MobileNetV3-Large (Howard dkk., 2019,{' '}
            <Text style={styles.italic}>Searching for MobileNetV3</Text>), dilatih pada dataset COCO dan dijalankan
            sepenuhnya di HP dengan ExecuTorch (XNNPACK, CPU). Tidak ada gambar yang dikirim ke server. Di layar kamera, tombol
            "⇄ Segmentasi" membuka mode kedua: segmentasi semantik LR-ASPP (§6.4 jurnal) yang menandai area tiap kelas
            dengan kotak berlabel.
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

        <Card title="Barang yang dikenali">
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
            Barang lain (orang, hewan, kendaraan, dll.) diabaikan. Tumbler dikenali sebagai "Botol/Tumbler" atau "Gelas"
            karena dataset COCO tidak punya kelas tumbler.
          </Text>
        </Card>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <Pressable style={({ pressed }) => [styles.btn, pressed && styles.btnPressed]} onPress={onStart}>
          <Text style={styles.btnText}>Mulai Deteksi</Text>
        </Pressable>
        <Text style={styles.version}>
          v{DeviceInfo.getVersion()} · SSDLite320 MobileNetV3 Large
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
  title: { color: colors.accent, fontSize: 32, fontWeight: '800' },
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

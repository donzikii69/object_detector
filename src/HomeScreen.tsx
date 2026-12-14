import type { ReactNode } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import DeviceInfo from 'react-native-device-info';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DESK_CLASSES, YOLO_DESK_CLASSES } from './labels';
import { classRgb } from './palette';
import { colors } from './theme';

/** Barang meja kerja yang dikenali; indeks di sini + 1 = indeks warna (`classRgb`). */
const SSDLITE_NAMES = DESK_CLASSES.map((c) => c.name);
const YOLO_NAMES = YOLO_DESK_CLASSES.map((c) => c.name);

const STEPS = [
  'Tekan "Mulai Deteksi" dan izinkan akses kamera.',
  'Tunggu model selesai diunduh (±4–11 MB tergantung model, hanya sekali, butuh internet).',
  'Arahkan kamera belakang ke meja kerja; barang yang dikenali ditandai kotak (dan mask pada YOLO26n-seg).',
  'Gunakan tombol "Model: …" untuk membandingkan SSDLite vs YOLO26n (deteksi) atau LR-ASPP vs YOLO26n-seg (segmentasi).',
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
            Aplikasi ini mendeteksi dan mensegmentasi barang di meja kerja lewat kamera secara langsung sepenuhnya di HP dengan
            ExecuTorch (XNNPACK, CPU). Tidak ada gambar yang dikirim ke server.{'\n\n'}
            <Text style={{ fontWeight: '700' }}>Mode Deteksi:</Text> SSDLite MobileNetV3-Large (Howard dkk., 2019,{' '}
            <Text style={styles.italic}>Searching for MobileNetV3</Text>, 16 kelas) atau YOLO26n (384×384, 12 kelas COCO).{'\n'}
            <Text style={{ fontWeight: '700' }}>Mode Segmentasi ("⇄ Segmentasi"):</Text> LR-ASPP (§6.4 jurnal, 21 kelas VOC)
            atau YOLO26n-seg (384×384, mask instans per objek dengan Skia). Tekan tombol "Model: …" di layar kamera untuk
            berganti model.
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
          <Text style={styles.subTitle}>SSDLite MobileNetV3 (16 kelas)</Text>
          <View style={styles.chips}>
            {SSDLITE_NAMES.map((c, i) => {
              const [r, g, b] = classRgb(i + 1);
              return (
                <View key={`ssd-${c}`} style={styles.chip}>
                  <View style={[styles.dot, { backgroundColor: `rgb(${r},${g},${b})` }]} />
                  <Text style={styles.chipText}>{c}</Text>
                </View>
              );
            })}
          </View>
          <Text style={[styles.subTitle, { marginTop: 4 }]}>YOLO26n &amp; YOLO26n-seg (12 kelas COCO)</Text>
          <View style={styles.chips}>
            {YOLO_NAMES.map((c, i) => {
              const [r, g, b] = classRgb(i + 1);
              return (
                <View key={`yolo-${c}`} style={styles.chip}>
                  <View style={[styles.dot, { backgroundColor: `rgb(${r},${g},${b})` }]} />
                  <Text style={styles.chipText}>{c}</Text>
                </View>
              );
            })}
          </View>
          <Text style={styles.note}>
            Barang lain diabaikan. Tumbler dikenali sebagai "Botol/Tumbler" karena model tidak punya kelas tumbler tersendiri.
          </Text>
        </Card>

        <Card title="Lisensi">
          <Text style={styles.body}>
            Model dan weights YOLO26n / YOLO26n-seg dari Ultralytics berlisensi <Text style={{ fontWeight: '700' }}>AGPL-3.0</Text>
            , sehingga distribusi aplikasi ini mengikuti lisensi AGPL-3.0. Anotasi COCO berlisensi CC BY 4.0. Asset model YOLO26
            tersedia di github.com/donzikii69/yolo26_objt_detect (release v11).
          </Text>
        </Card>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <Pressable style={({ pressed }) => [styles.btn, pressed && styles.btnPressed]} onPress={onStart}>
          <Text style={styles.btnText}>Mulai Deteksi</Text>
        </Pressable>
        <Text style={styles.version}>
          v{DeviceInfo.getVersion()} · SSDLite320 v1 · YOLO26n / YOLO26n-seg v11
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
  subTitle: { color: colors.muted, fontSize: 12, fontWeight: '600' },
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

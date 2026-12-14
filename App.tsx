import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { setTelemetryEnabled } from 'react-native-executorch';

import { HomeScreen } from './src/HomeScreen';
import { LiveScreen } from './src/LiveScreen';
import { SegmentScreen } from './src/SegmentScreen';
import { SSDLITE, YOLO26N, YOLO26N_SEG } from './src/models';
import { colors } from './src/theme';

/** 'live' = mode deteksi (SSDLite / YOLO26n), 'seg' = mode segmentasi (LR-ASPP / YOLO26n-seg). Hanya satu yang aktif. */
type Screen = 'home' | 'live' | 'seg';

export default function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const [detModel, setDetModel] = useState<'ssdlite' | 'yolo26n'>('ssdlite');
  const [segModel, setSegModel] = useState<'lraspp' | 'yolo26n-seg'>('lraspp');
  useEffect(() => {
    // Hanya unduhan model yang butuh jaringan; matikan event unduhan anonim library.
    setTelemetryEnabled(false);
  }, []);
  return (
    <SafeAreaProvider>
      <View style={styles.root}>
        <StatusBar style="light" />
        {/* Kamera, izin, dan model baru dimulai saat layar kamera dibuka; dilepas lagi saat kembali atau ganti mode/model. */}
        {screen === 'home' && <HomeScreen onStart={() => setScreen('live')} />}
        {screen === 'live' && (
          <LiveScreen
            key={detModel}
            profile={detModel === 'ssdlite' ? SSDLITE : YOLO26N}
            onBack={() => setScreen('home')}
            onSwitchModel={() => setDetModel((m) => (m === 'ssdlite' ? 'yolo26n' : 'ssdlite'))}
            switchModeLabel="⇄ Segmentasi"
            onSwitchMode={() => setScreen('seg')}
          />
        )}
        {screen === 'seg' && segModel === 'lraspp' && (
          <SegmentScreen
            onBack={() => setScreen('home')}
            onSwitchModel={() => setSegModel('yolo26n-seg')}
            onSwitchMode={() => setScreen('live')}
          />
        )}
        {screen === 'seg' && segModel === 'yolo26n-seg' && (
          <LiveScreen
            key="yolo26n-seg"
            profile={YOLO26N_SEG}
            onBack={() => setScreen('home')}
            onSwitchModel={() => setSegModel('lraspp')}
            switchModeLabel="⇄ Deteksi"
            onSwitchMode={() => setScreen('live')}
          />
        )}
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: colors.bg } });

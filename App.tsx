import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { setTelemetryEnabled } from 'react-native-executorch';

import { HomeScreen } from './src/HomeScreen';
import { LiveScreen } from './src/LiveScreen';
import { SegmentScreen } from './src/SegmentScreen';
import { colors } from './src/theme';

/** 'live' = mode deteksi (SSDLite), 'seg' = mode segmentasi (LR-ASPP). Hanya satu yang aktif. */
type Screen = 'home' | 'live' | 'seg';

export default function App() {
  const [screen, setScreen] = useState<Screen>('home');
  useEffect(() => {
    // Hanya unduhan label & model dari GitHub Release yang butuh jaringan; matikan event unduhan anonim.
    setTelemetryEnabled(false);
  }, []);
  return (
    <SafeAreaProvider>
      <View style={styles.root}>
        <StatusBar style="light" />
        {/* Kamera, izin, dan model baru dimulai saat layar kamera dibuka; dilepas lagi saat kembali atau ganti mode. */}
        {screen === 'home' && <HomeScreen onStart={() => setScreen('live')} />}
        {screen === 'live' && <LiveScreen onBack={() => setScreen('home')} onSwitchMode={() => setScreen('seg')} />}
        {screen === 'seg' && <SegmentScreen onBack={() => setScreen('home')} onSwitchMode={() => setScreen('live')} />}
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: colors.bg } });

import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { setTelemetryEnabled } from 'react-native-executorch';

import { HomeScreen } from './src/HomeScreen';
import { LiveScreen } from './src/LiveScreen';
import { colors } from './src/theme';

type Screen = 'home' | 'live';

export default function App() {
  const [screen, setScreen] = useState<Screen>('home');
  useEffect(() => {
    // Hanya unduhan model dari Hugging Face yang butuh jaringan; matikan event unduhan anonim.
    setTelemetryEnabled(false);
  }, []);
  return (
    <SafeAreaProvider>
      <View style={styles.root}>
        <StatusBar style="light" />
        {screen === 'home' ? (
          <HomeScreen onStart={() => setScreen('live')} />
        ) : (
          // Kamera, izin, dan model baru dimulai saat layar deteksi dibuka; dilepas lagi saat kembali.
          <LiveScreen onBack={() => setScreen('home')} />
        )}
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: colors.bg } });

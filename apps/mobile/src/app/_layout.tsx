import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { AnimatedSplash } from '@/components/AnimatedSplash';
import { StatusBar } from 'expo-status-bar';
import { FavoritesProvider } from '@/lib/favorites';
import { PlaceProvider } from '@/lib/place';
import { Platform } from 'react-native';
import { sendCrashReport } from '@/lib/api';
import { createCrashReporter, installCrashHandler } from '@/lib/crash-report';
import { brand } from '@/lib/theme';
import appConfig from '../../app.json';

// The system splash stays up until the animated opening has drawn the same
// picture over it (components/AnimatedSplash), then goes without a fade.
SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ duration: 0, fade: false });

// Unhandled JavaScript errors are reported to the Nhonga API (OPS-06).
// Installed once, when the app starts; skipped in development, where the red
// box already shows the error.
if (!__DEV__) {
  installCrashHandler(
    createCrashReporter(
      { platform: `${Platform.OS} ${Platform.Version}`, release: appConfig.expo.version },
      sendCrashReport,
    ),
  );
}

// Root navigator: the tab group plus a pushed product-detail screen.
export default function RootLayout() {
  return (
    <FavoritesProvider>
      <PlaceProvider>
        <StatusBar style="dark" />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: brand.soft },
            headerTintColor: brand.text,
            headerTitleStyle: { fontWeight: '700' },
            contentStyle: { backgroundColor: brand.bg },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="produto/[slug]" options={{ title: 'Produto' }} />
          <Stack.Screen name="planos" options={{ title: 'Nhonga Pro' }} />
          <Stack.Screen name="publicar" options={{ title: 'Publicar anúncio' }} />
          <Stack.Screen name="editar/[slug]" options={{ title: 'Editar anúncio' }} />
          <Stack.Screen name="mensagens/index" options={{ title: 'Mensagens' }} />
          <Stack.Screen name="mensagens/[id]" options={{ title: 'Conversa' }} />
          <Stack.Screen name="mensagens/novo" options={{ title: 'Nova mensagem' }} />
        </Stack>
        <AnimatedSplash />
      </PlaceProvider>
    </FavoritesProvider>
  );
}

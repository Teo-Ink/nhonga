import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { AnimatedSplash } from '@/components/AnimatedSplash';
import { LanguageWelcome } from '@/components/LanguageWelcome';
import { NoticeTaps } from '@/components/NoticeTaps';
import { StatusBar } from 'expo-status-bar';
import { FavoritesProvider } from '@/lib/favorites';
import { PlaceProvider } from '@/lib/place';
import { Platform } from 'react-native';
import { sendCrashReport } from '@/lib/api';
import { createCrashReporter, installCrashHandler } from '@/lib/crash-report';
import { brand } from '@/lib/theme';
import appConfig from '../../app.json';
import { t, useLang } from '@/lib/i18n';
import '@/lib/i18n-store';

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
  // Changing the language redraws every screen in the new one (APP-I18N).
  const lang = useLang();
  return (
    <FavoritesProvider>
      <PlaceProvider>
        <StatusBar style="dark" />
        <Stack
          key={lang}
          screenOptions={{
            headerStyle: { backgroundColor: brand.soft },
            headerTintColor: brand.text,
            headerTitleStyle: { fontWeight: '700' },
            contentStyle: { backgroundColor: brand.bg },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="produto/[slug]" options={{ title: t('Produto') }} />
          <Stack.Screen name="planos" options={{ title: t('Nhonga Pro') }} />
          <Stack.Screen name="publicar" options={{ title: t('Publicar anúncio') }} />
          <Stack.Screen name="editar/[slug]" options={{ title: t('Editar anúncio') }} />
          <Stack.Screen name="compras/index" options={{ title: t('Compras e vendas') }} />
          <Stack.Screen name="compras/[id]" options={{ title: t('Compra Protegida') }} />
          <Stack.Screen name="mensagens/index" options={{ title: t('Mensagens') }} />
          <Stack.Screen name="mensagens/[id]" options={{ title: t('Conversa') }} />
          <Stack.Screen name="mensagens/novo" options={{ title: t('Nova mensagem') }} />
        </Stack>
        <NoticeTaps />
        {/* First opening only: choose Português or English (APP-I18N). Drawn
            under the opening animation, so it is there when that lifts. */}
        <LanguageWelcome />
        <AnimatedSplash />
      </PlaceProvider>
    </FavoritesProvider>
  );
}

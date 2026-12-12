import { Tabs, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { brand, shadow } from '@/lib/theme';
import { tabBarFrame } from '@/lib/tab-bar';
import { t } from '@/lib/i18n';

export default function TabsLayout() {
  const router = useRouter();
  // The bar is tall enough for the icon and the label above Android's own
  // buttons (phone test, 8 December: with the default height the labels
  // spilled under the back/home/recent buttons).
  const frame = tabBarFrame(useSafeAreaInsets().bottom);
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: brand.primary,
        tabBarInactiveTintColor: brand.muted,
        // Larger tab icons (UX-13): 28 px.
        // 12 px labels: with five tabs, "Assistente" at 13 px is cut on a
        // 360 px phone (each tab is 72 px wide, 62 px for the word).
        tabBarLabelStyle: { fontSize: 12, fontWeight: '700', letterSpacing: -0.2 },
        tabBarIconStyle: { width: 32, height: 32 },
        tabBarStyle: {
          backgroundColor: brand.white,
          borderTopColor: brand.border,
          height: frame.height,
          paddingTop: frame.paddingTop,
          paddingBottom: frame.paddingBottom,
        },
        headerTitleStyle: { fontWeight: '800', fontSize: 20 },
        headerStyle: { backgroundColor: brand.soft },
        headerTintColor: brand.text,
        headerShadowVisible: false,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('Nhonga'),
          // The home screen draws its own bar: symbol + search (UX-15).
          headerShown: false,
          tabBarLabel: t('Início'),
          tabBarIcon: ({ color, focused }) => (
            <Ionicons name={focused ? 'home' : 'home-outline'} size={28} color={color as string} />
          ),
        }}
      />
      <Tabs.Screen
        name="favoritos"
        options={{
          title: t('Favoritos'),
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'heart' : 'heart-outline'}
              size={28}
              color={color as string}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="vender"
        options={{
          title: t('Vender'),
          // A raised orange button, as in the website's phone menu: selling is
          // the one action the whole app leads to.
          tabBarLabelStyle: { fontSize: 12, fontWeight: '800', color: brand.primary },
          tabBarIcon: () => (
            <View style={styles.sell}>
              <Ionicons name="add" size={30} color={brand.white} />
            </View>
          ),
        }}
        listeners={{
          // Opens the listing form over the tabs, so "back" returns to the
          // tab the seller was on.
          tabPress: (e) => {
            e.preventDefault();
            router.push('/publicar');
          },
        }}
      />
      <Tabs.Screen
        name="assistente"
        options={{
          title: t('Assistente'),
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'chatbubble-ellipses' : 'chatbubble-ellipses-outline'}
              size={28}
              color={color as string}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="conta"
        options={{
          title: t('Conta'),
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'person' : 'person-outline'}
              size={28}
              color={color as string}
            />
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  sell: {
    width: 52,
    height: 52,
    marginTop: -22,
    borderRadius: 26,
    borderWidth: 3,
    borderColor: brand.white,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.md,
  },
});

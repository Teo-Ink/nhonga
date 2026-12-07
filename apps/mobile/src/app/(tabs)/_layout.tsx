import { Tabs, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { brand } from '@/lib/theme';

export default function TabsLayout() {
  const router = useRouter();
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
          paddingTop: 6,
          minHeight: 68,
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
          title: 'Nhonga',
          // The home screen draws its own bar: symbol + search (UX-15).
          headerShown: false,
          tabBarLabel: 'Início',
          tabBarIcon: ({ color, focused }) => (
            <Ionicons name={focused ? 'home' : 'home-outline'} size={28} color={color as string} />
          ),
        }}
      />
      <Tabs.Screen
        name="favoritos"
        options={{
          title: 'Favoritos',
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
          title: 'Vender',
          tabBarIcon: ({ focused }) => (
            <Ionicons
              name={focused ? 'add-circle' : 'add-circle-outline'}
              size={30}
              color={brand.primary}
            />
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
          title: 'Assistente',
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
          title: 'Conta',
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

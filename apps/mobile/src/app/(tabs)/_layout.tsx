import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { brand } from '@/lib/theme';

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: brand.primary,
        tabBarInactiveTintColor: brand.muted,
        // Larger tab icons and labels (UX-13): 28 px icons, 13 px labels.
        tabBarLabelStyle: { fontSize: 13, fontWeight: '700' },
        tabBarIconStyle: { width: 32, height: 32 },
        tabBarStyle: {
          backgroundColor: brand.white,
          borderTopColor: brand.border,
          paddingTop: 6,
          minHeight: 68,
        },
        headerTitleStyle: { fontWeight: '800', fontSize: 20 },
        headerStyle: { backgroundColor: brand.primary },
        headerTintColor: '#ffffff',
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

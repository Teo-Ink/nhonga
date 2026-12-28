import { useEffect } from 'react';
import { Platform } from 'react-native';
import { useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { noticePath } from '@/lib/links';

/** Opens the page a tapped notification is about, also when the tap starts the app. */
function NativeNoticeTaps() {
  const router = useRouter();
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!response) return;
    const path = noticePath(response.notification.request.content.data?.['href']);
    // Used once, or the same page would open again with the next start.
    Notifications.clearLastNotificationResponse();
    if (path) router.push(path as Parameters<typeof router.push>[0]);
  }, [response, router]);
  return null;
}

export function NoticeTaps() {
  return Platform.OS === 'web' ? null : <NativeNoticeTaps />;
}

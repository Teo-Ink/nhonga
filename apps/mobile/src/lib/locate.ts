import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { nearestProvince } from './nearby';

// "Perto de mim" in the app (GROW-05): the province the phone is in.
//
// The location module is native: builds made before it was added (the test
// builds already on phones) do not have it, and an app update cannot add it.
// There the option is hidden instead of failing; store builds have it.
export const canLocate: boolean =
  Platform.OS === 'web' || requireOptionalNativeModule('ExpoLocation') !== null;

export type LocateResult =
  { ok: true; province: string } | { ok: false; reason: 'denied' | 'far' | 'failed' };

export async function locateProvince(): Promise<LocateResult> {
  try {
    // Loaded only when asked, so a build without the module never loads it.
    const Location = await import('expo-location');
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return { ok: false, reason: 'denied' };
    const pos =
      (await Location.getLastKnownPositionAsync({ maxAge: 600_000 })) ??
      (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }));
    const code = nearestProvince(pos.coords.latitude, pos.coords.longitude);
    return code ? { ok: true, province: code } : { ok: false, reason: 'far' };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

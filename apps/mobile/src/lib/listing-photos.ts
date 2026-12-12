import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { PHOTO_MAX_SIDE, shrinkTo } from './listing-form';
import { t } from './i18n';

// Photos for a listing. Each one is made smaller on the phone (longest side
// 1600 px, JPEG) before it is held or sent, as the website does: a phone on
// mobile data uploads a few hundred kilobytes per photo, not several megabytes.

export type PhotoProblem = 'camera-denied' | 'failed';
export interface PickResult {
  photos: string[];
  problem?: PhotoProblem;
}

interface Picked {
  uri: string;
  width: number;
  height: number;
}

async function toDataUrl(asset: Picked): Promise<string | null> {
  let image = await ImageManipulator.manipulate(asset.uri).renderAsync();
  // The picker may not know the size (it reports 0); the decoded image does.
  const smaller = shrinkTo(image.width, image.height, PHOTO_MAX_SIDE);
  if (smaller) image = await ImageManipulator.manipulate(image).resize(smaller).renderAsync();
  const out = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
  return out.base64 ? `data:image/jpeg;base64,${out.base64}` : null;
}

async function convert(result: ImagePicker.ImagePickerResult, limit: number): Promise<PickResult> {
  if (result.canceled || !result.assets) return { photos: [] };
  const photos: string[] = [];
  let failed = false;
  for (const asset of result.assets.slice(0, limit)) {
    try {
      const url = await toDataUrl(asset);
      if (url) photos.push(url);
      else failed = true;
    } catch {
      failed = true;
    }
  }
  return failed ? { photos, problem: 'failed' } : { photos };
}

/** Choose up to `limit` photos from the phone's gallery. */
export async function pickFromGallery(limit: number): Promise<PickResult> {
  if (limit <= 0) return { photos: [] };
  try {
    // No permission is asked: Android's own photo picker shows the gallery
    // and hands over only what the person chooses.
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: limit,
      quality: 1,
    });
    return await convert(result, limit);
  } catch {
    return { photos: [], problem: 'failed' };
  }
}

/** Take one photo with the camera. */
export async function takePhoto(): Promise<PickResult> {
  try {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return { photos: [], problem: 'camera-denied' };
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
    return await convert(result, 1);
  } catch {
    return { photos: [], problem: 'failed' };
  }
}

/**
 * Android can close the app while the camera or the gallery is open. When it
 * starts again, the photo that was being taken is waiting here.
 */
export async function recoverPendingPhotos(limit: number): Promise<PickResult> {
  if (limit <= 0) return { photos: [] };
  try {
    const pending = await ImagePicker.getPendingResultAsync();
    if (!pending || !('assets' in pending)) return { photos: [] };
    return await convert(pending, limit);
  } catch {
    return { photos: [] };
  }
}

export function photoProblemText(problem: PhotoProblem): string {
  return problem === 'camera-denied'
    ? t(
        'O Nhonga não tem autorização para usar a câmara. Autorize nas definições do telemóvel ou escolha fotos da galeria.',
      )
    : t('Não foi possível usar uma das fotos. Tente outra.');
}

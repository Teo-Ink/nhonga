import { File, Paths } from 'expo-file-system';
import { parseDraft, parseDraftStep, parsePhotos, type ListingDraft } from './listing-form';

// The unfinished listing, kept on the phone. Android may close the app while
// the camera is open (little memory) or the seller may leave to answer a
// call: the form comes back as it was. Two files, because the text changes on
// every key and is tiny, while the photos change rarely and are megabytes.
// Storage problems are never shown: the form simply starts empty.

const textFile = () => new File(Paths.document, 'listing-draft.json');
const photosFile = () => new File(Paths.document, 'listing-draft-photos.json');

async function read(file: File): Promise<string | null> {
  try {
    return file.exists ? await file.text() : null;
  } catch {
    return null;
  }
}

async function write(file: File, content: string): Promise<void> {
  try {
    if (!file.exists) file.create();
    await file.write(content);
  } catch {
    /* no room or no storage here (the web preview): nothing to keep */
  }
}

function remove(file: File): void {
  try {
    if (file.exists) file.delete();
  } catch {
    /* already gone */
  }
}

export interface SavedListing {
  draft: ListingDraft | null;
  step: number;
  photos: string[];
}

export async function loadSavedListing(): Promise<SavedListing> {
  let text: string | null = null;
  let photos: string | null = null;
  try {
    [text, photos] = await Promise.all([read(textFile()), read(photosFile())]);
  } catch {
    /* Paths is unavailable on this platform */
  }
  return { draft: parseDraft(text), step: parseDraftStep(text), photos: parsePhotos(photos) };
}

export async function saveDraftText(draft: ListingDraft, step: number): Promise<void> {
  try {
    await write(textFile(), JSON.stringify({ ...draft, step }));
  } catch {
    /* see write() */
  }
}

export async function saveDraftPhotos(photos: readonly string[]): Promise<void> {
  try {
    if (photos.length === 0) remove(photosFile());
    else await write(photosFile(), JSON.stringify(photos));
  } catch {
    /* see write() */
  }
}

/** After publishing: nothing of the old listing is left on the phone. */
export function clearSavedListing(): void {
  try {
    remove(textFile());
    remove(photosFile());
  } catch {
    /* see write() */
  }
}

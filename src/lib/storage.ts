import { storage } from 'wxt/utils/storage';
import type { LanguagePreference } from './i18n';
import { defaultProfile, sanitizeProfile, type MapView, type Profile } from './profile';

const profileItem = storage.defineItem<Profile>('local:profile', {
  fallback: defaultProfile(),
});

export async function loadProfile(): Promise<Profile> {
  return sanitizeProfile(await profileItem.getValue());
}

// Writes are chained so two concurrent updates (e.g. map move + language change)
// never overwrite each other with a stale read.
let pendingWrite: Promise<void> = Promise.resolve();

function updateProfile(patch: Partial<Omit<Profile, 'schemaVersion'>>): Promise<void> {
  const write = pendingWrite.then(async () => {
    const profile = await loadProfile();
    await profileItem.setValue({ ...profile, ...patch });
  });
  pendingWrite = write.catch(() => undefined);
  return write;
}

export function saveMapView(mapView: MapView): Promise<void> {
  return updateProfile({ mapView });
}

export function saveLanguage(language: LanguagePreference): Promise<void> {
  return updateProfile({ language });
}

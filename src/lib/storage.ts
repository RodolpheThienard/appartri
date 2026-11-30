import { storage } from 'wxt/utils/storage';
import type { LanguagePreference } from './i18n';
import {
  defaultProfile,
  sanitizeProfile,
  type MapView,
  type Place,
  type Profile,
  type Thresholds,
  type Zone,
} from './profile';

const profileItem = storage.defineItem<Profile>('local:profile', {
  fallback: defaultProfile(),
});

export async function loadProfile(): Promise<Profile> {
  return sanitizeProfile(await profileItem.getValue());
}

/** Calls `callback` with the new profile whenever it changes (from any extension page). */
export function watchProfile(callback: (profile: Profile) => void): () => void {
  return profileItem.watch((value) => callback(sanitizeProfile(value)));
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

/** Replaces the whole profile (settings import). */
export function saveProfile(profile: Profile): Promise<void> {
  const { schemaVersion: _schemaVersion, ...rest } = sanitizeProfile(profile);
  return updateProfile(rest);
}

export function saveMapView(mapView: MapView): Promise<void> {
  return updateProfile({ mapView });
}

export function saveLanguage(language: LanguagePreference): Promise<void> {
  return updateProfile({ language });
}

export function savePlaces(places: Place[]): Promise<void> {
  return updateProfile({ places });
}

export function saveZones(zones: Zone[]): Promise<void> {
  return updateProfile({ zones });
}

export function saveThresholds(thresholds: Thresholds): Promise<void> {
  return updateProfile({ thresholds });
}

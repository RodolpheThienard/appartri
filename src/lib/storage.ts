import { storage } from 'wxt/utils/storage';
import { defaultProfile, sanitizeProfile, type MapView, type Profile } from './profile';

const profileItem = storage.defineItem<Profile>('local:profile', {
  fallback: defaultProfile(),
});

export async function loadProfile(): Promise<Profile> {
  return sanitizeProfile(await profileItem.getValue());
}

export async function saveMapView(mapView: MapView): Promise<void> {
  const profile = await loadProfile();
  await profileItem.setValue({ ...profile, mapView });
}

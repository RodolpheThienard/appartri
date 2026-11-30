import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { defaultProfile } from '@/lib/profile';
import { loadProfile, saveMapView } from '@/lib/storage';

describe('stockage du profil', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('renvoie le profil par défaut au premier lancement', async () => {
    expect(await loadProfile()).toEqual(defaultProfile());
  });

  it('enregistre et relit la vue de la carte', async () => {
    await saveMapView({ center: [4.83, 45.76], zoom: 12 });
    expect((await loadProfile()).mapView).toEqual({ center: [4.83, 45.76], zoom: 12 });
  });

  it('répare un profil corrompu', async () => {
    await fakeBrowser.storage.local.set({ profile: { mapView: { center: 'oops' } } });
    expect(await loadProfile()).toEqual(defaultProfile());
  });
});

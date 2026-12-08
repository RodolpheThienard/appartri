import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { defaultProfile } from '@/lib/profile';
import { loadCollapsedSections, loadProfile, saveCollapsedSections, saveLanguage, saveMapView } from '@/lib/storage';

describe('profile storage', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('returns the default profile on first launch', async () => {
    expect(await loadProfile()).toEqual(defaultProfile());
  });

  it('saves and reads back the map view', async () => {
    await saveMapView({ center: [4.83, 45.76], zoom: 12 });
    expect((await loadProfile()).mapView).toEqual({ center: [4.83, 45.76], zoom: 12 });
  });

  it('saves the language', async () => {
    await saveLanguage('fr');
    expect((await loadProfile()).language).toBe('fr');
  });

  it('does not lose concurrent updates', async () => {
    await Promise.all([saveMapView({ center: [1, 2], zoom: 5 }), saveLanguage('fr')]);
    const profile = await loadProfile();
    expect(profile.language).toBe('fr');
    expect(profile.mapView).toEqual({ center: [1, 2], zoom: 5 });
  });

  it('repairs a corrupted profile', async () => {
    await fakeBrowser.storage.local.set({ profile: { mapView: { center: 'oops' } } });
    // A stored profile predates the city choice (or lost it): its settings are Paris'.
    expect(await loadProfile()).toEqual({ ...defaultProfile(), city: 'paris' });
  });
});

describe('settings page layout', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('remembers the closed sections, without duplicates', async () => {
    expect(await loadCollapsedSections()).toEqual([]);
    await saveCollapsedSections(['zones', 'places', 'zones']);
    expect(await loadCollapsedSections()).toEqual(['places', 'zones']);
  });

  it('ignores corrupted values', async () => {
    await fakeBrowser.storage.local.set({ ui: { collapsed: ['places', 42, '<script>', null] } });
    expect(await loadCollapsedSections()).toEqual(['places']);
    await fakeBrowser.storage.local.set({ ui: 'oops' });
    expect(await loadCollapsedSections()).toEqual([]);
  });
});

/**
 * Settings backup (advanced settings page): export every user setting to a JSON file — profile,
 * placed listings, what the map shows, closed sections; not the caches nor the PRIM API key — and
 * import it back (after confirmation). The import replaces what the file holds
 * (parts missing from older files are kept), then reloads the page so every view restarts from it. Also shows the cache size, with a button to
 * empty it (CORE-02).
 */
import { browser } from 'wxt/browser';
import { t, type Locale, type MessageKey } from '@/lib/i18n';
import { parseSettingsFile, serializeSettings, settingsFileName, type ParseError } from '@/lib/settings-file';
import { cacheStats, clearCaches, loadBackupExtras, loadPlacements, loadProfile, replacePlacements, restoreBackupExtras, saveProfile } from '@/lib/storage';
import { confirmInline } from '../options/dom';

const IMPORTED_FLAG = 'appartri-settings-imported';

const ERRORS: Record<ParseError, MessageKey> = {
  'too-large': 'options.backup.errorTooLarge',
  'invalid-json': 'options.backup.errorInvalid',
  'not-appartri': 'options.backup.errorInvalid',
};

export function initBackup(getLocale: () => Locale): void {
  const status = document.getElementById('backup-status') as HTMLParagraphElement;
  const fileInput = document.getElementById('import-file') as HTMLInputElement;
  const show = (text: string, error = false) => {
    status.textContent = text;
    status.classList.toggle('error', error);
    status.hidden = false;
  };

  try {
    if (sessionStorage.getItem(IMPORTED_FLAG)) {
      sessionStorage.removeItem(IMPORTED_FLAG);
      show(t(getLocale(), 'options.backup.imported'));
    }
  } catch {
    // sessionStorage unavailable: no confirmation message, the import still worked.
  }

  document.getElementById('export-settings')?.addEventListener('click', async () => {
    const now = new Date();
    const [profile, placements, extras] = await Promise.all([loadProfile(), loadPlacements(), loadBackupExtras()]);
    const text = serializeSettings(profile, browser.runtime.getManifest().version, now, placements, extras);
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = settingsFileName(now);
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    show(t(getLocale(), 'options.backup.exported', { file: link.download }));
  });

  document.getElementById('import-settings')?.addEventListener('click', () => fileInput.click());

  const stats = document.getElementById('cache-stats');
  const refreshStats = async () => {
    const { listings, districts, answers } = await cacheStats();
    if (stats) {
      stats.textContent = t(getLocale(), 'options.backup.cache', { listings, districts, answers });
      stats.dataset.listings = String(listings);
      stats.dataset.districts = String(districts);
    }
  };
  void refreshStats();
  document.getElementById('clear-cache')?.addEventListener('click', async () => {
    await clearCaches();
    await refreshStats();
    show(t(getLocale(), 'options.backup.cacheCleared'));
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    let text: string;
    try {
      text = await file.text();
    } catch {
      show(t(getLocale(), 'options.backup.errorRead'), true);
      return;
    }
    const result = parseSettingsFile(text);
    if (!result.ok) {
      show(t(getLocale(), ERRORS[result.error]), true);
      return;
    }
    const anchor = document.getElementById('import-settings') ?? fileInput;
    if (!(await confirmInline(anchor, t(getLocale(), 'options.backup.confirm'), t(getLocale(), 'common.confirm'), t(getLocale(), 'common.cancel')))) return;
    await saveProfile(result.profile);
    if (result.placements) await replacePlacements(result.placements);
    await restoreBackupExtras(result.extras);
    try {
      sessionStorage.setItem(IMPORTED_FLAG, '1');
    } catch {
      // See above.
    }
    location.reload();
  });
}

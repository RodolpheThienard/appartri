/**
 * Settings backup: export the profile to a JSON file, import it back (after confirmation).
 * The import replaces the whole profile, then reloads the page so every view restarts from it.
 */
import { browser } from 'wxt/browser';
import { t, type Locale, type MessageKey } from '@/lib/i18n';
import { parseSettingsFile, serializeSettings, settingsFileName, type ParseError } from '@/lib/settings-file';
import { loadProfile, saveProfile } from '@/lib/storage';

const IMPORTED_FLAG = 'apapartri-settings-imported';

const ERRORS: Record<ParseError, MessageKey> = {
  'too-large': 'options.backup.errorTooLarge',
  'invalid-json': 'options.backup.errorInvalid',
  'not-apapartri': 'options.backup.errorInvalid',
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
    const text = serializeSettings(await loadProfile(), browser.runtime.getManifest().version, now);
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
    if (!window.confirm(t(getLocale(), 'options.backup.confirm'))) return;
    await saveProfile(result.profile);
    try {
      sessionStorage.setItem(IMPORTED_FLAG, '1');
    } catch {
      // See above.
    }
    location.reload();
  });
}

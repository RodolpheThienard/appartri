/**
 * Settings backup file: the whole profile as JSON, with a header to recognize the file
 * and the version that wrote it. Importing validates everything through sanitizeProfile,
 * so a file from an older version (or edited by hand) is repaired or rejected, never trusted.
 */
import { sanitizePlacements, type ListingPlacement } from './placements';
import { sanitizeProfile, type Profile } from './profile';

export const SETTINGS_FILE_APP = 'appartri';
/** Files exported before the project was renamed (Apapartri → Appartri) are still accepted. */
const LEGACY_FILE_APPS: readonly unknown[] = ['apapartri'];
export const SETTINGS_FILE_TYPE = 'settings';
/** Guards against picking a huge unrelated file by mistake. */
export const MAX_SETTINGS_FILE_BYTES = 5 * 1024 * 1024;

export interface SettingsFile {
  app: typeof SETTINGS_FILE_APP;
  type: typeof SETTINGS_FILE_TYPE;
  /** Extension version that exported the file. */
  version: string;
  exportedAt: string;
  profile: Profile;
  /** Listings placed on the map by the user (since v0.12). */
  placements?: Record<string, ListingPlacement>;
}

export type ParseError = 'too-large' | 'invalid-json' | 'not-appartri';
export type ParseResult =
  | {
      ok: true;
      profile: Profile;
      version: string;
      /** Absent in files from before v0.12: the current placements are then kept. */
      placements?: Record<string, ListingPlacement>;
    }
  | { ok: false; error: ParseError };

export function serializeSettings(
  profile: Profile,
  version: string,
  now = new Date(),
  placements: Record<string, ListingPlacement> = {},
): string {
  const file: SettingsFile = {
    app: SETTINGS_FILE_APP,
    type: SETTINGS_FILE_TYPE,
    version,
    exportedAt: now.toISOString(),
    profile,
    placements,
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

export function settingsFileName(now = new Date()): string {
  return `appartri-settings-${now.toISOString().slice(0, 10)}.json`;
}

export function parseSettingsFile(text: string): ParseResult {
  if (text.length > MAX_SETTINGS_FILE_BYTES) return { ok: false, error: 'too-large' };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: 'invalid-json' };
  }
  const file = typeof json === 'object' && json !== null ? (json as Partial<Record<keyof SettingsFile, unknown>>) : {};
  if ((file.app !== SETTINGS_FILE_APP && !LEGACY_FILE_APPS.includes(file.app)) || file.type !== SETTINGS_FILE_TYPE || typeof file.profile !== 'object') {
    return { ok: false, error: 'not-appartri' };
  }
  return {
    ok: true,
    profile: sanitizeProfile(file.profile),
    version: typeof file.version === 'string' ? file.version : '?',
    ...(file.placements !== undefined ? { placements: sanitizePlacements(file.placements) } : {}),
  };
}

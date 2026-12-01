import { BIENICI_ORIGINS } from './bienici';
import { LEBONCOIN_ORIGINS } from './leboncoin';
import { SELOGER_ORIGINS } from './seloger';

/** Every portal the extension reads (host permissions requested from the settings page). */
export const SITE_ORIGINS = [...SELOGER_ORIGINS, ...LEBONCOIN_ORIGINS, ...BIENICI_ORIGINS];

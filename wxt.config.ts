import { defineConfig } from 'wxt';

/** Identifiant Firefox de l'extension (doit rester stable : il sert aussi aux tests E2E). */
export const GECKO_ID = 'apapartri@rodolphethienard.github.io';

export default defineConfig({
  srcDir: 'src',
  // MV3 partout (WXT construit Firefox en MV2 par défaut).
  manifestVersion: 3,
  // MapLibre pèse ~1 Mo : normal pour une extension, chargé localement.
  vite: () => ({ build: { chunkSizeWarningLimit: 1500 } }),
  manifest: ({ browser }) => ({
    name: 'Apapartri',
    description:
      'Note les annonces immobilières selon vos critères : trajets, bruit, ensoleillement, DPE, commerces…',
    permissions: ['storage'],
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: GECKO_ID,
              // 140 = ESR actuelle, première version gérant data_collection_permissions.
              strict_min_version: '140.0',
              data_collection_permissions: { required: ['none'] },
            },
            gecko_android: { strict_min_version: '142.0' },
          },
        }
      : {}),
  }),
});

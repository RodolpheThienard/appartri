import type { StyleSpecification } from 'maplibre-gl';

/** Fond de carte « Plan IGN » (Géoplateforme, gratuit, sans clé). */
export const IGN_PLAN_TILES =
  'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0' +
  '&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/png' +
  '&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}';

export const baseStyle: StyleSpecification = {
  version: 8,
  sources: {
    'ign-plan': {
      type: 'raster',
      tiles: [IGN_PLAN_TILES],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© <a href="https://www.ign.fr/" target="_blank" rel="noopener">IGN</a>',
    },
  },
  layers: [{ id: 'ign-plan', type: 'raster', source: 'ign-plan' }],
};

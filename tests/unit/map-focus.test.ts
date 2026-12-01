// @vitest-environment happy-dom
/**
 * "Show only this on the map" (map-focus.ts): one section at a time, the others' layers hidden
 * whatever their own toggles ask meanwhile, and restored as they were.
 */
import type { Map as MapLibre } from 'maplibre-gl';
import { beforeEach, describe, expect, it } from 'vitest';
import { MapFocus } from '@/entrypoints/options/map-focus';

/** The few map methods the focus uses, keeping layer visibility. */
function fakeMap() {
  const layers = new Map<string, string>();
  const map = {
    getLayer: (id: string) => (layers.has(id) ? { id } : undefined),
    getLayoutProperty: (id: string) => layers.get(id),
    setLayoutProperty(id: string, _name: string, value: string) {
      layers.set(id, value);
      return map;
    },
    addLayer(layer: { id: string; layout?: { visibility?: string } }) {
      layers.set(layer.id, layer.layout?.visibility ?? 'visible');
      return map;
    },
  };
  return { map: map as unknown as MapLibre, layers };
}

describe('map focus', () => {
  beforeEach(() => {
    document.body.innerHTML = ['places', 'zones', 'shops', 'neighborhood', 'placements'].map((s) => `<div id="section-${s}-body"></div>`).join('');
    delete document.body.dataset.mapFocus;
  });

  it('adds one checkbox per section drawing on the map, one checked at a time', () => {
    const focus = new MapFocus(null);
    const boxes = [...document.querySelectorAll<HTMLInputElement>('input[data-focus]')];
    expect(boxes.map((box) => box.dataset.focus)).toEqual(['places', 'zones', 'shops', 'neighborhood', 'placements']);
    focus.set('zones');
    focus.set('shops');
    expect(boxes.filter((box) => box.checked).map((box) => box.dataset.focus)).toEqual(['shops']);
    expect(document.body.dataset.mapFocus).toBe('shops');
    focus.set(null);
    expect(document.body.dataset.mapFocus).toBeUndefined();
  });

  it('hides the other sections’ layers and restores them as they were', () => {
    const { map, layers } = fakeMap();
    const focus = new MapFocus(map);
    map.addLayer({ id: 'zones-fill', type: 'fill', source: 'z' } as never);
    map.addLayer({ id: 'noise-raster', type: 'raster', source: 'n' } as never);
    map.setLayoutProperty('noise-raster', 'visibility', 'none'); // its toggle is off
    map.addLayer({ id: 'isochrones-fill', type: 'fill', source: 'i' } as never);

    focus.set('places');
    expect(Object.fromEntries(layers)).toEqual({ 'zones-fill': 'none', 'noise-raster': 'none', 'isochrones-fill': 'visible' });

    // Turned on meanwhile: stays hidden, shown when the focus ends.
    map.setLayoutProperty('noise-raster', 'visibility', 'visible');
    map.addLayer({ id: 'vibe-raster', type: 'raster', source: 'v' } as never);
    expect(layers.get('noise-raster')).toBe('none');
    expect(layers.get('vibe-raster')).toBe('none');

    focus.set('neighborhood');
    expect(Object.fromEntries(layers)).toEqual({ 'zones-fill': 'none', 'noise-raster': 'visible', 'isochrones-fill': 'none', 'vibe-raster': 'visible' });

    focus.set(null);
    expect(Object.fromEntries(layers)).toEqual({ 'zones-fill': 'visible', 'noise-raster': 'visible', 'isochrones-fill': 'visible', 'vibe-raster': 'visible' });
  });

  it('checking a box focuses its section', () => {
    new MapFocus(null);
    const box = document.querySelector<HTMLInputElement>('input[data-focus="zones"]')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    expect(document.body.dataset.mapFocus).toBe('zones');
  });
});

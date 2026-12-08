/**
 * "Show only this on the map": a checkbox at the top of each settings section that draws on the
 * map (places, areas, shops, neighborhood, placed listings). While one is checked, everything the
 * other sections draw is hidden, to see what is being edited; one at a time, not remembered.
 *
 * Layers are hidden through the map itself: while a section is focused, `setLayoutProperty`
 * (and `addLayer`) keep the other sections' layers hidden and remember the visibility their
 * owner asked for, restored when the focus ends. Markers are hidden by CSS (`data-map-focus` on
 * the body).
 */
import type { LayerSpecification, Map as MapLibre } from 'maplibre-gl';
import { el } from './dom';

export const FOCUS_GROUPS = {
  places: ['isochrones-fill', 'isochrones-line'],
  zones: ['zones-fill', 'zones-line', 'draft-line', 'draft-points'],
  shops: ['stores-circle', 'food-circle', 'around-fill', 'around-line'],
  neighborhood: ['noise-raster', 'vibe-raster', 'density-raster', 'transit-lines', 'transit-stations'],
  placements: [],
} as const satisfies Record<string, readonly string[]>;

export type FocusGroup = keyof typeof FOCUS_GROUPS;
type Visibility = 'visible' | 'none';

const GROUP_OF = new Map<string, FocusGroup>(
  Object.entries(FOCUS_GROUPS).flatMap(([group, layers]) => layers.map((layer) => [layer, group as FocusGroup] as const)),
);

export class MapFocus {
  private focus: FocusGroup | null = null;
  /** Visibility the owners asked for, for the layers hidden by the focus. */
  private wanted = new Map<string, Visibility>();
  private boxes: HTMLInputElement[] = [];
  private setVisibility: (layer: string, value: Visibility) => void = () => {};

  constructor(private map: MapLibre | null) {
    for (const group of Object.keys(FOCUS_GROUPS) as FocusGroup[]) {
      const body = document.querySelector(`#section-${group}-body`);
      if (!body) continue;
      const box = el('input', { type: 'checkbox' });
      box.dataset.focus = group;
      box.addEventListener('change', () => this.set(box.checked ? group : null));
      const text = el('span');
      text.dataset.i18n = 'options.focus';
      body.prepend(el('label', { className: 'check map-focus' }, box, text));
      this.boxes.push(box);
    }
    if (map) this.intercept(map);
  }

  /** Keeps hidden what the focus hides, whatever the sections ask for meanwhile. */
  private intercept(map: MapLibre): void {
    const setLayout = map.setLayoutProperty.bind(map);
    this.setVisibility = (layer, value) => void setLayout(layer, 'visibility', value);
    map.setLayoutProperty = ((layer: string, name: string, value: unknown, options?: object) => {
      if (name === 'visibility' && this.hides(layer)) {
        this.wanted.set(layer, value === 'none' ? 'none' : 'visible');
        return setLayout(layer, name, 'none', options);
      }
      return setLayout(layer, name as 'visibility', value as never, options);
    }) as MapLibre['setLayoutProperty'];
    const addLayer = map.addLayer.bind(map);
    map.addLayer = ((layer: LayerSpecification, before?: string) => {
      const result = addLayer(layer, before);
      if (this.hides(layer.id)) {
        this.wanted.set(layer.id, layer.layout && 'visibility' in layer.layout && layer.layout.visibility === 'none' ? 'none' : 'visible');
        this.setVisibility(layer.id, 'none');
      }
      return result;
    }) as MapLibre['addLayer'];
  }

  private hides(layer: string): boolean {
    const group = GROUP_OF.get(layer);
    return this.focus !== null && group !== undefined && group !== this.focus;
  }

  set(group: FocusGroup | null): void {
    this.focus = group;
    for (const box of this.boxes) box.checked = box.dataset.focus === group;
    if (group) document.body.dataset.mapFocus = group;
    else delete document.body.dataset.mapFocus;
    const map = this.map;
    if (!map) return;
    for (const layer of GROUP_OF.keys()) {
      if (!map.getLayer(layer)) continue;
      if (this.hides(layer)) {
        if (!this.wanted.has(layer)) this.wanted.set(layer, map.getLayoutProperty(layer, 'visibility') === 'none' ? 'none' : 'visible');
        this.setVisibility(layer, 'none');
      } else if (this.wanted.has(layer)) {
        this.setVisibility(layer, this.wanted.get(layer)!);
        this.wanted.delete(layer);
      }
    }
  }
}

/**
 * "Placed listings" section (GEO-04): listings the user placed on the map from a badge's
 * "Place on map" button. Listed in the sidebar, shown as draggable markers on the map.
 * Reacts to storage changes, so a placement made in another settings tab shows up here too.
 */
import { Marker, type Map } from 'maplibre-gl';
import { t, type Locale, type MessageKey } from '@/lib/i18n';
import type { ListingPlacement } from '@/lib/placements';
import { loadPlacements, removePlacement, savePlacement, watchPlacements } from '@/lib/storage';
import { $, el } from './dom';

export class PlacementsView {
  private placements: Record<string, ListingPlacement> = {};
  private markers = new globalThis.Map<string, Marker>();
  private highlighted: string | null = null;

  constructor(
    private map: Map | null,
    private locale: Locale,
  ) {
    void loadPlacements().then((placements) => {
      this.placements = placements;
      this.render();
    });
    watchPlacements((placements) => {
      this.placements = placements;
      this.render();
    });
  }

  setLocale(locale: Locale): void {
    this.locale = locale;
    this.render();
  }

  /** Shows a placement just made: section open, entry highlighted. */
  highlight(id: string): void {
    this.highlighted = id;
    const section = document.getElementById('section-placements');
    const toggle = section?.querySelector<HTMLButtonElement>('.section-toggle[aria-expanded="false"]');
    toggle?.click();
    this.render();
    section?.querySelector(`[data-placement-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  private render(): void {
    const tr = (key: MessageKey) => t(this.locale, key);
    const entries = Object.entries(this.placements).sort(([, a], [, b]) => b.at - a.at);
    const list = $('placements-list');
    document.body.dataset.placements = String(entries.length);
    if (entries.length === 0) list.replaceChildren(el('p', { className: 'empty' }, tr('options.placements.empty')));
    else {
      list.replaceChildren(
        ...entries.map(([id, placement]) => {
          const remove = el('button', { type: 'button', className: 'danger', textContent: tr('common.delete') });
          remove.addEventListener('click', () => void removePlacement(id));
          const actions = el('div', { className: 'actions' });
          if (placement.url) {
            actions.append(el('a', { href: placement.url, target: '_blank', rel: 'noopener noreferrer', textContent: tr('options.placements.open') }));
          }
          actions.append(remove);
          const card = el(
            'div',
            { className: `card placement${id === this.highlighted ? ' target' : ''}`, dataset: { placementId: id } },
            el('p', { className: 'label' }, placement.label),
            actions,
          );
          card.addEventListener('click', (event) => {
            if ((event.target as HTMLElement).closest('a, button')) return;
            this.map?.flyTo({ center: placement.lngLat, zoom: Math.max(this.map.getZoom(), 15) });
          });
          return card;
        }),
      );
    }
    this.updateMarkers();
  }

  private updateMarkers(): void {
    if (!this.map) return;
    for (const [id, marker] of this.markers) {
      if (!this.placements[id]) {
        marker.remove();
        this.markers.delete(id);
      }
    }
    for (const [id, placement] of Object.entries(this.placements)) {
      let marker = this.markers.get(id);
      if (!marker) {
        const element = el('div', { className: 'listing-marker', title: placement.label });
        element.dataset.placementId = id;
        marker = new Marker({ element, draggable: true }).setLngLat(placement.lngLat).addTo(this.map);
        marker.on('dragend', () => {
          const { lng, lat } = marker!.getLngLat();
          const current = this.placements[id];
          if (current) void savePlacement(id, { ...current, lngLat: [lng, lat], at: Date.now() });
        });
        this.markers.set(id, marker);
      }
      marker.setLngLat(placement.lngLat);
      marker.getElement().title = placement.label;
      marker.getElement().classList.toggle('target', id === this.highlighted);
    }
  }
}

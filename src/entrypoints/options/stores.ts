/**
 * "Shops nearby" section (DATA-21): grocery stores on the settings map, colored by price range
 * and sized by store size, faded when they do not match the supermarket criterion; and the
 * surroundings of a listing, opened from a badge's "Shops around" button: the listing, the
 * walking-time circle and the nearest stores, listed in the section.
 *
 * The store list ships with the extension (src/public/shops/idf.json) and is only loaded when
 * the stores are shown.
 */
import { LngLatBounds, Marker, type GeoJSONSource, type Map } from 'maplibre-gl';
import { browser } from 'wxt/browser';
import { circleRing, type LngLat } from '@/lib/geo';
import { t, type Locale, type MessageKey } from '@/lib/i18n';
import type { PlacementTarget } from '@/lib/placements';
import { loadShowStores, saveShowStores, watchProfile } from '@/lib/storage';
import {
  DEFAULT_SUPERMARKET_RULE,
  PRICE_LEVELS,
  STORES_PATH,
  WALK_METERS_PER_MINUTE,
  allStores,
  matchesRule,
  sanitizeStores,
  storesAround,
  walkMinutes,
  type PriceLevel,
  type StoreClass,
  type StoreData,
  type StoreSize,
  type SupermarketRule,
} from '@/lib/supermarkets';
import { $, el } from './dom';

export const PRICE_COLORS: Record<PriceLevel | 'unknown', string> = {
  discount: '#43d17a',
  low: '#3cc8b4',
  mid: '#ffd84d',
  high: '#a28bf5',
  unknown: '#d9d2c5',
};
const SIZE_RADIUS: Record<StoreSize, number> = { convenience: 4, supermarket: 6, hypermarket: 9 };

const STORES_SOURCE = 'stores';
const AROUND_SOURCE = 'around';
const STORE_LAYER = 'stores-circle';

type AroundTarget = PlacementTarget & { near: LngLat };

export class StoresView {
  private data: Promise<StoreData | null> | null = null;
  private show = true;
  private around: AroundTarget | null = null;
  private aroundMarker: Marker | null = null;
  private layers: Promise<void> | null = null;
  /** Name label of the clicked store (a marker: MapLibre's Popup would bring innerHTML code). */
  private popup: Marker | null = null;

  constructor(
    private map: Map | null,
    private locale: Locale,
    private rule: SupermarketRule | undefined,
  ) {
    const toggle = $<HTMLInputElement>('show-stores');
    toggle.checked = this.show;
    toggle.addEventListener('change', () => {
      this.show = toggle.checked;
      void saveShowStores(this.show);
      void this.refresh();
    });
    void loadShowStores().then((show) => {
      this.show = show;
      toggle.checked = show;
      void this.refresh();
    });
    watchProfile((profile) => {
      this.rule = profile.criteria.supermarket?.value;
      void this.refresh();
    });
    this.renderLegend();
  }

  setLocale(locale: Locale): void {
    this.locale = locale;
    this.renderLegend();
    void this.refresh();
  }

  /** Shows a listing's surroundings: map centered on it, walking circle, nearest stores listed. */
  showAround(target: AroundTarget): void {
    this.around = target;
    const section = document.getElementById('section-shops');
    section?.querySelector<HTMLButtonElement>('.section-toggle[aria-expanded="false"]')?.click();
    if (this.map) {
      this.aroundMarker?.remove();
      const element = el('div', { className: 'listing-marker around-marker', title: target.label });
      this.aroundMarker = new Marker({ element }).setLngLat(target.near).addTo(this.map);
      // The whole walking circle in view.
      const radiusKm = (this.ruleOrDefault().minutes * WALK_METERS_PER_MINUTE) / 1000;
      const bounds = circleRing(target.near, radiusKm).reduce((b, point) => b.extend(point), new LngLatBounds(target.near, target.near));
      this.map.fitBounds(bounds, { padding: 40, maxZoom: 17 });
    }
    void this.refresh().then(() => section?.scrollIntoView({ block: 'start' }));
  }

  private closeAround(): void {
    this.around = null;
    this.aroundMarker?.remove();
    this.aroundMarker = null;
    void this.refresh();
  }

  private ruleOrDefault(): SupermarketRule {
    return this.rule ?? DEFAULT_SUPERMARKET_RULE;
  }

  private load(): Promise<StoreData | null> {
    this.data ??= fetch(browser.runtime.getURL(STORES_PATH))
      .then((response) => response.json())
      .then(sanitizeStores)
      .catch(() => {
        this.data = null;
        return null;
      });
    return this.data;
  }

  private matches(store: StoreClass): boolean {
    return this.rule ? matchesRule(store, this.rule) : true;
  }

  private async refresh(): Promise<void> {
    const visible = this.show || this.around !== null;
    $('stores-legend').classList.toggle('off', !visible);
    if (!visible && !this.layers) {
      this.renderAround(null);
      return;
    }
    const data = await this.load();
    this.renderAround(data);
    if (!data || !this.map) return;
    await this.ensureLayers(this.map);
    const map = this.map;
    (map.getSource(STORES_SOURCE) as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: allStores(data).map((store) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: store.lngLat },
        properties: { n: store.name, s: store.size, p: store.price ?? 'unknown', r: SIZE_RADIUS[store.size], m: this.matches(store) ? 1 : 0 },
      })),
    });
    const radiusKm = (this.ruleOrDefault().minutes * WALK_METERS_PER_MINUTE) / 1000;
    (map.getSource(AROUND_SOURCE) as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: this.around
        ? [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[...circleRing(this.around.near, radiusKm)]] }, properties: {} }]
        : [],
    });
    map.setLayoutProperty(STORE_LAYER, 'visibility', visible ? 'visible' : 'none');
    document.body.dataset.storesShown = visible ? String(data.shops.length / 4) : '0';
  }

  private ensureLayers(map: Map): Promise<void> {
    this.layers ??= new Promise<void>((resolve) => {
      const add = () => {
        const empty = { type: 'FeatureCollection' as const, features: [] };
        map.addSource(AROUND_SOURCE, { type: 'geojson', data: empty });
        map.addSource(STORES_SOURCE, { type: 'geojson', data: empty });
        map.addLayer({ id: 'around-fill', type: 'fill', source: AROUND_SOURCE, paint: { 'fill-color': '#ffb8b8', 'fill-opacity': 0.25 } });
        map.addLayer({
          id: 'around-line',
          type: 'line',
          source: AROUND_SOURCE,
          paint: { 'line-color': '#141414', 'line-width': 2, 'line-dasharray': [2, 1.5] },
        });
        const color = ['match', ['get', 'p'], ...PRICE_LEVELS.flatMap((level) => [level, PRICE_COLORS[level]]), PRICE_COLORS.unknown];
        map.addLayer({
          id: STORE_LAYER,
          type: 'circle',
          source: STORES_SOURCE,
          minzoom: 11,
          paint: {
            'circle-color': color as never,
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, ['*', 0.5, ['get', 'r']], 16, ['*', 1.5, ['get', 'r']]] as never,
            'circle-stroke-color': '#141414',
            'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 11, 0.5, 15, 1.5] as never,
            'circle-opacity': ['case', ['==', ['get', 'm'], 1], 1, 0.3] as never,
            'circle-stroke-opacity': ['case', ['==', ['get', 'm'], 1], 1, 0.3] as never,
          },
        });
        map.on('click', STORE_LAYER, (event) => {
          const feature = event.features?.[0];
          const point = feature?.geometry.type === 'Point' ? (feature.geometry.coordinates as LngLat) : undefined;
          if (!feature || !point) return;
          const { n, s, p } = feature.properties as { n: string; s: StoreSize; p: PriceLevel | 'unknown' };
          this.showPopup(point, n, { size: s, ...(p === 'unknown' ? {} : { price: p }) });
        });
        map.on('mouseenter', STORE_LAYER, () => (map.getCanvas().style.cursor = 'pointer'));
        map.on('mouseleave', STORE_LAYER, () => (map.getCanvas().style.cursor = ''));
        resolve();
      };
      if (map.isStyleLoaded()) add();
      else map.once('load', add);
    });
    return this.layers;
  }

  private kindText(store: StoreClass): string {
    const tr = (key: string) => t(this.locale, key as MessageKey);
    return `${tr(`badge.storeSize.${store.size}`)}, ${store.price ? tr(`badge.storePrice.${store.price}`) : tr('options.shops.priceUnknown')}`;
  }

  private showPopup(point: LngLat, name: string, store: StoreClass): void {
    if (!this.map) return;
    this.popup?.remove();
    const content = el(
      'div',
      { className: 'store-popup' },
      el('div', {}, name || t(this.locale, `badge.storeSize.${store.size}` as MessageKey)),
      el('div', { className: 'kind' }, this.kindText(store)),
    );
    content.addEventListener('click', () => {
      this.popup?.remove();
      this.popup = null;
    });
    this.popup = new Marker({ element: content, anchor: 'bottom', offset: [0, -10] }).setLngLat(point).addTo(this.map);
  }

  private renderLegend(): void {
    const tr = (key: string) => t(this.locale, key as MessageKey);
    const item = (color: string, label: string) => {
      const dot = el('i');
      dot.style.setProperty('--c', color);
      return el('span', {}, dot, label);
    };
    $('stores-legend').replaceChildren(
      ...PRICE_LEVELS.map((level) => item(PRICE_COLORS[level], tr(`badge.storePrice.${level}`))),
      item(PRICE_COLORS.unknown, tr('options.shops.priceUnknown')),
      el('span', {}, tr('options.shops.legendSize')),
    );
  }

  private renderAround(data: StoreData | null): void {
    const box = $('shops-around');
    const target = this.around;
    box.hidden = !target;
    if (!target) {
      box.replaceChildren();
      return;
    }
    const tr = (key: string, params?: Record<string, string | number>) => t(this.locale, key as MessageKey, params);
    const rule = this.ruleOrDefault();
    const close = el('button', { type: 'button', textContent: tr('options.shops.close') });
    close.addEventListener('click', () => this.closeAround());
    const head = el(
      'div',
      { className: 'head' },
      el('div', {}, el('p', { className: 'section-label' }, tr('options.shops.aroundTitle')), el('p', { className: 'label' }, target.label)),
      close,
    );
    const maxMinutes = 2 * rule.minutes;
    const stores = data ? storesAround(data, target.near, maxMinutes * WALK_METERS_PER_MINUTE, 12) : [];
    box.dataset.count = String(stores.length);
    if (stores.length === 0) {
      box.replaceChildren(head, el('p', { className: 'empty' }, tr('options.shops.aroundEmpty', { minutes: maxMinutes })));
      return;
    }
    // What is within the walking time, by price range and by size.
    const within = data ? storesAround(data, target.near, rule.minutes * WALK_METERS_PER_MINUTE, Infinity) : [];
    const count = <K extends string>(keys: readonly K[], of: (store: StoreClass) => K) =>
      keys.map((key) => [key, within.filter((store) => of(store) === key).length] as const).filter(([, n]) => n > 0);
    const chip = (label: string, n: number, color?: string) => {
      const item = el('span', { className: 'chip' }, el('b', {}, String(n)), label);
      if (color) {
        const dot = el('i');
        dot.style.setProperty('--c', color);
        item.prepend(dot);
      }
      return item;
    };
    const summary = el(
      'div',
      { className: 'summary' },
      el('p', { className: 'within' }, tr('options.shops.within', { minutes: rule.minutes, count: within.length })),
      el(
        'div',
        { className: 'chips' },
        ...count(['discount', 'low', 'mid', 'high', 'unknown'] as const, (s) => s.price ?? 'unknown').map(([key, n]) =>
          chip(key === 'unknown' ? tr('options.shops.priceUnknown') : tr(`badge.storePrice.${key}`), n, PRICE_COLORS[key]),
        ),
      ),
      el(
        'div',
        { className: 'chips' },
        ...count(['convenience', 'supermarket', 'hypermarket'] as const, (s) => s.size).map(([key, n]) => chip(tr(`badge.storeSize.${key}`), n)),
      ),
    );
    box.dataset.within = String(within.length);

    const list = el('ul');
    for (const store of stores) {
      const minutes = Math.max(1, Math.round(walkMinutes(store.meters)));
      const dot = el('i');
      dot.style.setProperty('--c', PRICE_COLORS[store.price ?? 'unknown']);
      const match = this.rule !== undefined && matchesRule(store, this.rule) && minutes <= this.rule.minutes;
      const li = el(
        'li',
        { className: match ? 'match' : '', title: this.kindText(store) },
        dot,
        el('span', { className: 'what' }, el('b', {}, store.name || tr(`badge.storeSize.${store.size}`)), el('span', { className: 'kind' }, this.kindText(store))),
        el('span', { className: 'time' }, tr('options.shops.minutes', { minutes })),
      );
      li.addEventListener('click', () => {
        this.map?.flyTo({ center: store.lngLat, zoom: Math.max(this.map.getZoom(), 16) });
        this.showPopup(store.lngLat, store.name, store);
      });
      list.append(li);
    }
    box.replaceChildren(head, summary, el('p', { className: 'section-label' }, tr('options.shops.nearest')), list);
  }
}

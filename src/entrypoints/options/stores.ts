/**
 * "Shops nearby" section (DATA-21, DATA-20): grocery stores on the settings map, colored by price
 * range and sized by store size, faded when they do not match the supermarket criterion; food
 * shops as small dots colored by kind, faded when not picked in the food shop criterion; and the
 * surroundings of a listing, opened from a badge's "Shops around" button: the listing, the
 * walking-time circle, what is within it by kind and the nearest stores and food shops.
 *
 * The store list ships with the extension (src/public/shops/idf.json) and is only loaded when
 * the stores are shown.
 */
import { LngLatBounds, Marker, type GeoJSONSource, type Map } from 'maplibre-gl';
import { browser } from 'wxt/browser';
import { circleRing, type LngLat } from '@/lib/geo';
import { t, type Locale, type MessageKey } from '@/lib/i18n';
import type { PlacementTarget } from '@/lib/placements';
import { marketDaysText } from '@/lib/badge';
import { AMENITIES, amenityKind, type AmenitiesRule, type Amenity } from '@/lib/amenities';
import { FOOD_SHOPS, foodShopKind, type FoodShop, type ShopsRule } from '@/lib/shops';
import { loadShowAmenities, loadShowMarkets, loadShowStores, saveShowAmenities, saveShowMarkets, saveShowStores, watchProfile } from '@/lib/storage';
import {
  DEFAULT_SUPERMARKET_RULE,
  PRICE_LEVELS,
  STORE_SIZES,
  STORES_PATH,
  WALK_METERS_PER_MINUTE,
  allStores,
  matchesRule,
  nearestPerKind,
  poiKind,
  POI_CATEGORIES,
  poiName,
  poisAround,
  sanitizeStores,
  storesAround,
  walkMinutes,
  type PriceLevel,
  type StoreClass,
  type MarketDays,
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
export const FOOD_COLORS: Record<FoodShop, string> = {
  bakery: '#e9a23b',
  greengrocer: '#7bc950',
  butcher: '#e4572e',
  cheese: '#f6e27f',
  seafood: '#4ea5d9',
  deli: '#c08497',
  market: '#ff5d8f',
};
/** Parks, health, sport, culture (DATA-13, DATA-19): on the same map layer as the food shops. */
export const AMENITY_COLORS: Record<Amenity, string> = {
  park: '#2e9e5b',
  pharmacy: '#16a3a3',
  doctor: '#5b8def',
  sport: '#f08a24',
  pool: '#38c6f4',
  cinema: '#8e5bd9',
  library: '#a07850',
  theatre: '#d94f8a',
};
type PlaceKind = FoodShop | Amenity;
const PLACE_KINDS: readonly PlaceKind[] = [...FOOD_SHOPS, ...AMENITIES];
const KIND_COLORS: Record<PlaceKind, string> = { ...FOOD_COLORS, ...AMENITY_COLORS };
const FOOD_KINDS = FOOD_SHOPS.map(foodShopKind);
const PLACE_INDEXES = PLACE_KINDS.map((kind) => POI_CATEGORIES.indexOf(kind));
const placeKindOf = (kind: number): PlaceKind | undefined => PLACE_KINDS[PLACE_INDEXES.indexOf(kind)];
const isAmenity = (kind: PlaceKind): kind is Amenity => (AMENITIES as readonly string[]).includes(kind);
const SIZE_RADIUS: Record<StoreSize, number> = { convenience: 4, supermarket: 6, hypermarket: 9 };

const STORES_SOURCE = 'stores';
const AROUND_SOURCE = 'around';
const STORE_LAYER = 'stores-circle';
const FOOD_SOURCE = 'food';
const FOOD_LAYER = 'food-circle';

type AroundTarget = PlacementTarget & { near: LngLat };

/** What the map can show, each with its own checkbox (all off by default: the map stays fluid, the shop file is not even loaded). */
type MapLayer = 'shops' | 'markets' | 'amenities';
const LAYER_TOGGLES: Record<MapLayer, { id: string; load: () => Promise<boolean>; save: (show: boolean) => Promise<void> }> = {
  shops: { id: 'show-stores', load: loadShowStores, save: saveShowStores },
  markets: { id: 'show-markets', load: loadShowMarkets, save: saveShowMarkets },
  amenities: { id: 'show-amenities', load: loadShowAmenities, save: saveShowAmenities },
};
const MAP_LAYERS = Object.keys(LAYER_TOGGLES) as MapLayer[];
/** Point kinds on the small-dot layer each checkbox shows (grocery stores have their own layer). */
const LAYER_KINDS: Record<MapLayer, readonly PlaceKind[]> = {
  shops: FOOD_SHOPS.filter((shop) => shop !== 'market'),
  markets: ['market'],
  amenities: AMENITIES,
};

export class StoresView {
  private data: Promise<StoreData | null> | null = null;
  private show: Record<MapLayer, boolean> = { shops: false, markets: false, amenities: false };
  private around: AroundTarget | null = null;
  private aroundMarker: Marker | null = null;
  private layers: Promise<void> | null = null;
  /** Criteria the map was last drawn for (JSON). */
  private rules = '';
  /** Shops counted when their points were sent to the map (sent once: matching is a paint expression). */
  private drawn: { stores: number; food: number } | null = null;
  /** Name label of the clicked store (a marker: MapLibre's Popup would bring innerHTML code). */
  private popup: Marker | null = null;

  constructor(
    private map: Map | null,
    private locale: Locale,
    private rule: SupermarketRule | undefined,
    private shopsRule: ShopsRule | undefined,
    private amenitiesRule: AmenitiesRule | undefined,
  ) {
    this.rules = JSON.stringify([rule, shopsRule, amenitiesRule]);
    for (const layer of MAP_LAYERS) {
      const { id, load, save } = LAYER_TOGGLES[layer];
      const toggle = $<HTMLInputElement>(id);
      toggle.checked = this.show[layer];
      toggle.addEventListener('change', () => {
        this.show[layer] = toggle.checked;
        void save(toggle.checked);
        void this.refresh();
      });
      void load().then((show) => {
        this.show[layer] = show;
        toggle.checked = show;
        void this.refresh();
      });
    }
    watchProfile((profile) => {
      // Every change of the profile (the map position on each move…): only the criteria matter here.
      const rules = JSON.stringify([profile.criteria.supermarket?.value, profile.criteria.shops?.value, profile.criteria.amenities?.value]);
      if (rules === this.rules) return;
      this.rules = rules;
      this.rule = profile.criteria.supermarket?.value;
      this.shopsRule = profile.criteria.shops?.value;
      this.amenitiesRule = profile.criteria.amenities?.value;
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

  private async refresh(): Promise<void> {
    const visible = this.around !== null || MAP_LAYERS.some((layer) => this.show[layer]);
    this.markLegend();
    if (!visible && !this.layers) {
      this.renderAround(null);
      return;
    }
    const data = await this.load();
    this.renderAround(data);
    if (!data || !this.map) return;
    await this.ensureLayers(this.map);
    const map = this.map;
    this.drawn ??= this.drawPoints(map, data);
    this.paintMatches(map);
    const radiusKm = (this.ruleOrDefault().minutes * WALK_METERS_PER_MINUTE) / 1000;
    (map.getSource(AROUND_SOURCE) as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: this.around
        ? [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[...circleRing(this.around.near, radiusKm)]] }, properties: {} }]
        : [],
    });
    // Refreshes overlap (stored choice loaded, a listing's surroundings opened…): an older one
    // finishing last must not undo a newer one, so what to show is read again now.
    // A listing's surroundings show everything.
    const shown = (layer: MapLayer) => this.show[layer] || this.around !== null;
    this.markLegend();
    const kinds = MAP_LAYERS.flatMap((layer) => (shown(layer) ? LAYER_KINDS[layer] : []));
    map.setLayoutProperty(STORE_LAYER, 'visibility', shown('shops') ? 'visible' : 'none');
    map.setLayoutProperty(FOOD_LAYER, 'visibility', kinds.length ? 'visible' : 'none');
    map.setFilter(FOOD_LAYER, ['in', ['get', 'k'], ['literal', kinds]]);
    document.body.dataset.storesShown = shown('shops') ? String(this.drawn.stores) : '0';
    document.body.dataset.foodShown = kinds.length ? String(this.drawn.food) : '0';
  }

  /** Legend groups faded for what the map does not show. */
  private markLegend(): void {
    const legend = $('stores-legend');
    document.body.dataset.mapLayers = MAP_LAYERS.filter((layer) => this.show[layer] || this.around !== null).join(' ');
    for (const layer of MAP_LAYERS) {
      legend.querySelector(`[data-layer="${layer}"]`)?.classList.toggle('off', !this.show[layer] && this.around === null);
    }
  }

  /** Sends every store and food shop to the map, once (about 12,500 points). */
  private drawPoints(map: Map, data: StoreData): { stores: number; food: number } {
    const stores = allStores(data);
    (map.getSource(STORES_SOURCE) as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: stores.map((store) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: store.lngLat },
        properties: { n: store.name, s: store.size, si: STORE_SIZES.indexOf(store.size), p: store.price ?? 'unknown', r: SIZE_RADIUS[store.size] },
      })),
    });
    const food: GeoJSON.Feature[] = [];
    for (let i = 0; i < data.shops.length / 4; i++) {
      const shop = placeKindOf(poiKind(data, i));
      if (!shop) continue;
      const market = data.markets?.get(i);
      food.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [data.shops[i * 4]!, data.shops[i * 4 + 1]!] },
        properties: { n: poiName(data, i), k: shop, ...(market ? { d: market.days, h: market.hours } : {}) },
      });
    }
    (map.getSource(FOOD_SOURCE) as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: food });
    return { stores: stores.length, food: food.length };
  }

  /** Fades what does not match the criteria: a paint expression, no data sent again (same test as `matchesRule`). */
  private paintMatches(map: Map): void {
    const rule = this.rule;
    const store: unknown = !rule
      ? true
      : [
          'all',
          ['>=', ['get', 'si'], STORE_SIZES.indexOf(rule.size)],
          PRICE_LEVELS.every((level) => rule.prices.includes(level)) ? true : ['in', ['get', 'p'], ['literal', rule.prices]],
        ];
    // Each family faded by its own criterion: the kinds it checks stay bright.
    const food: unknown = [
      'any',
      ['in', ['get', 'k'], ['literal', this.shopsRule?.kinds ?? [...FOOD_SHOPS]]],
      ['in', ['get', 'k'], ['literal', this.amenitiesRule?.kinds ?? [...AMENITIES]]],
    ];
    for (const [layer, match, faded] of [
      [STORE_LAYER, store, 0.3],
      [FOOD_LAYER, food, 0.25],
    ] as const) {
      const opacity = ['case', match, 1, faded] as never;
      map.setPaintProperty(layer, 'circle-opacity', opacity);
      map.setPaintProperty(layer, 'circle-stroke-opacity', opacity);
    }
  }

  private ensureLayers(map: Map): Promise<void> {
    this.layers ??= new Promise<void>((resolve) => {
      const add = () => {
        const empty = { type: 'FeatureCollection' as const, features: [] };
        map.addSource(AROUND_SOURCE, { type: 'geojson', data: empty });
        map.addSource(STORES_SOURCE, { type: 'geojson', data: empty });
        map.addSource(FOOD_SOURCE, { type: 'geojson', data: empty });
        map.addLayer({ id: 'around-fill', type: 'fill', source: AROUND_SOURCE, paint: { 'fill-color': '#ffb8b8', 'fill-opacity': 0.25 } });
        map.addLayer({
          id: 'around-line',
          type: 'line',
          source: AROUND_SOURCE,
          paint: { 'line-color': '#141414', 'line-width': 2, 'line-dasharray': [2, 1.5] },
        });
        // Food shops under the grocery stores, from a closer zoom (there are twice as many).
        map.addLayer({
          id: FOOD_LAYER,
          type: 'circle',
          source: FOOD_SOURCE,
          minzoom: 13,
          paint: {
            'circle-color': ['match', ['get', 'k'], ...PLACE_KINDS.flatMap((kind) => [kind, KIND_COLORS[kind]]), '#999'] as never,
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 2, 17, 5] as never,
            'circle-stroke-color': '#141414',
            'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 13, 0.3, 16, 1] as never,
          },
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
          },
        });
        map.on('click', STORE_LAYER, (event) => {
          const feature = event.features?.[0];
          const point = feature?.geometry.type === 'Point' ? (feature.geometry.coordinates as LngLat) : undefined;
          if (!feature || !point) return;
          const { n, s, p } = feature.properties as { n: string; s: StoreSize; p: PriceLevel | 'unknown' };
          this.showPopup(point, n, { size: s, ...(p === 'unknown' ? {} : { price: p }) });
        });
        map.on('click', FOOD_LAYER, (event) => {
          const feature = event.features?.[0];
          const point = feature?.geometry.type === 'Point' ? (feature.geometry.coordinates as LngLat) : undefined;
          if (!feature || !point) return;
          const { n, k, d, h } = feature.properties as { n: string; k: PlaceKind; d?: number; h?: string };
          this.showFoodPopup(point, n, k, d ? { days: d, hours: h ?? '' } : undefined);
        });
        for (const layer of [STORE_LAYER, FOOD_LAYER]) {
          map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'));
          map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''));
        }
        resolve();
      };
      // The style can be busy long after the map loaded (a source loading): 'load' would never come
      // again then; 'idle' always comes (after the first load too).
      if (map.isStyleLoaded()) add();
      else map.once('idle', add);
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

  /** Kind of a food shop, with the days of a market: "market, Wed, Sat". */
  private foodKindText(shop: PlaceKind, days: number | undefined): string {
    const kind = t(this.locale, (isAmenity(shop) ? `badge.amenityKind.${shop}` : `badge.shopKind.${shop}`) as MessageKey);
    return days ? `${kind}, ${marketDaysText(days, this.locale)}` : kind;
  }

  private showFoodPopup(point: LngLat, name: string, shop: PlaceKind, market?: MarketDays): void {
    if (!this.map) return;
    this.popup?.remove();
    const kind = this.foodKindText(shop, market?.days);
    const content = el(
      'div',
      { className: 'store-popup' },
      el('div', {}, name || kind),
      el('div', { className: 'kind' }, kind),
      ...(market?.hours ? [el('div', { className: 'kind' }, market.hours)] : []),
    );
    content.addEventListener('click', () => {
      this.popup?.remove();
      this.popup = null;
    });
    this.popup = new Marker({ element: content, anchor: 'bottom', offset: [0, -6] }).setLngLat(point).addTo(this.map);
  }

  private renderLegend(): void {
    const tr = (key: string) => t(this.locale, key as MessageKey);
    const item = (color: string, label: string) => {
      const dot = el('i');
      dot.style.setProperty('--c', color);
      return el('span', {}, dot, label);
    };
    const group = (layer: MapLayer, ...items: HTMLElement[]) => el('span', { className: 'group', dataset: { layer } }, ...items);
    $('stores-legend').replaceChildren(
      group(
        'shops',
        ...PRICE_LEVELS.map((level) => item(PRICE_COLORS[level], tr(`badge.storePrice.${level}`))),
        item(PRICE_COLORS.unknown, tr('options.shops.priceUnknown')),
        el('span', {}, tr('options.shops.legendSize')),
        ...FOOD_SHOPS.filter((shop) => shop !== 'market').map((shop) => item(FOOD_COLORS[shop], tr(`badge.shopKind.${shop}`))),
      ),
      group('markets', item(FOOD_COLORS.market, tr('badge.shopKind.market'))),
      group('amenities', ...AMENITIES.map((amenity) => item(AMENITY_COLORS[amenity], tr(`badge.amenityKind.${amenity}`)))),
      el('span', {}, tr('options.shops.legendFood')),
    );
    this.markLegend();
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
    // Food shops within the same time, by kind.
    const radius = rule.minutes * WALK_METERS_PER_MINUTE;
    const foodWithin = data ? poisAround(data, target.near, FOOD_KINDS, radius) : [];
    const foodCounts = FOOD_SHOPS.map((shop) => [shop, foodWithin.filter((p) => poiKind(data!, p.index) === foodShopKind(shop)).length] as const).filter(([, n]) => n > 0);
    summary.append(
      el('p', { className: 'within' }, tr('options.shops.foodWithin', { minutes: rule.minutes, count: foodWithin.length })),
      el('div', { className: 'chips', dataset: { role: 'food' } }, ...foodCounts.map(([shop, n]) => chip(tr(`badge.shopKind.${shop}`), n, FOOD_COLORS[shop]))),
    );
    box.dataset.foodWithin = String(foodWithin.length);
    // Parks, health, sport, culture within the same time, by kind.
    const placesWithin = data ? poisAround(data, target.near, AMENITIES.map(amenityKind), radius) : [];
    const placeCounts = AMENITIES.map((amenity) => [amenity, placesWithin.filter((p) => poiKind(data!, p.index) === amenityKind(amenity)).length] as const).filter(([, n]) => n > 0);
    summary.append(
      el('p', { className: 'within' }, tr('options.shops.placesWithin', { minutes: rule.minutes, count: placesWithin.length })),
      el('div', { className: 'chips', dataset: { role: 'places' } }, ...placeCounts.map(([amenity, n]) => chip(tr(`badge.amenityKind.${amenity}`), n, AMENITY_COLORS[amenity]))),
    );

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
    // The nearest food shop of each kind, within twice the time.
    const foodList = el('ul', { className: 'food' });
    for (const shop of FOOD_SHOPS) {
      const nearest = data ? poisAround(data, target.near, [foodShopKind(shop)], maxMinutes * WALK_METERS_PER_MINUTE, 1)[0] : undefined;
      if (!nearest) continue;
      const market = data!.markets?.get(nearest.index);
      const kind = this.foodKindText(shop, market?.days);
      const name = poiName(data!, nearest.index);
      const minutes = Math.max(1, Math.round(walkMinutes(nearest.meters)));
      const dot = el('i');
      dot.style.setProperty('--c', FOOD_COLORS[shop]);
      const picked = this.shopsRule?.kinds.includes(shop) ?? false;
      const li = el(
        'li',
        { className: picked && minutes <= (this.shopsRule?.minutes ?? 0) ? 'match' : '', dataset: { shop } },
        dot,
        el('span', { className: 'what' }, el('b', {}, name || kind), el('span', { className: 'kind' }, kind)),
        el('span', { className: 'time' }, tr('options.shops.minutes', { minutes })),
      );
      li.addEventListener('click', () => {
        this.map?.flyTo({ center: nearest.lngLat, zoom: Math.max(this.map.getZoom(), 16) });
        this.showFoodPopup(nearest.lngLat, name, shop, market);
      });
      foodList.append(li);
    }
    // The nearest park, pharmacy… of each kind (parks measured to their edge).
    const placesList = el('ul', { className: 'places' });
    const nearestPlaces = data ? nearestPerKind(data, target.near, AMENITIES.map(amenityKind), maxMinutes * WALK_METERS_PER_MINUTE) : 'outside';
    for (const amenity of AMENITIES) {
      const nearest = nearestPlaces === 'outside' ? undefined : nearestPlaces.get(amenityKind(amenity));
      if (!nearest) continue;
      const kind = tr(`badge.amenityKind.${amenity}`);
      const name = poiName(data!, nearest.index);
      const at: LngLat = [data!.shops[nearest.index * 4]!, data!.shops[nearest.index * 4 + 1]!];
      const minutes = Math.max(1, Math.round(walkMinutes(nearest.meters)));
      const dot = el('i');
      dot.style.setProperty('--c', AMENITY_COLORS[amenity]);
      const picked = this.amenitiesRule?.kinds.includes(amenity) ?? false;
      const li = el(
        'li',
        { className: picked && minutes <= (this.amenitiesRule?.minutes ?? 0) ? 'match' : '', dataset: { amenity } },
        dot,
        el('span', { className: 'what' }, el('b', {}, name || kind), el('span', { className: 'kind' }, kind)),
        el('span', { className: 'time' }, tr('options.shops.minutes', { minutes })),
      );
      li.addEventListener('click', () => {
        this.map?.flyTo({ center: at, zoom: Math.max(this.map.getZoom(), 16) });
        this.showFoodPopup(at, name, amenity);
      });
      placesList.append(li);
    }
    box.replaceChildren(
      head,
      summary,
      el('p', { className: 'section-label' }, tr('options.shops.nearest')),
      list,
      ...(foodList.childElementCount ? [el('p', { className: 'section-label' }, tr('options.shops.nearestFood')), foodList] : []),
      ...(placesList.childElementCount ? [el('p', { className: 'section-label' }, tr('options.shops.nearestPlaces')), placesList] : []),
    );
  }
}

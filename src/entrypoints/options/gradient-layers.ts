/**
 * Gradient maps on the settings map: traffic noise (DATA-05), neighborhood vibe (DATA-18) and
 * population density,
 * shipped with the extension, colored here and smoothed by the map (linear resampling), each
 * with its toggle and legend. Loaded only when shown; the choice is remembered.
 */
import type { ImageSource, Map as MapLibre } from 'maplibre-gl';
import { defaultAdvanced, type AdvancedSettings } from '@/lib/advanced';
import { browser, type PublicPath } from 'wxt/browser';
import { formatNumber, t, type Locale, type MessageKey } from '@/lib/i18n';
import { decodeNoise, NOISE_LEVELS, NOISE_META_PATH, NOISE_OUTER_META_PATH, NOISE_OUTER_PATH, NOISE_PATH } from '@/lib/noise';
import { gridCorners, loadGrid, type Grid } from '@/lib/raster';
import { DENSITY_LEVELS, DENSITY_META_PATH, DENSITY_PATH, decodeDensity, densityLevel, type DensityLevel } from '@/lib/density';
import { loadShowDensity, loadShowNoise, loadShowVibe, saveShowDensity, saveShowNoise, saveShowVibe } from '@/lib/storage';
import { activity, decodeLate, decodeVibe, VIBE_LATE_PATH, VIBE_META_PATH, VIBE_PATH } from '@/lib/vibe';
import { $, el } from './dom';

type Rgba = [number, number, number, number];

interface LegendItem {
  color: Rgba | null;
  /** Fixed text, or a message key. */
  label: string | { key: MessageKey };
}

interface GradientConfig {
  /** Map source / layer ids, `show-<name>` toggle, `<name>-legend`, body `data-<name>-shown`. */
  name: string;
  /** One or two maps on the same grid (described by `metaPath`). */
  paths: [PublicPath] | [PublicPath, PublicPath];
  metaPath: PublicPath;
  /** A wider, coarser map drawn under this one, same colors (noise: Île-de-France under the Grand Paris). */
  under?: { path: PublicPath; metaPath: PublicPath };
  /** Color of a pixel (its value in each map), null for transparent. */
  color: (value: number, extra: number) => Rgba | null;
  legend: (locale: Locale) => LegendItem[];
  load: () => Promise<boolean>;
  save: (show: boolean) => Promise<void>;
}

/** Noise bands, quiet to loud. */
export const NOISE_COLORS: Record<(typeof NOISE_LEVELS)[number], Rgba> = {
  55: [255, 216, 77, 90],
  60: [255, 155, 94, 120],
  65: [255, 107, 107, 145],
  70: [214, 64, 140, 165],
  75: [130, 50, 170, 185],
};

/** Scales from the advanced settings (vibe, density levels), updated by `setAdvanced`. */
let advanced: AdvancedSettings = defaultAdvanced();

/** Vibe levels; calm stays transparent. Very lively: past this many times the lively start. */
const VERY_LIVELY_FACTOR = 1.8;
export const VIBE_COLORS = {
  balanced: [60, 200, 180, 95] as Rgba,
  lively: [255, 155, 94, 140] as Rgba,
  veryLively: [214, 64, 140, 175] as Rgba,
};

const NOISE: GradientConfig = {
  name: 'noise',
  paths: [NOISE_PATH],
  metaPath: NOISE_META_PATH,
  under: { path: NOISE_OUTER_PATH, metaPath: NOISE_OUTER_META_PATH },
  // Air traffic pixels (band + 1) in their band's color.
  color: (value) => NOISE_COLORS[(decodeNoise(value)?.level ?? 0) as keyof typeof NOISE_COLORS] ?? null,
  legend: () => [
    ...NOISE_LEVELS.map((level) => ({ color: NOISE_COLORS[level], label: level === 75 ? '≥ 75 dB' : `${level}–${level + 5} dB` })),
    { color: null, label: { key: 'options.neighborhood.quiet' } },
  ],
  load: loadShowNoise,
  save: saveShowNoise,
};

const VIBE: GradientConfig = {
  name: 'vibe',
  paths: [VIBE_PATH, VIBE_LATE_PATH],
  metaPath: VIBE_META_PATH,
  color: (value, late) => {
    const { bars, food } = decodeVibe(value);
    const scale = advanced.vibe;
    const points = activity(bars, food, decodeLate(late), scale);
    if (points <= scale.calmMax) return null;
    if (points < scale.livelyMin) return VIBE_COLORS.balanced;
    return points < scale.livelyMin * VERY_LIVELY_FACTOR ? VIBE_COLORS.lively : VIBE_COLORS.veryLively;
  },
  legend: () => [
    { color: VIBE_COLORS.balanced, label: { key: 'options.neighborhood.vibe.balanced' } },
    { color: VIBE_COLORS.lively, label: { key: 'options.neighborhood.vibe.lively' } },
    { color: VIBE_COLORS.veryLively, label: { key: 'options.neighborhood.vibe.veryLively' } },
    { color: null, label: { key: 'options.neighborhood.vibe.calm' } },
  ],
  load: loadShowVibe,
  save: saveShowVibe,
};

/** Density levels; sparsely populated stays transparent. */
export const DENSITY_COLORS: Record<Exclude<DensityLevel, 'sparse'>, Rgba> = {
  residential: [255, 216, 77, 80],
  urban: [255, 155, 94, 115],
  dense: [255, 107, 107, 145],
  veryDense: [130, 50, 170, 170],
};

const DENSITY: GradientConfig = {
  name: 'density',
  paths: [DENSITY_PATH],
  metaPath: DENSITY_META_PATH,
  color: (value) => {
    const level = densityLevel(decodeDensity(value), advanced.density);
    return level === 'sparse' ? null : DENSITY_COLORS[level];
  },
  legend: (locale) => {
    const levels = DENSITY_LEVELS.filter((level): level is Exclude<DensityLevel, 'sparse'> => level !== 'sparse');
    const n = (value: number) => formatNumber(locale, value, 0);
    return [
      ...levels.map((level, i) => {
        const min = advanced.density[level];
        const next = levels[i + 1];
        return { color: DENSITY_COLORS[level], label: next ? `${n(min)}–${n(advanced.density[next])} /km²` : `≥ ${n(min)} /km²` };
      }),
      { color: null, label: { key: 'options.neighborhood.density.sparse' } },
    ];
  },
  load: loadShowDensity,
  save: saveShowDensity,
};

export class GradientLayer {
  private show = false;
  private grids: Promise<Grid[] | null> | null = null;
  private added = false;
  private colored = '';

  constructor(
    private config: GradientConfig,
    private map: MapLibre | null,
    private locale: Locale,
  ) {
    const toggle = $<HTMLInputElement>(`show-${config.name}`);
    toggle.addEventListener('change', () => {
      this.show = toggle.checked;
      void config.save(this.show);
      void this.refresh();
    });
    void config.load().then((show) => {
      this.show = show;
      toggle.checked = show;
      void this.refresh();
    });
    this.renderLegend();
  }

  setLocale(locale: Locale): void {
    this.locale = locale;
    this.renderLegend();
  }

  /** Colors again with the current advanced settings (only when they changed this layer). */
  async recolor(): Promise<void> {
    this.renderLegend();
    if (!this.added || !this.map) return;
    const grids = await this.load();
    const key = JSON.stringify([advanced.vibe, advanced.density]);
    if (!grids || key === this.colored) return;
    this.colored = key;
    const url = await colorize(grids, this.config.color);
    (this.map.getSource(this.config.name) as ImageSource | undefined)?.updateImage({ url });
    this.release(url);
  }

  private get layerId(): string {
    return `${this.config.name}-raster`;
  }

  private setShown(state: string): void {
    document.body.dataset[`${this.config.name}Shown`] = state;
  }

  private load(): Promise<Grid[] | null> {
    const { paths, metaPath } = this.config;
    this.grids ??= fetch(browser.runtime.getURL(metaPath))
      .then((response) => response.json())
      .then((meta) =>
        Promise.all(
          paths.map((path) =>
            fetch(browser.runtime.getURL(path))
              .then((response) => response.arrayBuffer())
              .then((png) => loadGrid(new Uint8Array(png), meta)),
          ),
        ),
      )
      .then((grids) => (grids.every((grid) => grid !== null) ? (grids as Grid[]) : null))
      .catch(() => null)
      .then((grids) => {
        if (!grids) this.grids = null;
        return grids;
      });
    return this.grids;
  }

  private under: Promise<Grid | null> | null = null;
  private objectUrl: string | null = null;

  /** Frees the image the layer showed before `url` (object URLs live until revoked). */
  private release(url: string): void {
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = url;
  }

  /** The coarser map drawn under this one, if any (null when missing: the main map still shows). */
  private loadUnder(): Promise<Grid | null> {
    const under = this.config.under;
    if (!under) return Promise.resolve(null);
    this.under ??= Promise.all([
      fetch(browser.runtime.getURL(under.metaPath)).then((response) => response.json()),
      fetch(browser.runtime.getURL(under.path)).then((response) => response.arrayBuffer()),
    ])
      .then(([meta, png]) => loadGrid(new Uint8Array(png), meta))
      .catch(() => null);
    return this.under;
  }

  private async refresh(): Promise<void> {
    $(`${this.config.name}-legend`).classList.toggle('off', !this.show);
    this.setShown(this.show ? 'loading' : '0');
    if (!this.map) return;
    if (!this.show) {
      if (this.added) this.map.setLayoutProperty(this.layerId, 'visibility', 'none');
      if (this.added && this.map.getLayer(`${this.layerId}-under`)) this.map.setLayoutProperty(`${this.layerId}-under`, 'visibility', 'none');
      return;
    }
    const [grids, under] = await Promise.all([this.load(), this.loadUnder()]);
    if (!grids || !this.show) return;
    const grid = grids[0]!;
    const map = this.map;
    // Colored once, when first shown.
    const [url, underUrl] = this.added ? [null, null] : await Promise.all([colorize(grids, this.config.color), under ? colorize([under], this.config.color) : null]);
    if (!this.show) return;
    const underId = `${this.layerId}-under`;
    const add = () => {
      if (!this.added) {
        this.colored = JSON.stringify([advanced.vibe, advanced.density]);
        // Under the stores and the places, over the base map.
        const before = map.getLayer('zones-fill') ? 'zones-fill' : undefined;
        const paint = { 'raster-resampling': 'linear' as const, 'raster-opacity': 0.85 };
        if (under && underUrl) {
          map.addSource(`${this.config.name}-under`, { type: 'image', url: underUrl, coordinates: gridCorners(under) });
          map.addLayer({ id: underId, type: 'raster', source: `${this.config.name}-under`, paint }, before);
        }
        map.addSource(this.config.name, { type: 'image', url: url!, coordinates: gridCorners(grid) });
        this.release(url!);
        map.addLayer({ id: this.layerId, type: 'raster', source: this.config.name, paint }, before);
        this.added = true;
      }
      map.setLayoutProperty(this.layerId, 'visibility', this.show ? 'visible' : 'none');
      if (map.getLayer(underId)) map.setLayoutProperty(underId, 'visibility', this.show ? 'visible' : 'none');
      this.setShown('1');
    };
    // The style can be busy long after the map loaded (another image source loading): wait for
    // the map to be idle then, which always comes, unlike a second 'load'.
    if (map.isStyleLoaded()) add();
    else map.once('idle', add);
  }

  private renderLegend(): void {
    const rgba = (color: Rgba | null) => (color ? `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${(color[3] / 255).toFixed(2)})` : 'transparent');
    $(`${this.config.name}-legend`).replaceChildren(
      ...this.config.legend(this.locale).map(({ color, label }) => {
        const swatch = el('i');
        swatch.style.setProperty('--c', rgba(color));
        return el('span', {}, swatch, typeof label === 'string' ? label : t(this.locale, label.key));
      }),
    );
  }
}

/** New advanced settings: scales used to color the layers and their legends. */
export function setAdvanced(next: AdvancedSettings, layers: GradientLayer[]): void {
  advanced = next;
  for (const layer of layers) void layer.recolor();
}

export const noiseLayer = (map: MapLibre | null, locale: Locale) => new GradientLayer(NOISE, map, locale);
export const vibeLayer = (map: MapLibre | null, locale: Locale) => new GradientLayer(VIBE, map, locale);
export const densityLayer = (map: MapLibre | null, locale: Locale) => new GradientLayer(DENSITY, map, locale);

/**
 * Grids (same size) as a colored PNG, as an object URL. Colors are computed once per distinct
 * pixel (a lookup table), written as whole pixels; the PNG is encoded asynchronously (toBlob: no
 * base64 string, the page stays responsive with the 8-million-pixel Île-de-France noise map).
 */
async function colorize(grids: Grid[], colorOf: (value: number, extra: number) => Rgba | null): Promise<string> {
  const [grid, extra] = grids as [Grid, Grid | undefined];
  // Pixel code (value × 256 + extra) → RGBA as one 32-bit word (0: transparent), -1: not computed yet.
  const palette = new Int32Array(65536).fill(-1);
  const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  const canvas = document.createElement('canvas');
  canvas.width = grid.width;
  canvas.height = grid.height;
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(grid.width, grid.height);
  const pixels = new Uint32Array(image.data.buffer);
  for (let i = 0; i < grid.data.length; i++) {
    const code = grid.data[i]! * 256 + (extra ? extra.data[i]! : 0);
    let word = palette[code]!;
    if (word === -1) {
      const color = colorOf(code >> 8, code & 255);
      word = !color ? 0 : littleEndian ? ((color[3] << 24) | (color[2] << 16) | (color[1] << 8) | color[0]) >>> 0 : ((color[0] << 24) | (color[1] << 16) | (color[2] << 8) | color[3]) >>> 0;
      palette[code] = word | 0;
    }
    if (word) pixels[i] = word;
  }
  context.putImageData(image, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  return blob ? URL.createObjectURL(blob) : canvas.toDataURL('image/png');
}

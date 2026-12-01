/**
 * Gradient maps on the settings map: traffic noise (DATA-05) and neighborhood vibe (DATA-18),
 * shipped with the extension, colored here and smoothed by the map (linear resampling), each
 * with its toggle and legend. Loaded only when shown; the choice is remembered.
 */
import type { Map } from 'maplibre-gl';
import { browser, type PublicPath } from 'wxt/browser';
import { t, type Locale, type MessageKey } from '@/lib/i18n';
import { NOISE_LEVELS, NOISE_META_PATH, NOISE_PATH } from '@/lib/noise';
import { gridCorners, loadGrid, type Grid } from '@/lib/raster';
import { loadShowNoise, loadShowVibe, saveShowNoise, saveShowVibe } from '@/lib/storage';
import { activity, CALM_MAX, decodeVibe, LIVELY_MIN, VIBE_META_PATH, VIBE_PATH } from '@/lib/vibe';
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
  path: PublicPath;
  metaPath: PublicPath;
  /** Color of a pixel value, null for transparent. */
  color: (value: number) => Rgba | null;
  legend: LegendItem[];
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

/** Vibe levels; calm stays transparent. */
const VERY_LIVELY_MIN = 90;
export const VIBE_COLORS = {
  balanced: [60, 200, 180, 95] as Rgba,
  lively: [255, 155, 94, 140] as Rgba,
  veryLively: [214, 64, 140, 175] as Rgba,
};

const NOISE: GradientConfig = {
  name: 'noise',
  path: NOISE_PATH,
  metaPath: NOISE_META_PATH,
  color: (value) => NOISE_COLORS[value as keyof typeof NOISE_COLORS] ?? null,
  legend: [
    ...NOISE_LEVELS.map((level) => ({ color: NOISE_COLORS[level], label: level === 75 ? '≥ 75 dB' : `${level}–${level + 5} dB` })),
    { color: null, label: { key: 'options.neighborhood.quiet' } },
  ],
  load: loadShowNoise,
  save: saveShowNoise,
};

const VIBE: GradientConfig = {
  name: 'vibe',
  path: VIBE_PATH,
  metaPath: VIBE_META_PATH,
  color: (value) => {
    const { bars, food } = decodeVibe(value);
    const points = activity(bars, food);
    if (points <= CALM_MAX) return null;
    if (points < LIVELY_MIN) return VIBE_COLORS.balanced;
    return points < VERY_LIVELY_MIN ? VIBE_COLORS.lively : VIBE_COLORS.veryLively;
  },
  legend: [
    { color: VIBE_COLORS.balanced, label: { key: 'options.neighborhood.vibe.balanced' } },
    { color: VIBE_COLORS.lively, label: { key: 'options.neighborhood.vibe.lively' } },
    { color: VIBE_COLORS.veryLively, label: { key: 'options.neighborhood.vibe.veryLively' } },
    { color: null, label: { key: 'options.neighborhood.vibe.calm' } },
  ],
  load: loadShowVibe,
  save: saveShowVibe,
};

export class GradientLayer {
  private show = false;
  private grid: Promise<Grid | null> | null = null;
  private added = false;

  constructor(
    private config: GradientConfig,
    private map: Map | null,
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

  private get layerId(): string {
    return `${this.config.name}-raster`;
  }

  private setShown(state: string): void {
    document.body.dataset[`${this.config.name}Shown`] = state;
  }

  private load(): Promise<Grid | null> {
    this.grid ??= Promise.all([
      fetch(browser.runtime.getURL(this.config.path)).then((response) => response.arrayBuffer()),
      fetch(browser.runtime.getURL(this.config.metaPath)).then((response) => response.json()),
    ])
      .then(([png, meta]) => loadGrid(new Uint8Array(png), meta))
      .catch(() => {
        this.grid = null;
        return null;
      });
    return this.grid;
  }

  private async refresh(): Promise<void> {
    $(`${this.config.name}-legend`).classList.toggle('off', !this.show);
    this.setShown(this.show ? 'loading' : '0');
    if (!this.map) return;
    if (!this.show) {
      if (this.added) this.map.setLayoutProperty(this.layerId, 'visibility', 'none');
      return;
    }
    const grid = await this.load();
    if (!grid || !this.show) return;
    const map = this.map;
    const add = () => {
      if (!this.added) {
        map.addSource(this.config.name, { type: 'image', url: colorize(grid, this.config.color), coordinates: gridCorners(grid) });
        // Under the stores and the places, over the base map.
        const before = map.getLayer('zones-fill') ? 'zones-fill' : undefined;
        map.addLayer({ id: this.layerId, type: 'raster', source: this.config.name, paint: { 'raster-resampling': 'linear', 'raster-opacity': 0.85 } }, before);
        this.added = true;
      }
      map.setLayoutProperty(this.layerId, 'visibility', this.show ? 'visible' : 'none');
      this.setShown('1');
    };
    if (map.isStyleLoaded()) add();
    else map.once('load', add);
  }

  private renderLegend(): void {
    const rgba = (color: Rgba | null) => (color ? `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${(color[3] / 255).toFixed(2)})` : 'transparent');
    $(`${this.config.name}-legend`).replaceChildren(
      ...this.config.legend.map(({ color, label }) => {
        const swatch = el('i');
        swatch.style.setProperty('--c', rgba(color));
        return el('span', {}, swatch, typeof label === 'string' ? label : t(this.locale, label.key));
      }),
    );
  }
}

export const noiseLayer = (map: Map | null, locale: Locale) => new GradientLayer(NOISE, map, locale);
export const vibeLayer = (map: Map | null, locale: Locale) => new GradientLayer(VIBE, map, locale);

/** A grid as a colored PNG data URL. Colors are computed once per distinct pixel value. */
function colorize(grid: Grid, colorOf: (value: number) => Rgba | null): string {
  const palette = Array.from({ length: 256 }, (_, value) => colorOf(value));
  const canvas = document.createElement('canvas');
  canvas.width = grid.width;
  canvas.height = grid.height;
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(grid.width, grid.height);
  for (let i = 0; i < grid.data.length; i++) {
    const color = palette[grid.data[i]!];
    if (color) image.data.set(color, i * 4);
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}

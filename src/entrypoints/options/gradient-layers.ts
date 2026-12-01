/**
 * Gradient maps on the settings map: traffic noise (DATA-05), neighborhood vibe (DATA-18) and
 * population density,
 * shipped with the extension, colored here and smoothed by the map (linear resampling), each
 * with its toggle and legend. Loaded only when shown; the choice is remembered.
 */
import type { Map as MapLibre } from 'maplibre-gl';
import { browser, type PublicPath } from 'wxt/browser';
import { t, type Locale, type MessageKey } from '@/lib/i18n';
import { NOISE_LEVELS, NOISE_META_PATH, NOISE_PATH } from '@/lib/noise';
import { gridCorners, loadGrid, type Grid } from '@/lib/raster';
import { DENSITY_LEVELS, DENSITY_META_PATH, DENSITY_PATH, decodeDensity, densityLevel, type DensityLevel } from '@/lib/density';
import { loadShowDensity, loadShowNoise, loadShowVibe, saveShowDensity, saveShowNoise, saveShowVibe } from '@/lib/storage';
import { activity, CALM_MAX, decodeLate, decodeVibe, LIVELY_MIN, VIBE_LATE_PATH, VIBE_META_PATH, VIBE_PATH } from '@/lib/vibe';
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
  /** Color of a pixel (its value in each map), null for transparent. */
  color: (value: number, extra: number) => Rgba | null;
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
  paths: [NOISE_PATH],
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
  paths: [VIBE_PATH, VIBE_LATE_PATH],
  metaPath: VIBE_META_PATH,
  color: (value, late) => {
    const { bars, food } = decodeVibe(value);
    const points = activity(bars, food, decodeLate(late));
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
    const level = densityLevel(decodeDensity(value));
    return level === 'sparse' ? null : DENSITY_COLORS[level];
  },
  legend: [
    ...DENSITY_LEVELS.slice(1).map(([level, min], i, levels) => ({
      color: DENSITY_COLORS[level as Exclude<DensityLevel, 'sparse'>],
      label: i + 1 < levels.length ? `${min / 1000}–${levels[i + 1]![1] / 1000}k /km²` : `≥ ${min / 1000}k /km²`,
    })),
    { color: null, label: { key: 'options.neighborhood.density.sparse' } },
  ],
  load: loadShowDensity,
  save: saveShowDensity,
};

export class GradientLayer {
  private show = false;
  private grids: Promise<Grid[] | null> | null = null;
  private added = false;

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

  private async refresh(): Promise<void> {
    $(`${this.config.name}-legend`).classList.toggle('off', !this.show);
    this.setShown(this.show ? 'loading' : '0');
    if (!this.map) return;
    if (!this.show) {
      if (this.added) this.map.setLayoutProperty(this.layerId, 'visibility', 'none');
      return;
    }
    const grids = await this.load();
    if (!grids || !this.show) return;
    const grid = grids[0]!;
    const map = this.map;
    const add = () => {
      if (!this.added) {
        map.addSource(this.config.name, { type: 'image', url: colorize(grids, this.config.color), coordinates: gridCorners(grid) });
        // Under the stores and the places, over the base map.
        const before = map.getLayer('zones-fill') ? 'zones-fill' : undefined;
        map.addLayer({ id: this.layerId, type: 'raster', source: this.config.name, paint: { 'raster-resampling': 'linear', 'raster-opacity': 0.85 } }, before);
        this.added = true;
      }
      map.setLayoutProperty(this.layerId, 'visibility', this.show ? 'visible' : 'none');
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
      ...this.config.legend.map(({ color, label }) => {
        const swatch = el('i');
        swatch.style.setProperty('--c', rgba(color));
        return el('span', {}, swatch, typeof label === 'string' ? label : t(this.locale, label.key));
      }),
    );
  }
}

export const noiseLayer = (map: MapLibre | null, locale: Locale) => new GradientLayer(NOISE, map, locale);
export const vibeLayer = (map: MapLibre | null, locale: Locale) => new GradientLayer(VIBE, map, locale);
export const densityLayer = (map: MapLibre | null, locale: Locale) => new GradientLayer(DENSITY, map, locale);

/** Grids (same size) as a colored PNG data URL. Colors are computed once per distinct pixel. */
function colorize(grids: Grid[], colorOf: (value: number, extra: number) => Rgba | null): string {
  const [grid, extra] = grids as [Grid, Grid | undefined];
  const palette = new Map<number, Rgba | null>();
  const canvas = document.createElement('canvas');
  canvas.width = grid.width;
  canvas.height = grid.height;
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(grid.width, grid.height);
  for (let i = 0; i < grid.data.length; i++) {
    const value = grid.data[i]!;
    const second = extra ? extra.data[i]! : 0;
    const code = value * 256 + second;
    let color = palette.get(code);
    if (color === undefined) palette.set(code, (color = colorOf(value, second)));
    if (color) image.data.set(color, i * 4);
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}

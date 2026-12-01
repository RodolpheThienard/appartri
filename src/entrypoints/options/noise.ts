/**
 * Traffic noise on the settings map (DATA-05): the noise gradient map shipped with the extension,
 * colored by band and smoothed by the map (linear resampling), with its legend. Loaded only when
 * shown; the choice is remembered.
 */
import type { Map } from 'maplibre-gl';
import { browser } from 'wxt/browser';
import { t, type Locale } from '@/lib/i18n';
import { gridCorners, loadNoiseGrid, NOISE_LEVELS, NOISE_META_PATH, NOISE_PATH, type NoiseGrid } from '@/lib/noise';
import { loadShowNoise, saveShowNoise } from '@/lib/storage';
import { $, el } from './dom';

/** Band colors (RGBA), quiet to loud. */
export const NOISE_COLORS: Record<(typeof NOISE_LEVELS)[number], [number, number, number, number]> = {
  55: [255, 216, 77, 90],
  60: [255, 155, 94, 120],
  65: [255, 107, 107, 145],
  70: [214, 64, 140, 165],
  75: [130, 50, 170, 185],
};

const SOURCE = 'noise';
const LAYER = 'noise-raster';

export class NoiseLayer {
  private show = false;
  private grid: Promise<NoiseGrid | null> | null = null;
  private added = false;

  constructor(
    private map: Map | null,
    private locale: Locale,
  ) {
    const toggle = $<HTMLInputElement>('show-noise');
    toggle.addEventListener('change', () => {
      this.show = toggle.checked;
      void saveShowNoise(this.show);
      void this.refresh();
    });
    void loadShowNoise().then((show) => {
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

  private load(): Promise<NoiseGrid | null> {
    this.grid ??= Promise.all([
      fetch(browser.runtime.getURL(NOISE_PATH)).then((response) => response.arrayBuffer()),
      fetch(browser.runtime.getURL(NOISE_META_PATH)).then((response) => response.json()),
    ])
      .then(([png, meta]) => loadNoiseGrid(new Uint8Array(png), meta))
      .catch(() => {
        this.grid = null;
        return null;
      });
    return this.grid;
  }

  private async refresh(): Promise<void> {
    $('noise-legend').classList.toggle('off', !this.show);
    document.body.dataset.noiseShown = this.show ? 'loading' : '0';
    if (!this.map) return;
    if (!this.show) {
      if (this.added) this.map.setLayoutProperty(LAYER, 'visibility', 'none');
      return;
    }
    const grid = await this.load();
    if (!grid || !this.show) return;
    const map = this.map;
    const add = () => {
      if (!this.added) {
        map.addSource(SOURCE, { type: 'image', url: colorize(grid), coordinates: gridCorners(grid) });
        // Under the stores and the places, over the base map.
        const before = map.getLayer('zones-fill') ? 'zones-fill' : undefined;
        map.addLayer({ id: LAYER, type: 'raster', source: SOURCE, paint: { 'raster-resampling': 'linear', 'raster-opacity': 0.85 } }, before);
        this.added = true;
      }
      map.setLayoutProperty(LAYER, 'visibility', this.show ? 'visible' : 'none');
      document.body.dataset.noiseShown = '1';
    };
    if (map.isStyleLoaded()) add();
    else map.once('load', add);
  }

  private renderLegend(): void {
    const item = (color: string, label: string) => {
      const swatch = el('i');
      swatch.style.setProperty('--c', color);
      return el('span', {}, swatch, label);
    };
    const rgba = ([r, g, b, a]: number[]) => `rgba(${r}, ${g}, ${b}, ${(a! / 255).toFixed(2)})`;
    $('noise-legend').replaceChildren(
      ...NOISE_LEVELS.map((level) =>
        item(rgba(NOISE_COLORS[level]), level === 75 ? `≥ 75 dB` : `${level}–${level + 5} dB`),
      ),
      item('transparent', t(this.locale, 'options.neighborhood.quiet')),
    );
  }
}

/** The noise grid as a colored PNG data URL (transparent where quiet or not mapped). */
function colorize(grid: NoiseGrid): string {
  const canvas = document.createElement('canvas');
  canvas.width = grid.width;
  canvas.height = grid.height;
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(grid.width, grid.height);
  for (let i = 0; i < grid.data.length; i++) {
    const color = NOISE_COLORS[grid.data[i] as keyof typeof NOISE_COLORS];
    if (color) image.data.set(color, i * 4);
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}

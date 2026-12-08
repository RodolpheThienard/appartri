/** Small DOM helpers shared by the settings page modules. */
import { t, type Locale } from '@/lib/i18n';

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { dataset?: Record<string, string> } = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  const { dataset, ...rest } = props;
  Object.assign(node, rest);
  if (dataset) Object.assign(node.dataset, dataset);
  node.append(...children);
  return node;
}

export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Importance select (1 low – 3 high), as for places. */
export function weightSelect(value: 1 | 2 | 3, labels: [string, string, string]): HTMLSelectElement {
  const select = el('select');
  labels.forEach((label, i) => select.append(el('option', { value: String(i + 1), textContent: label, selected: value === i + 1 })));
  return select;
}

/** Shows the "map unavailable" message in place of the map (MapLibre failed to load or start). */
export function showMapError(container: HTMLElement, locale: Locale, error: unknown): void {
  const message = el('p', { className: 'map-error', textContent: t(locale, 'options.mapError'), dataset: { i18n: 'options.mapError' } });
  container.replaceChildren(message);
  document.body.dataset.mapState = 'error';
  document.body.dataset.mapError = String(error);
  console.error(error);
}

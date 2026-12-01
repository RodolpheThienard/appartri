/** Small DOM helpers shared by the settings page modules. */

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

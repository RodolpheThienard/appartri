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

/**
 * Asks a yes / no question in the page, after `anchor` (or floating under the top bar). Not
 * window.confirm: Firefox lets the user block a page's dialogs, and confirm() then answers "no"
 * without showing anything, so the button seems broken.
 */
export function confirmInline(anchor: HTMLElement, message: string, yes: string, no: string, floating = false): Promise<boolean> {
  document.querySelector('.inline-confirm')?.remove();
  return new Promise((resolve) => {
    const yesButton = el('button', { type: 'button', className: 'primary small', textContent: yes, dataset: { answer: 'yes' } });
    const noButton = el('button', { type: 'button', className: 'small', textContent: no, dataset: { answer: 'no' } });
    const box = el('div', { className: floating ? 'inline-confirm floating' : 'inline-confirm' }, el('p', {}, message), el('div', { className: 'inline-confirm-actions' }, yesButton, noButton));
    box.setAttribute('role', 'alertdialog');
    const answer = (value: boolean) => {
      box.remove();
      resolve(value);
    };
    yesButton.addEventListener('click', () => answer(true));
    noButton.addEventListener('click', () => answer(false));
    box.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') answer(false);
    });
    if (floating) document.body.append(box);
    // Under the row of buttons, not inside it (a flex row would stretch the button).
    else (anchor.closest('.row') ?? anchor).insertAdjacentElement('afterend', box);
    yesButton.focus();
  });
}

/**
 * Search box with a results list: debounced queries, previous request aborted,
 * Enter picks the first result, Escape clears. Texts are read through getters so the box
 * follows live language changes.
 */
import type { SearchResult } from '@/lib/search';

export interface SearchBoxOptions {
  id: string;
  placeholder: () => string;
  search: (query: string, signal: AbortSignal) => Promise<SearchResult[]>;
  onPick: (result: SearchResult) => void;
  texts: () => { searching: string; noResult: string; error: string };
  kindLabel: (kind: SearchResult['kind']) => string;
}

const DEBOUNCE_MS = 300;
const MIN_LENGTH = 3;

export class SearchBox {
  private input: HTMLInputElement;
  private list: HTMLUListElement;
  private status: HTMLParagraphElement;
  private results: SearchResult[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private controller: AbortController | undefined;

  constructor(
    container: HTMLElement,
    private options: SearchBoxOptions,
  ) {
    this.input = document.createElement('input');
    this.input.type = 'search';
    this.input.id = options.id;
    this.input.className = 'search-input';
    this.input.autocomplete = 'off';
    this.list = document.createElement('ul');
    this.list.className = 'search-results';
    this.list.setAttribute('role', 'listbox');
    this.status = document.createElement('p');
    this.status.className = 'search-status';
    this.status.hidden = true;
    container.replaceChildren(this.input, this.status, this.list);

    this.input.addEventListener('input', () => this.schedule());
    this.input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && this.results[0]) {
        event.preventDefault();
        this.pick(this.results[0]);
      } else if (event.key === 'Escape') {
        this.clear();
      }
    });
    this.refresh();
  }

  /** Re-applies the texts (after a language change). */
  refresh(): void {
    this.input.placeholder = this.options.placeholder();
    this.input.setAttribute('aria-label', this.options.placeholder());
    this.renderResults();
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.controller?.abort();
    const query = this.input.value.trim();
    if (query.length < MIN_LENGTH) {
      this.results = [];
      this.setStatus(null);
      this.renderResults();
      return;
    }
    this.timer = setTimeout(() => void this.run(query), DEBOUNCE_MS);
  }

  private async run(query: string): Promise<void> {
    const controller = new AbortController();
    this.controller = controller;
    this.setStatus(this.options.texts().searching);
    try {
      const results = await this.options.search(query, controller.signal);
      if (controller.signal.aborted) return;
      this.results = results;
      this.setStatus(results.length === 0 ? this.options.texts().noResult : null);
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error(error);
      this.results = [];
      this.setStatus(this.options.texts().error);
    }
    this.renderResults();
  }

  private setStatus(text: string | null): void {
    this.status.hidden = text === null;
    this.status.textContent = text ?? '';
  }

  private renderResults(): void {
    this.list.replaceChildren(
      ...this.results.map((result) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'search-result';
        const name = document.createElement('span');
        name.className = 'search-result-name';
        name.textContent = result.name;
        const detail = document.createElement('span');
        detail.className = 'search-result-detail';
        detail.textContent = result.detail;
        const kind = document.createElement('span');
        kind.className = `search-result-kind kind-${result.kind}`;
        kind.textContent = this.options.kindLabel(result.kind);
        button.append(kind, name, detail);
        button.addEventListener('click', () => this.pick(result));
        const item = document.createElement('li');
        item.setAttribute('role', 'option');
        item.append(button);
        return item;
      }),
    );
  }

  private pick(result: SearchResult): void {
    this.options.onPick(result);
    this.clear();
  }

  private clear(): void {
    clearTimeout(this.timer);
    this.controller?.abort();
    this.input.value = '';
    this.results = [];
    this.setStatus(null);
    this.renderResults();
  }
}

/**
 * Downloads the city's data pack (lib/data-pack.ts) when it is missing or outdated, with its
 * progress above the settings. The map and the badges need it for shops, stations, transit and
 * the gradient maps; the rest of the page works without it.
 */
import { cityById, type CityId } from '@/lib/cities';
import { installPack, isPackInstalled, packOf, packSize } from '@/lib/data-pack';
import { t, type Locale } from '@/lib/i18n';

type State = { kind: 'idle' } | { kind: 'loading'; done: number; total: number } | { kind: 'failed' };

const megabytes = (bytes: number) => (bytes / 1e6).toFixed(1);

export interface DataStatus {
  setLocale(locale: Locale): void;
}

export function initDataStatus(city: CityId | null, locale: Locale): DataStatus {
  const pack = packOf(city);
  const box = document.getElementById('data-status');
  const text = document.getElementById('data-status-text');
  const bar = document.getElementById('data-status-bar') as HTMLProgressElement | null;
  const retry = document.getElementById('data-status-retry');
  let current = locale;
  let state: State = { kind: 'idle' };

  const render = () => {
    if (!box || !text || !bar || !retry || !city) return;
    box.hidden = state.kind === 'idle';
    document.body.dataset.cityData = state.kind === 'idle' ? 'ready' : state.kind;
    const name = cityById(city).name;
    if (state.kind === 'loading') {
      text.textContent = t(current, 'options.data.loading', { name, size: megabytes(state.total) });
      bar.hidden = false;
      bar.value = state.total > 0 ? state.done / state.total : 0;
    } else if (state.kind === 'failed') {
      text.textContent = t(current, 'options.data.failed', { name });
      bar.hidden = true;
    }
    retry.hidden = state.kind !== 'failed';
    retry.textContent = t(current, 'options.data.retry');
  };

  const run = async () => {
    if (!pack) return;
    if (await isPackInstalled(pack)) {
      render();
      return;
    }
    state = { kind: 'loading', done: 0, total: await packSize(pack) };
    render();
    const complete = await installPack(pack, ({ done, total }) => {
      state = { kind: 'loading', done, total };
      render();
    });
    state = complete ? { kind: 'idle' } : { kind: 'failed' };
    render();
  };
  retry?.addEventListener('click', () => void run());
  void run();

  return {
    setLocale(next) {
      current = next;
      render();
    },
  };
}

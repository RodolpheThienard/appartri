/**
 * City choice: a welcome screen on first run (no city yet), then a selector in the top bar. Each
 * city keeps its own places, areas, criteria and map position (profile.ts `switchCity`); after a
 * switch the page reloads, so every view starts from the new city's settings.
 */
import { CITIES, cityById, type CityId } from '@/lib/cities';
import { t, type Locale } from '@/lib/i18n';
import type { Profile } from '@/lib/profile';
import { saveCity } from '@/lib/storage';
import { el } from './dom';

async function pick(city: CityId): Promise<void> {
  await saveCity(city);
  location.reload();
}

export interface CityChoice {
  setLocale(locale: Locale): void;
}

export function initCity(profile: Profile, locale: Locale): CityChoice {
  const select = document.getElementById('city-select') as HTMLSelectElement | null;
  const welcome = document.getElementById('city-welcome');
  const grid = document.getElementById('welcome-cities');
  let current = locale;
  document.body.dataset.city = profile.city ?? '';

  select?.addEventListener('change', () => {
    const next = CITIES.find((c) => c.id === select.value && c.available);
    if (!next || next.id === profile.city) return;
    if (profile.city && !confirm(t(current, 'options.cityConfirm', { name: next.name, current: cityById(profile.city).name }))) {
      select.value = profile.city;
      return;
    }
    void pick(next.id);
  });

  const render = () => {
    select?.replaceChildren(
      ...(profile.city ? [] : [el('option', { value: '', textContent: t(current, 'options.cityChoose'), disabled: true })]),
      ...CITIES.map((city) =>
        el('option', { value: city.id, disabled: !city.available, textContent: city.available ? city.name : t(current, 'options.citySoon', { name: city.name }) }),
      ),
    );
    if (select) select.value = profile.city ?? '';
    grid?.replaceChildren(
      ...CITIES.map((city) => {
        const button = el(
          'button',
          { type: 'button', className: 'welcome-city', disabled: !city.available, dataset: { city: city.id } },
          el('b', {}, city.name),
          ...(city.available ? [] : [el('span', { className: 'soon' }, t(current, 'options.welcome.soon'))]),
        );
        button.addEventListener('click', () => void pick(city.id));
        return button;
      }),
    );
  };
  render();
  if (welcome) welcome.hidden = profile.city !== null;

  return {
    setLocale(next) {
      current = next;
      render();
    },
  };
}

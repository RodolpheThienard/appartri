/**
 * Collapsible sections of the settings sidebar, with a menu to open / close them.
 *
 * Every `<section data-section="name" data-title-key="…">` with a `.section-toggle` header and a
 * `.section-body` takes part automatically: adding a section to the HTML is enough for it to
 * get its menu entry. Closed sections are remembered (extension storage, kept across versions).
 */
import { t, type Locale, type MessageKey } from '@/lib/i18n';
import { loadCollapsedSections, saveCollapsedSections } from '@/lib/storage';

interface Section {
  name: string;
  element: HTMLElement;
  toggle: HTMLButtonElement;
  body: HTMLElement;
  chip: HTMLButtonElement;
}

export async function initSections(getLocale: () => Locale): Promise<void> {
  const menu = document.getElementById('section-menu');
  if (!menu) return;
  const collapsed = new Set(await loadCollapsedSections());

  const sections: Section[] = [...document.querySelectorAll<HTMLElement>('[data-section]')].flatMap((element) => {
    const name = element.dataset.section!;
    const toggle = element.querySelector<HTMLButtonElement>('.section-toggle');
    const body = element.querySelector<HTMLElement>('.section-body');
    if (!toggle || !body) return [];

    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `menu-chip chip-${name}`;
    chip.dataset.section = name;
    chip.setAttribute('aria-controls', body.id);
    const label = document.createElement('span');
    const titleKey = element.dataset.titleKey as MessageKey | undefined;
    if (titleKey) {
      // data-i18n: the label follows later language changes (translatePage).
      label.dataset.i18n = titleKey;
      label.textContent = t(getLocale(), titleKey);
    }
    chip.append(label);
    return [{ name, element, toggle, body, chip }];
  });
  menu.replaceChildren(...sections.map((section) => section.chip));

  const setOpen = (section: Section, open: boolean) => {
    section.toggle.setAttribute('aria-expanded', String(open));
    section.chip.setAttribute('aria-pressed', String(open));
    section.body.hidden = !open;
    section.element.classList.toggle('collapsed', !open);
    if (open) collapsed.delete(section.name);
    else collapsed.add(section.name);
  };

  for (const section of sections) {
    setOpen(section, !collapsed.has(section.name));
    section.toggle.addEventListener('click', () => {
      setOpen(section, section.body.hidden);
      void saveCollapsedSections([...collapsed]);
    });
    section.chip.addEventListener('click', () => {
      const open = section.body.hidden;
      setOpen(section, open);
      void saveCollapsedSections([...collapsed]);
      if (open) section.element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
}

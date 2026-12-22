import type { Kit } from './kit';

/** Tabs, folded parts and choices: all of it is in the page, which only shows one thing at a time. */
export function tabs({ on, setOpen, whenNew, whenLaidOut, shown }: Kit): void {
  const TAB = '[role=tab]';
  const RADIO = '[role=group] > [role=radio]';
  const controlled = (button: Element): HTMLElement | null =>
    document.getElementById(button.getAttribute('aria-controls') ?? '');

  /** Brings the grey field behind the tabs to the one that is open. */
  const mark = (list: Element, glides: boolean): void => {
    const [tab, field] = [list.querySelector<HTMLElement>('[aria-selected=true]'), list.lastElementChild];
    if (!tab || !(field instanceof HTMLElement) || field.matches(TAB)) return;
    const left = `${tab.offsetLeft + 12}px`;
    if (field.style.left === left && field.style.width === `${tab.offsetWidth - 24}px`) return;
    Object.assign(field.style, {
      left,
      width: `${tab.offsetWidth - 24}px`,
      height: `${tab.offsetHeight}px`,
      transitionDuration: glides ? '280ms' : '0ms'
    });
  };

  const openTab = (tab: HTMLElement): void => {
    const list = tab.closest('[role=tablist]')!;
    for (const other of list.querySelectorAll<HTMLElement>(TAB)) {
      const isOpen = other === tab;
      other.ariaSelected = String(isOpen);
      other.tabIndex = isOpen ? 0 : -1;
      const panel = controlled(other);
      if (panel) panel.hidden = !isOpen;
      for (const element of [other, panel])
        element?.setAttribute('data-state', isOpen ? 'active' : 'inactive');
    }
    mark(list, true);
    tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    shown();
  };
  on('click', TAB, openTab);

  const choose = (button: HTMLElement): void => {
    for (const other of button.parentElement!.querySelectorAll<HTMLElement>(RADIO)) {
      const isChosen = other === button;
      other.ariaChecked = String(isChosen);
      other.dataset.state = isChosen ? 'on' : 'off';
      other.tabIndex = isChosen ? 0 : -1;
    }
  };
  on('click', RADIO, (button) => {
    choose(button);
    const place = [...button.parentElement!.children].indexOf(button);
    const chart = button.closest('[id$="-chart"]')?.querySelector<HTMLElement>('[data-from]');
    if (chart) {
      // What the colours stand for is the same in all charts of a list.
      for (const other of document.querySelectorAll<HTMLElement>(`[data-from="${chart.dataset.from}"]`)) {
        other.dataset.colors = place ? 'agent' : 'model';
        const choice = other.closest('[id$="-chart"]')!.querySelectorAll<HTMLElement>(RADIO)[place];
        if (choice) choose(choice);
      }
    } else if (button.parentElement!.ariaLabel === 'Effort level') {
      document.querySelectorAll<HTMLElement>('[data-aa-option]').forEach((option, i) => {
        option.hidden = i !== place;
      });
      shown();
    }
  });

  // One of them is reached with the Tab key, the others with the arrows from there.
  on('keydown', `${TAB}, ${RADIO}`, (button, event) => {
    const all = [...button.parentElement!.querySelectorAll<HTMLElement>(button.matches(TAB) ? TAB : RADIO)];
    const at = all.indexOf(button);
    const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const other = all[(next + all.length) % all.length];
    other.focus();
    if (other.matches(TAB)) openTab(other);
  });

  on('click', 'button[data-orientation=vertical][aria-controls]', (button) => {
    const region = controlled(button);
    if (!region) return;
    const fold = (one: Element, part: Element, open: boolean): void =>
      setOpen(one, open, one.closest('h3'), part, part.parentElement);
    const opens = button.ariaExpanded !== 'true';
    const others = opens ? button.closest('[data-aa-single]')?.querySelectorAll('[role=region]') : undefined;
    for (const other of others ?? []) {
      const title = document.getElementById(other.getAttribute('aria-labelledby') ?? '');
      if (title) fold(title, other, false);
    }
    fold(button, region, opens);
  });

  whenLaidOut(() => document.querySelectorAll('[role=tablist]').forEach((list) => mark(list, false)));
  whenNew(() => {
    for (const button of document.querySelectorAll<HTMLElement>(
      `${TAB}[aria-selected=true], ${RADIO}[aria-checked=true]`
    ))
      button.tabIndex = 0;
  });
}

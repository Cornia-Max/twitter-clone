import type { Places } from '../places';
import type { Kit } from './kit';

/** Moving around: the four categories of the home page, its sections, back to the top, the page in other languages. */
export function places(kit: Kit, { categories, languages }: Places): void {
  const { escape, icon, on, popover, whenLaidOut, shown } = kit;
  const HEADER = 72;

  /* The categories stand next to each other, and shrink to one button as soon as the page has moved under them. */

  const PILL = '.sticky.z-40 .rounded-full > button';
  const barOf = (): HTMLElement | null =>
    document.querySelector<HTMLElement>('.sticky.z-40:has(.rounded-full)');
  const pillsOf = (bar: Element): HTMLElement[] => [
    ...bar.querySelectorAll<HTMLElement>('.rounded-full > button')
  ];
  const chosen = (bar: Element): number =>
    pillsOf(bar).findIndex(({ ariaCurrent }) => ariaCurrent === 'true');
  const isPast = (bar: Element): boolean =>
    (bar.previousElementSibling?.getBoundingClientRect().bottom ?? HEADER) < HEADER;

  /** The black shape is a copy of the whole row in white on black, of which only one name is let through. */
  const cut = (bar: Element, place: number, glides: boolean): void => {
    const pills = pillsOf(bar);
    const row = pills[0].parentElement!;
    const pill = pills[place];
    let copy = row.querySelector<HTMLElement>(':scope > [inert]');
    if (!copy) {
      copy = document.createElement('div');
      copy.inert = true;
      copy.className = 'pointer-events-none absolute inset-0 flex bg-black p-1 text-white';
      for (const { className, textContent } of pills) {
        const name = document.createElement('span');
        name.className = className.replace('bg-black text-white', '').replace('text-neutral-600', '');
        name.textContent = textContent;
        copy.append(name);
      }
      row.append(copy);
      for (const one of pills)
        one.className = one.className.replace('bg-black text-white', 'text-neutral-600');
    }
    const right = row.offsetWidth - pill.offsetLeft - pill.offsetWidth;
    const shape = `inset(4px ${right}px 4px ${pill.offsetLeft}px round 9999px)`;
    if (copy.style.clipPath === shape) return;
    copy.style.transition = glides ? 'clip-path .2s ease-out' : 'none';
    copy.style.clipPath = shape;
  };
  const show = (bar: HTMLElement, place: number): void => {
    pillsOf(bar).forEach((pill, i) => {
      pill.ariaCurrent = i === place ? 'true' : null;
    });
    const panels = [...bar.parentElement!.querySelectorAll<HTMLElement>('[data-aa-category]')];
    panels.forEach((panel, i) => {
      panel.hidden = i !== place;
    });
    panels[place]?.animate(
      { opacity: [0, 1] },
      { duration: 180, delay: 80, easing: 'ease-out', fill: 'backwards' }
    );
    shown();
  };
  const shrink = (): void => {
    const bar = barOf();
    if (!bar) return;
    const row = bar.querySelector<HTMLElement>('.rounded-full:has(> button)')!;
    let button = bar.querySelector<HTMLElement>('[data-aa-categories]');
    const past = isPast(bar);
    if (past && !button) {
      row.insertAdjacentHTML(
        'afterend',
        '<button type="button" data-aa-categories aria-haspopup="dialog" aria-expanded="false" class="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-brand-purple-dark px-4 py-2 text-sm font-medium text-white shadow-sm transition-[filter] duration-150 ease-out hover:brightness-110 active:brightness-90"></button>'
      );
      button = bar.querySelector<HTMLElement>('[data-aa-categories]')!;
    }
    const place = chosen(bar);
    if (button && button.dataset.aaCategories !== String(place)) {
      button.dataset.aaCategories = String(place);
      button.innerHTML = `${categories[place] ?? ''}${escape(pillsOf(bar)[place].textContent)}${icon('chevron-down', 'h-4 w-4 shrink-0')}`;
    }
    row.hidden = past;
    if (button) button.hidden = !past;
    if (!past) cut(bar, place, false);
  };
  on('click', PILL, (pill) => {
    const bar = barOf()!;
    const place = pillsOf(bar).indexOf(pill);
    cut(bar, place, true);
    show(bar, place);
  });
  on('pointerover', PILL, (pill) => cut(barOf()!, pillsOf(barOf()!).indexOf(pill), true));
  on('pointerout', '.sticky.z-40 .rounded-full:has(> button)', (row, event) => {
    if (!row.contains(event.relatedTarget as Node)) cut(barOf()!, chosen(barOf()!), true);
  });
  on('click', '[data-aa-categories]', (button) =>
    popover(button, 'min-w-[12rem] rounded-lg border bg-background p-2 shadow-md', (box) => {
      const bar = barOf()!;
      box.innerHTML = pillsOf(bar)
        .map(({ textContent, ariaCurrent }, i) => {
          const isChosen = ariaCurrent === 'true';
          return `<button type="button" data-aa-place="${i}" class="flex w-full items-center gap-2 rounded p-2 text-sm leading-none transition-colors hover:bg-neutral-100 ${isChosen ? 'font-medium' : 'text-neutral-500'}"${isChosen ? ' aria-current="true"' : ''}>${categories[i] ?? ''}<span class="flex-1 text-left">${escape(textContent)}</span>${isChosen ? '<span class="h-2 w-2 shrink-0 rounded-full bg-brand-purple"></span>' : ''}</button>`;
        })
        .join('');
    })
  );
  on('click', '[data-aa-place]', (line) => {
    const bar = barOf()!;
    const place = Number(line.dataset.aaPlace);
    line.closest<HTMLElement>('[popover]')!.hidePopover();
    if (place === chosen(bar)) return;
    scrollBy({
      top: bar.previousElementSibling!.getBoundingClientRect().top - HEADER + 2,
      behavior: 'instant'
    });
    show(bar, place);
    shrink();
  });

  /* The list of sections at the side names the last one whose heading came into the upper part of the window. */

  const follow = (): void => {
    const links = [...document.querySelectorAll<HTMLElement>('.sticky > nav > a[href^="#"]')];
    const next = links.find((link) => {
      const start = document.querySelector(`${link.getAttribute('href')} .h-px`);
      const top = start?.getBoundingClientRect().top ?? 0;
      return top > 95 && top < innerHeight * 0.3;
    });
    if (!next || next.ariaCurrent) return;
    for (const link of links) {
      const [square, name] = link.children;
      link.ariaCurrent = link === next ? 'location' : null;
      square.classList.toggle('bg-black', link === next);
      square.classList.toggle('bg-neutral-500', link !== next);
      name.classList.toggle('opacity-50', link !== next);
    }
  };

  const TO_TOP = 'button[aria-label="Back to top"]';
  const rise = (): void => {
    const button = document.querySelector(TO_TOP);
    for (const name of ['translate-y-4', 'opacity-0', 'pointer-events-none'])
      button?.classList.toggle(name, scrollY <= 400);
  };
  on('click', TO_TOP, () => scrollTo({ top: 0, behavior: 'smooth' }));

  const moved = (): void => {
    shrink();
    follow();
    rise();
  };
  whenLaidOut(moved);
  addEventListener('scroll', moved, { passive: true });

  on('click', 'footer [role=combobox]', (button) =>
    popover(
      button,
      'min-w-[8rem] rounded-md border bg-popover p-1 text-popover-foreground shadow-md',
      (box) => {
        box.innerHTML = languages
          .map(
            ({ name, href, isChosen }) =>
              `<a class="relative flex w-full select-none items-center rounded-sm py-1.5 pl-2 pr-8 text-sm outline-none hover:bg-accent focus:bg-accent" href="${escape(href)}">${escape(name)}${isChosen ? `<span class="absolute right-2">${icon('check', 'h-4 w-4')}</span>` : ''}</a>`
          )
          .join('');
      },
      'right'
    )
  );
}

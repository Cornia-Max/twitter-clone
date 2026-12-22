import type { Icon } from '../icons';

/*
 * The functions in this folder run in the page. Each is sent there as its own text, so it knows nothing but what it is
 * given; what they share is made here and given to all of them.
 *
 * Everybody listens on the document and keeps what is going on in the page itself: when its owners change the page, a
 * fresh copy of all its elements takes the place of the old ones.
 */
export type Kit = ReturnType<typeof makeKit>;

export function makeKit(icons: Record<string, string>, page: string) {
  const escape = (text: string): string => text.replace(/[&<>"]/g, (letter) => `&#${letter.charCodeAt(0)};`);

  const icon = (name: Icon, look: string): string =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="${look}" aria-hidden="true">${icons[name]}</svg>`;
  /** The icon of that name, or the logo at that address. */
  const picture = (name: string | undefined, look: string): string => {
    if (!name) return '';
    if (name in icons) return icon(name as Icon, look);
    return `<img src="${escape(new URL(name, page).href)}" alt="" class="${look} rounded-sm object-contain">`;
  };

  /** Which picture the logo of an element is, however its address is written. */
  const logoOf = (element: Element): string => {
    const src = [...element.querySelectorAll('img')].at(-1)?.src;
    if (!src) return '';
    const { pathname, searchParams } = new URL(src);
    return searchParams.get('url') ?? pathname;
  };

  /** 'Claude Opus 6 (max)' → 'claude-opus-6-max' */
  const slug = (name: string): string =>
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

  /** Whether every word typed is in the text. */
  const has = (text: string, typed: string): boolean => {
    const plain = text.toLowerCase();
    return typed
      .toLowerCase()
      .split(/\s+/)
      .every((word) => plain.includes(word));
  };

  const on = <Kind extends keyof DocumentEventMap>(
    kind: Kind,
    selector: string,
    act: (found: HTMLElement, event: DocumentEventMap[Kind]) => void
  ): void =>
    document.addEventListener(kind, (event) => {
      const found = event.target instanceof Element && event.target.closest<HTMLElement>(selector);
      if (found) act(found, event);
    });

  /*
   * The changes that its owners have made to the page are laid over it by the script after this one: as soon as the page
   * is there, and when a message brings others. Whoever listens before that script does hears of them before they are
   * made, and whoever starts to listen when the page is there, once they are.
   */
  const onMessage = (act: () => void): void =>
    addEventListener('message', ({ source, data }) => {
      if (source === parent && (data as { type?: string } | null)?.type === 'mirror:edit') act();
    });
  /** The time to put back what was only sorted or chosen in the page. */
  const whenChanges = onMessage;
  /** Once the page is there, and again whenever its owners have changed it. */
  const whenNew = (act: () => void): void =>
    document.addEventListener('DOMContentLoaded', () => {
      addEventListener('DOMContentLoaded', act);
      onMessage(act);
    });

  // A box that is open belongs to a button that may be gone.
  whenNew(() => document.querySelectorAll('#aa-layer > .aa-popover').forEach((box) => box.remove()));

  /** The same for what depends on sizes: those also change with the styles, the typeface and the window. */
  const whenLaidOut = (act: () => void): void => {
    whenNew(act);
    for (const kind of ['load', 'resize', 'aa:shown']) addEventListener(kind, act);
    document.fonts?.addEventListener('loadingdone', act);
  };
  /** Something that was hidden is visible now. */
  const shown = (): boolean => dispatchEvent(new Event('aa:shown'));

  /** Marks a button, and whatever else of the page shows it, as open or closed. */
  const setOpen = (button: Element, open: boolean, ...others: (Element | null)[]): void => {
    button.setAttribute('aria-expanded', String(open));
    for (const element of [button, ...others]) element?.setAttribute('data-state', open ? 'open' : 'closed');
  };

  /** Puts the tick into a box to tick, or takes it out. */
  const check = (box: HTMLElement, isOn: boolean): void => {
    box.ariaChecked = String(isOn);
    box.dataset.state = isOn ? 'checked' : 'unchecked';
    box.innerHTML = isOn
      ? `<span class="flex items-center justify-center text-current">${icon('check', 'h-3 w-3')}</span>`
      : '';
  };

  /** Moves what was added to a list with the newest on top to where its date belongs. */
  const placeByDate = (list: Element, date: string): void => {
    const time = (item: Element): number => Date.parse(`${item.querySelector(date)?.textContent} UTC`);
    for (const added of list.querySelectorAll(':scope > [data-mw]')) {
      const own = time(added);
      if (!own) continue;
      const next = [...list.children].find((item) => item !== added && time(item) <= own);
      list.insertBefore(added, next ?? null);
    }
  };

  /** What floats above the page, outside the part of it that its owners can change. */
  const layer = (): Element => {
    const known = document.getElementById('aa-layer');
    if (known) return known;
    const made = document.createElement('div');
    made.id = 'aa-layer';
    made.className = document.body.className;
    document.documentElement.append(made);
    return made;
  };

  /**
   * The box a button opens. The browser takes care of closing it, by a press outside or the Escape key; `fill` is asked
   * for its content every time it opens.
   */
  const popover = (
    button: HTMLElement,
    look: string,
    fill: (box: HTMLElement) => void,
    side: 'left' | 'right' = 'left'
  ): void => {
    if (!(button instanceof HTMLButtonElement) || button.popoverTargetElement) return;
    const box = document.createElement('div');
    box.id = button.getAttribute('aria-controls') ?? '';
    box.popover = 'auto';
    box.className = `aa-popover ${look}`;
    const place = (): void => {
      const from = button.getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height } = box;
      // The header stays where it is while the page moves; everything else moves along with it.
      const stays = !!button.closest('.sticky');
      const left = side === 'left' ? from.left : from.right - width;
      const [below, above] = [from.bottom + 4, from.top - 4 - height];
      const top = below + height > innerHeight && above > 0 ? above : below;
      Object.assign(box.style, {
        position: stays ? 'fixed' : 'absolute',
        left: `${Math.max(8, Math.min(left, innerWidth - width - 8)) + (stays ? 0 : scrollX)}px`,
        top: `${top + (stays ? 0 : scrollY)}px`,
        visibility: 'visible'
      });
    };
    box.addEventListener('beforetoggle', ({ newState }) => {
      const opens = newState === 'open';
      setOpen(button, opens);
      box.style.visibility = opens ? 'hidden' : '';
      if (opens) fill(box);
    });
    box.addEventListener('toggle', ({ newState }) => {
      if (newState !== 'open') return;
      place();
      box.querySelector<HTMLElement>('[data-focus]')?.focus({ preventScroll: true });
    });
    layer().append(box);
    button.popoverTargetElement = box;
  };

  /** A few words above an element, as long as the mouse or the keyboard is on it. `wordsOf` gives them as HTML. */
  const tip = (
    selector: string,
    wordsOf: (found: HTMLElement) => string | undefined,
    look = 'max-w-xs rounded-md px-3 py-1.5 text-xs'
  ): ((found: HTMLElement) => void) => {
    let box: HTMLElement | undefined;
    const hide = (): void => box?.remove();
    const show = (found: HTMLElement): void => {
      hide();
      const words = wordsOf(found);
      if (!words) return;
      box = document.createElement('div');
      box.role = 'tooltip';
      box.className = `aa-tip bg-foreground text-background ${look}`;
      box.innerHTML = words;
      layer().append(box);
      const from = found.getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height } = box;
      const left = from.left + (from.width - width) / 2;
      box.style.left = `${Math.max(8, Math.min(left, innerWidth - width - 8))}px`;
      box.style.top = `${from.top > height + 4 ? from.top - height - 4 : from.bottom + 4}px`;
    };
    on('pointerover', selector, (found, { relatedTarget, pointerType }) => {
      if (pointerType === 'mouse' && !found.contains(relatedTarget as Node)) show(found);
    });
    on('pointerout', selector, (found, { relatedTarget }) => {
      if (!found.contains(relatedTarget as Node)) hide();
    });
    on('focusin', selector, (found) => found.matches(':focus-visible') && show(found));
    on('focusout', selector, hide);
    addEventListener('scroll', hide, { passive: true });
    return show;
  };

  /**
   * Lets the arrow keys go through the lines of a list while the typing goes on in a field, and Enter press the one that
   * is marked. Gives a function that marks the first of them.
   */
  const walk = (box: HTMLElement, list: Element): (() => void) => {
    const lines = (): HTMLElement[] => [...list.querySelectorAll<HTMLElement>('[role=option]')];
    const mark = (line: HTMLElement | undefined): void => {
      for (const other of lines()) other.ariaSelected = String(other === line);
    };
    list.addEventListener('pointermove', ({ target }) => {
      const line = target instanceof Element && target.closest<HTMLElement>('[role=option]');
      if (line && line.ariaSelected !== 'true') mark(line);
    });
    box.addEventListener('keydown', (event) => {
      const all = lines();
      const at = all.findIndex((line) => line.ariaSelected === 'true');
      if (event.key === 'Enter' && event.target instanceof HTMLInputElement) all[at]?.click();
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      const next = all[(at + (event.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length];
      mark(next);
      next?.scrollIntoView({ block: 'nearest' });
    });
    return () => mark(lines()[0]);
  };

  /** Fills a box with a search field and the lines `linesOf` gives for what is typed in it. */
  const finder = (
    box: HTMLElement,
    words: { search: string; none: string },
    linesOf: (typed: string) => string,
    foot = ''
  ): (() => void) => {
    box.innerHTML = `<div class="border-b p-2"><div class="relative">${icon('search', 'pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2')}<input data-focus autocomplete="off" spellcheck="false" aria-label="${escape(words.search)}" placeholder="${escape(words.search)}" class="h-8 w-full rounded border-none bg-brand-blue-light pl-8 pr-2 text-xs outline-none focus:ring-0"></div></div><div role="listbox" class="light-scrollbar max-h-[300px] overflow-y-auto p-2"></div>${foot}`;
    const [field, list] = [box.querySelector('input')!, box.querySelector('[role=listbox]')!];
    const first = walk(box, list);
    // A press on a line leaves the typing where it was.
    box.addEventListener('mousedown', (event) => {
      if (event.target instanceof Element && event.target.closest('[role=option], button'))
        event.preventDefault();
    });
    const show = (): void => {
      list.innerHTML =
        linesOf(field.value.trim()) || `<p class="py-6 text-center text-sm">${escape(words.none)}</p>`;
    };
    field.addEventListener('input', () => {
      show();
      list.scrollTop = 0;
      first();
    });
    show();
    first();
    return show;
  };

  /** A box in front of everything, gone for good when it is closed. */
  const dialog = (look: string, html: string): HTMLDialogElement => {
    const box = document.createElement('dialog');
    box.className = `aa-dialog ${look}`;
    box.innerHTML = html;
    box.addEventListener('click', ({ target }) => {
      if (target === box || (target instanceof Element && target.closest('[data-close]'))) box.close();
    });
    box.addEventListener('close', () => box.remove());
    layer().append(box);
    box.showModal();
    box.querySelector<HTMLElement>('[data-focus]')?.focus();
    return box;
  };

  return {
    page,
    escape,
    icon,
    picture,
    logoOf,
    slug,
    has,
    on,
    whenChanges,
    whenNew,
    whenLaidOut,
    shown,
    setOpen,
    check,
    placeByDate,
    layer,
    popover,
    tip,
    walk,
    finder,
    dialog
  };
}

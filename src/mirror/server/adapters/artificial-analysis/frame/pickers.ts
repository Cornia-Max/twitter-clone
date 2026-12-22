import type { List, Lists, Listed } from '../lists';
import type { Fit } from './fit';
import type { Kit } from './kit';

/** The choice of what the charts show: models, benchmarks, and the switches beside them. */
export function pickers(
  { escape, icon, picture, has, on, whenChanges, whenNew, popover, finder }: Kit,
  fits: Fit,
  lists: Lists
): void {
  const { fit, isOf, shownIn } = fits;
  const all = <Found extends HTMLElement>(root: ParentNode, selector: string): Found[] => [
    ...root.querySelectorAll<Found>(selector)
  ];
  const cardOf = (element: Element): Element => element.closest('[id$="-chart"]')!;
  const fromOf = (element: Element): string =>
    cardOf(element).querySelector<HTMLElement>('[data-from]')?.dataset.from ?? '';
  const chartsOf = (from: string): HTMLElement[] => all(document, `[data-from="${from}"]`);
  /** Buttons that belong to the charts of a list, in every card that has one of them. */
  const buttonsOf = (from: string, selector: string): HTMLElement[] =>
    [...new Set(chartsOf(from).map(cardOf))].flatMap((card) => all(card, selector));

  /** One line of a list to choose from. */
  interface Choice {
    key: string;
    name: string;
    logo?: string;
    isOn: boolean;
    /** Whether it is on to begin with. */
    isUsual: boolean;
    /** Not from the real site. */
    isSim?: boolean;
  }
  /** Fills the box under a button with everything there is to choose from. */
  const offer = (
    box: HTMLElement,
    choices: Choice[],
    choose: (keys: Set<string>) => void,
    extra?: { label: string; keys: Set<string> }
  ): void => {
    const chosen = new Set(choices.filter(({ isOn }) => isOn).map(({ key }) => key));
    // Those that are on come first; a line keeps its place while the box is open.
    const lines = choices.toSorted((a, b) => Number(b.isOn) - Number(a.isOn));
    const line = ({ key, name, logo, isSim }: Choice): string => {
      const [, main, more = ''] = /^(.+?)( \(.+)?$/.exec(name)!;
      const isOn = chosen.has(key);
      return `<div role="option" data-key="${escape(key)}" class="flex cursor-pointer items-baseline gap-2 rounded px-2 py-1 text-sm ${isOn ? 'font-medium' : ''}">${picture(logo, 'mt-0.5 h-4 w-4 shrink-0 self-start')}<span class="flex-1">${escape(main)}<span class="font-normal text-neutral-500">${escape(more)}</span>${isSim ? '<span class="aa-sim"></span>' : ''}</span>${isOn ? '<span class="ml-auto h-2 w-2 shrink-0 rounded-full bg-brand-purple"></span>' : ''}</div>`;
    };
    const act = (name: string, label: string, sign: string, look = 'w-full'): string =>
      `<button type="button" data-act="${name}" class="inline-flex h-8 cursor-pointer items-center justify-between gap-2 rounded-md bg-neutral-50 p-2 text-left text-xs leading-tight hover:bg-neutral-100 ${look}"><span>${escape(label)}</span>${sign}</button>`;
    const signs = (['list-x', 'list-checks', 'list-restart', 'list-plus'] as const).map((name) =>
      icon(name, 'h-4 w-4 shrink-0')
    );
    const foot = `<div class="shrink-0 border-t p-2"><div class="space-y-1"><div class="flex gap-1">${act('none', 'Clear', signs[0], 'flex-1')}${act('all', 'Select all', signs[1], 'flex-1')}</div>${act('usual', 'Reset (to default)', signs[2])}${extra ? act('extra', extra.label, signs[3]) : ''}</div></div>`;
    const show = finder(
      box,
      { search: 'Search...', none: 'No matches found' },
      (typed) =>
        lines
          .filter(({ name }) => has(name, typed))
          .map(line)
          .join(''),
      foot
    );
    const take = (keys: Iterable<string>): void => {
      chosen.clear();
      for (const key of keys) chosen.add(key);
    };
    box.onclick = ({ target }) => {
      if (!(target instanceof Element)) return;
      const key = target.closest<HTMLElement>('[role=option]')?.dataset.key;
      const what = target.closest<HTMLElement>('[data-act]')?.dataset.act;
      if (key !== undefined)
        take(chosen.has(key) ? [...chosen].filter((one) => one !== key) : [...chosen, key]);
      else if (what === 'none') take([]);
      else if (what === 'all') take(choices.map((choice) => choice.key));
      else if (what === 'usual') take(choices.filter(({ isUsual }) => isUsual).map((choice) => choice.key));
      else if (extra && what === 'extra') take(extra.keys);
      else return;
      choose(new Set(chosen));
      show();
    };
  };

  /* Models. */

  /** What is chosen from each list, as long as that is not what its charts started with. */
  const chosen = new Map<string, Set<string>>();
  const switched = new Set<string>();

  const listed = (from: string): List => (lists as Record<string, List>)[from] ?? { labs: [], models: [] };
  const isThere = ([, , , , isExtra]: Listed, from: string): boolean => !isExtra || switched.has(from);
  /** The models of a list, and those that were added to its charts since the page was made. */
  const modelsOf = (from: string): Choice[] => {
    const { labs, models } = listed(from);
    const lines = models
      .filter((one) => isThere(one, from))
      .map(([key, name, lab, isUsual]): Omit<Choice, 'isOn'> => ({
        key,
        name,
        logo: labs[lab][1],
        isUsual: !!isUsual
      }));
    const names = new Set(models.map(([model]) => model));
    // A point has no logo, so the others are looked at first.
    for (const kind of ['.aa-bar', '.aa-rank', '.aa-point'])
      for (const item of all(document, `[data-from="${from}"] ${kind}`)) {
        const key = item.dataset.model!;
        if (names.has(key)) continue;
        names.add(key);
        const name = item.querySelector(':scope > :is(a, em, span)')?.textContent ?? '';
        const logo = item.querySelector('img')?.src;
        lines.unshift({ key, name, logo, isUsual: true, isSim: 'aaSim' in item.dataset });
      }
    const now = chosen.get(from);
    return lines.map((line) => ({ ...line, isOn: now ? now.has(line.key) : line.isUsual }));
  };

  const PICKER = 'button[role=combobox]';
  const COUNT = /^\d+ of (\d+) (.+)$/;
  const showModels = (from: string, keys: Set<string>): void => {
    chosen.set(from, keys);
    for (const chart of chartsOf(from)) {
      for (const item of all(chart, '[data-model]'))
        item.toggleAttribute('hidden', !keys.has(item.dataset.model!));
      fit(chart);
      const shown = shownIn(chart);
      for (const entry of all(cardOf(chart), 'button[data-aa-of]')) {
        const isAbout = shown.map((item) => isOf(entry, item));
        entry.hidden = isAbout.length > 0 && isAbout.every((is) => is === false);
      }
      const missing = cardOf(chart).querySelector('[data-aa-missing]');
      if (missing) {
        const less = keys.size - shown.length;
        missing.toggleAttribute('hidden', !less);
        missing.textContent = missing
          .textContent!.replace(/\d+ of \d+/, `${shown.length} of ${keys.size}`)
          .replace(/\d+ models?\.$/, `${less} model${less === 1 ? '' : 's'}.`);
      }
    }
    count(from, keys.size);
  };
  /** Writes on the buttons of a list how many of its models are shown. */
  const count = (from: string, shown: number): void => {
    const there = modelsOf(from);
    const added = there.length - listed(from).models.filter((one) => isThere(one, from)).length;
    for (const button of buttonsOf(from, PICKER)) {
      const text = button.firstElementChild!;
      const [, total, noun] = COUNT.exec(text.textContent!) ?? [];
      if (noun !== 'models') continue;
      button.dataset.aaTotal ??= total;
      const most = Math.max(Number(button.dataset.aaTotal) + added, there.length);
      text.textContent = `${shown} of ${most} models`;
    }
  };

  // The page is changed as it came, not as somebody has arranged it for himself.
  whenChanges(() => {
    for (const from of [...chosen.keys()]) {
      if (switched.has(from)) turn(from, false);
      showModels(from, new Set(modelsOf(from).flatMap(({ key, isUsual }) => (isUsual ? key : []))));
    }
  });
  whenNew(() => {
    chosen.clear();
    switched.clear();
    for (const from of Object.keys(lists)) {
      const shown = modelsOf(from).filter(({ isOn }) => isOn).length;
      if (shown > listed(from).models.filter(([, , , isUsual, isExtra]) => isUsual && !isExtra).length)
        count(from, shown);
    }
  });

  /* Benchmarks. */

  const CELL = '[data-aa-cell]';
  const nameOf = (cell: Element): string => cell.querySelector('a')?.textContent?.trim() ?? '';
  /** Shows the benchmarks that are chosen and about the subject that is pressed. */
  const sift = (card: Element): void => {
    const subject = card.querySelector('[data-aa-subject][aria-pressed=true]')?.textContent;
    const cells = all(card, CELL);
    for (const cell of cells)
      cell.hidden =
        'aaOff' in cell.dataset || (!!subject && !cell.dataset.aaCell!.split('|').includes(subject));
    const none = card.querySelector('[data-aa-none]');
    const isEmpty = !!subject && cells.every((cell) => cell.hidden);
    if (!isEmpty) none?.remove();
    else if (!none)
      cells[0].parentElement!.insertAdjacentHTML(
        'beforebegin',
        '<p data-aa-none class="text-sm text-neutral-500">No selected evaluations match this category.</p>'
      );
    const text = all(card, PICKER)
      .map((button) => button.firstElementChild!)
      .find(({ textContent }) => COUNT.exec(textContent!)?.[2] === 'evaluations');
    const shown = cells.filter((cell) => !('aaOff' in cell.dataset)).length;
    if (text) text.textContent = text.textContent!.replace(/^\d+/, String(shown));
  };
  const showCells = (card: Element, names: Set<string>): void => {
    for (const cell of all(card, CELL)) cell.toggleAttribute('data-aa-off', !names.has(nameOf(cell)));
    sift(card);
  };

  on('click', '[data-aa-subject]', (chip) => {
    const isOn = chip.ariaPressed !== 'true';
    for (const other of all(chip.parentElement!, '[data-aa-subject]')) {
      const isPressed = other === chip && isOn;
      other.ariaPressed = String(isPressed);
      for (const look of ['bg-foreground', 'text-background', 'border-foreground'])
        other.classList.toggle(look, isPressed);
      for (const look of ['bg-white', 'border-neutral-200', 'hover:bg-neutral-100'])
        other.classList.toggle(look, !isPressed);
    }
    sift(cardOf(chip));
  });

  on('click', `[id$="-chart"] ${PICKER}`, (button) => {
    const card = cardOf(button);
    popover(
      button,
      'overflow-hidden rounded-lg border bg-popover p-0 text-popover-foreground',
      (box) => {
        box.style.width = `min(${Math.max(button.offsetWidth, 288)}px, 100vw - 2rem)`;
        const noun = COUNT.exec(button.firstElementChild!.textContent!)?.[2];
        if (noun !== 'evaluations') {
          const from = fromOf(button);
          return offer(box, modelsOf(from), (keys) => showModels(from, keys));
        }
        const cells = all(card, CELL);
        const choices = cells.map((cell) => ({
          key: nameOf(cell),
          name: nameOf(cell),
          isOn: !('aaOff' in cell.dataset),
          isUsual: true
        }));
        const index = cells.filter((cell) => cell.dataset.aaCell!.split('|').includes('Intelligence Index'));
        offer(box, choices, (keys) => showCells(card, keys), {
          label: 'Select all in Artificial Analysis Intelligence Index',
          keys: new Set(index.map(nameOf))
        });
      },
      'right'
    );
  });

  /* Switches: models of another kind, and what the colours stand for. */

  const turn = (from: string, isOn: boolean): void => {
    for (const other of buttonsOf(from, 'button[role=switch]')) {
      other.ariaChecked = String(isOn);
      for (const element of [other, other.firstElementChild!])
        element.setAttribute('data-state', isOn ? 'checked' : 'unchecked');
    }
    if (isOn) switched.add(from);
    else switched.delete(from);
  };
  on('click', '[id$="-chart"] button[role=switch]', (button) => {
    const from = fromOf(button);
    if (!from) return;
    const isOn = button.ariaChecked !== 'true';
    const now = modelsOf(from).filter((one) => one.isOn);
    turn(from, isOn);
    const extras = listed(from).models.filter(([, , , , isExtra]) => isExtra);
    const keys = new Set(now.map(({ key }) => key));
    for (const [model, , , isUsual] of extras) {
      if (isOn && isUsual) keys.add(model);
      else keys.delete(model);
    }
    showModels(from, keys);
  });
}

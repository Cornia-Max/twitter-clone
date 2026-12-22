import type { Group, Header, Link, Topic } from '../header';
import type { Kit } from './kit';

/** The menus of the header, its search, and the drawer that holds the menus on a phone. */
export function header(kit: Kit, { menus, models, suggested, words }: Header): void {
  const { escape, icon, picture, has, on, setOpen, popover, walk, dialog } = kit;
  const BAR = 'nav[aria-label="Main"]';
  const BUTTON = `${BAR} li[data-label] > button`;

  const linksOf = ({ links, models: every }: Group): Link[] => [
    ...links,
    ...(every ? models : []).map(([name, slug, logo]) => ({
      name,
      href: `/models/${slug}${every?.behind}`,
      picture: logo,
      note: every?.note.replace('{name}', name)
    }))
  ];
  const badgeOf = (badge: string | undefined, look: string): string =>
    badge
      ? `<span class="rounded-full bg-brand-purple-dark text-[8px] text-white ${look}">${escape(badge)}</span>`
      : '';

  /* The wide header: a menu opens below while the mouse is on its button, or when that is pressed. */

  const lineOf = (link: Link): string =>
    `<li><a class="flex h-full items-start gap-2 rounded-lg p-2 text-sm ${link.dark ? 'bg-neutral-700 text-white hover:bg-black hover:text-white' : 'text-neutral-600 hover:text-foreground'}" href="${escape(link.href)}">${picture(link.picture, 'mt-0.5 h-4 w-4 flex-none')}<span class="font-normal">${escape(link.name)}${badgeOf(link.badge, 'ml-1.5 px-1 py-px align-top')}</span></a></li>`;
  const groupOf = (group: Group, i: number): string =>
    `<div>${i ? '<div class="mb-3 mt-4 h-px w-full bg-neutral-200"></div>' : ''}${group.title ? `<p class="mb-3 select-none text-xs text-neutral-700">${escape(group.title)}</p>` : ''}<ul class="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] items-start gap-x-8">${linksOf(group).map(lineOf).join('')}</ul></div>`;
  const topicOf = ({ name, href, badge }: Topic, i: number): string => {
    const tag = href ? 'a' : 'button';
    return `<li class="min-w-[160px]"><${tag} data-topic="${i}" class="aa-topic group flex w-full select-none items-center gap-4 py-3 text-left text-lg font-medium leading-tight text-neutral-600 no-underline outline-none transition-colors hover:text-foreground focus:text-foreground"${href ? ` href="${escape(href)}"` : ' type="button"'}><span class="${href ? 'underline-offset-4 group-hover:underline' : ''}">${escape(name)}</span>${badge ? `<span class="-ml-2 text-sm uppercase text-brand-purple-dark">${escape(badge)}</span>` : ''}<span class="ml-auto h-1 w-1 flex-shrink-0 bg-black opacity-0 transition-opacity group-hover:opacity-100"></span></${tag}></li>`;
  };
  const insideOf = ({ search, groups }: Topic): string =>
    `${search ? `<div class="relative mb-4"><input type="text" data-aa-filter placeholder="${escape(search[0])}" aria-label="${escape(search[0])}" class="peer h-9 w-full border-transparent border-b-neutral-200 bg-transparent pl-6 pr-4 font-normal outline-none transition-colors placeholder:text-neutral-500 hover:border-b-neutral-600 focus:border-transparent focus:border-b-black focus:outline-none focus:ring-0">${icon('search', 'pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500 peer-hover:text-neutral-600 peer-focus:text-foreground')}</div><p class="p-2 text-sm text-neutral-500" hidden>${escape(search[1])}</p>` : ''}${groups.map(groupOf).join('')}`;

  /** Moves the black pill under a button of the bar, or lets it fade. */
  const slide = (bar: Element, item: HTMLElement | null): void => {
    for (const pill of bar.querySelectorAll<HTMLElement>('ul div[aria-hidden="true"]')) {
      const { style } = pill;
      const ease = '280ms ease-out';
      style.transition =
        style.opacity === '1' ? `left ${ease},width ${ease},opacity ${ease}` : `opacity ${ease}`;
      style.opacity = item ? '1' : '0';
      if (item) Object.assign(style, { left: `${item.offsetLeft}px`, width: `${item.offsetWidth}px` });
    }
  };
  const boxOf = (bar: Element): HTMLElement => bar.querySelector<HTMLElement>(':scope > .top-full')!;
  const fit = (bar: Element): void => {
    const [frame, inside] = [boxOf(bar).firstElementChild as HTMLElement, boxOf(bar).querySelector('[role]')];
    if (inside) frame.style.height = `${(inside as HTMLElement).offsetHeight}px`;
  };
  const showTopic = (line: HTMLElement): void => {
    const bar = line.closest(BAR);
    const menu = menus.find(({ name }) => name === bar?.querySelector('[data-state=open]')?.textContent);
    const topic = menu?.topics[Number(line.dataset.topic)];
    const inside = line.closest('ul')?.nextElementSibling;
    if (!bar || !topic || !inside || line.ariaCurrent) return;
    for (const other of line.closest('ul')!.querySelectorAll('[data-topic]')) other.ariaCurrent = null;
    line.ariaCurrent = 'true';
    inside.innerHTML = insideOf(topic);
    inside.scrollTop = 0;
    fit(bar);
  };
  const close = (bar: Element): void => {
    const button = bar.querySelector('[data-state=open]');
    if (button) setOpen(button, false);
    boxOf(bar).replaceChildren();
    slide(bar, null);
  };
  const open = (button: HTMLElement): void => {
    const bar = button.closest(BAR)!;
    const menu = menus.find(({ name }) => name === button.textContent);
    slide(bar, button.parentElement);
    if (!menu || button.dataset.state === 'open') return;
    const before = bar.querySelector('[data-state=open]');
    if (before) setOpen(before, false);
    setOpen(button, true);
    const inside = menu.plain
      ? `<ul class="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-x-8">${menu.topics[0].groups[0].links.map((link, i) => topicOf({ ...menu.topics[0], ...link }, i)).join('')}</ul>`
      : `<div class="grid grid-cols-[auto_1fr]"><ul>${menu.topics.map(topicOf).join('')}</ul><div class="light-scrollbar ml-2 max-h-[calc(100vh-200px)] min-w-0 overflow-y-auto border-l pl-7"></div></div>`;
    const box = boxOf(bar);
    if (!box.firstElementChild)
      box.innerHTML =
        '<div class="relative mt-2 w-full overflow-hidden rounded-3xl bg-neutral-100 transition-[height] duration-200"></div>';
    box.firstElementChild!.innerHTML = `<div role="region" id="${escape(button.getAttribute('aria-controls') ?? '')}" aria-labelledby="${escape(button.id)}" class="absolute left-0 top-0 w-full p-5">${inside}</div>`;
    const first = menu.plain ? null : box.querySelector<HTMLElement>('[data-topic]');
    if (first) showTopic(first);
    else fit(bar);
  };

  let closing = 0;
  document.addEventListener('pointerover', ({ target, pointerType }) => {
    if (pointerType !== 'mouse' || !(target instanceof Element)) return;
    const bar = document.querySelector(BAR);
    if (!bar) return;
    const item = target.closest<HTMLElement>('li[data-label]');
    const button = item?.querySelector('button');
    if (button) open(button);
    else if (item) {
      close(bar);
      slide(bar, item);
    }
    const line = target.closest<HTMLElement>('.aa-topic');
    if (line) showTopic(line);
    clearTimeout(closing);
    if (!item && !boxOf(bar).contains(target)) closing = window.setTimeout(close, 150, bar);
  });
  on('click', BUTTON, (button) =>
    button.dataset.state === 'open' ? close(button.closest(BAR)!) : open(button)
  );
  on('focusin', '.aa-topic', showTopic);
  on('keydown', BAR, (bar, event) => {
    const button = bar.querySelector<HTMLElement>('button[data-state=open]');
    if (event.key === 'Escape' && button) {
      close(bar);
      button.focus();
    }
    if (event.key === 'ArrowDown' && button === event.target) {
      event.preventDefault();
      boxOf(bar).querySelector('a')?.focus();
    }
  });
  on('input', '[data-aa-filter]', (field) => {
    const typed = (field as HTMLInputElement).value;
    const inside = field.parentElement!.parentElement!;
    const lines = [...inside.querySelectorAll('li')];
    for (const line of lines) line.hidden = !has(line.textContent, typed);
    inside.querySelector('p')!.hidden = lines.some((line) => !line.hidden);
    fit(field.closest(BAR)!);
  });

  /* The search. */

  type Result = Link & { section: string; tag?: string };
  const index = (): Result[] => {
    const results = menus.flatMap(({ topics }) =>
      topics.flatMap(({ section, tag, icon: mark, groups }) =>
        groups.flatMap(linksOf).map((link): Result => ({ picture: mark, ...link, section, tag }))
      )
    );
    return [...new Map(results.map((result) => [result.href, result])).values()];
  };
  const resultOf = ({ name, href, picture: image, tag, note }: Result): string =>
    `<a role="option" class="flex gap-3 rounded px-4 py-2 text-sm" href="${escape(href)}"><span class="m-1 flex h-5 w-5 flex-none items-center justify-center">${picture(image, 'h-[18px] w-[18px]')}</span><span class="flex min-w-0 flex-1 flex-col gap-1"><span class="my-auto flex items-center gap-3"><span class="truncate font-medium">${escape(name)}</span>${tag ? `<span class="inline-flex h-6 items-center whitespace-nowrap rounded-full bg-secondary px-1 py-0.5 text-[10px] leading-none text-secondary-foreground">${escape(tag)}</span>` : ''}</span>${note ? `<span class="truncate text-xs text-muted-foreground/75">${escape(note)}</span>` : ''}</span></a>`;
  const search = (): void => {
    const results = index();
    const places = new Map(results.map(({ name }, i) => [name, i] as const).reverse());
    const key = (keys: string, meaning: string): string =>
      `<span class="flex items-center gap-1"><kbd class="pointer-events-none inline-flex h-5 select-none items-center rounded border bg-muted px-1 font-mono text-[10px] font-medium text-muted-foreground">${keys}</kbd>${escape(meaning)}</span>`;
    const box = dialog(
      'aa-search flex max-h-[80vh] w-full max-w-2xl flex-col border bg-background shadow-lg sm:rounded-lg',
      `<div class="flex-shrink-0 border-b p-4"><div class="relative w-full"><input data-focus aria-label="${escape(words.search)}" placeholder="${escape(words.search)}" class="flex h-9 w-full rounded-lg border border-neutral-100 bg-transparent px-3 py-1 pl-8 text-base leading-none transition-colors placeholder:text-neutral-500 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring md:text-sm">${icon('search', 'absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2')}</div></div><div role="listbox" class="min-h-0 flex-1 overflow-y-auto"></div><div class="flex flex-shrink-0 items-center justify-between gap-2 border-t p-4 text-xs text-muted-foreground"><span></span><span class="ml-auto flex items-center gap-3">${key('↑↓', words.navigate)}${key('Enter', words.select)}${key('Esc', words.exit)}</span></div>`
    );
    const [field, list, count] = [
      box.querySelector('input')!,
      box.querySelector('[role=listbox]')!,
      box.lastElementChild!.firstElementChild!
    ];
    const first = walk(box, list);
    const show = (): void => {
      const typed = field.value.trim();
      const rank = ({ name }: Result): number =>
        name.toLowerCase() === typed.toLowerCase()
          ? 0
          : name.toLowerCase().startsWith(typed.toLowerCase())
            ? 1
            : has(name, typed)
              ? 2
              : 3;
      const found = typed
        ? results
            .filter(({ name, tag, note, section }) => has(`${name} ${tag} ${note} ${section}`, typed))
            .sort((a, b) => rank(a) - rank(b) || places.get(a.name)! - places.get(b.name)!)
            .slice(0, 30)
        : suggested.flatMap((href) => results.filter((result) => result.href === href));
      const sections = typed ? [...new Set(found.map(({ section }) => section))] : [words.suggested];
      list.innerHTML = found.length
        ? sections
            .map(
              (section) =>
                `<div class="border-t px-1 pb-1 first:border-none"><p class="sticky top-0 z-10 bg-background px-4 py-3 text-xs font-medium text-muted-foreground">${escape(section)}</p>${found
                  .filter((result) => !typed || result.section === section)
                  .map(resultOf)
                  .join('')}</div>`
            )
            .join('')
        : `<p class="px-4 py-10 text-center text-sm text-muted-foreground">${escape(words.none.replace('{query}', typed))}</p>`;
      list.scrollTop = 0;
      count.textContent = typed
        ? (found.length === 1 ? words.result : words.results).replace('#', String(found.length))
        : '';
      first();
    };
    show();
    field.addEventListener('input', show);
  };
  on('click', 'button:has(> .lucide-search)', search);
  document.addEventListener('keydown', (event) => {
    const { target } = event;
    const isTyping = target instanceof HTMLElement && target.matches('input,textarea,[contenteditable]');
    const asks = (event.metaKey || event.ctrlKey) && event.key === 'k';
    if (!(asks || (event.key === '/' && !isTyping)) || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    search();
  });

  /* The drawer of a phone: one list at a time, with a way into the next one and back. */

  const ROW =
    'flex w-full items-center gap-2 whitespace-nowrap px-6 text-left leading-none transition-colors hover:bg-accent hover:text-accent-foreground';
  const wayTo = (name: string, path: string, badge?: string): string =>
    `<button type="button" data-path="${path}" class="${ROW} h-12 text-base"><span class="truncate">${escape(name)}</span>${badgeOf(badge, 'flex-none px-1.5 py-1 leading-none')}${icon('chevron-right', 'ml-auto h-4 w-4 flex-none')}</button>`;
  const rowOf = (link: Link, isSmall: boolean, after = ''): string =>
    `<a class="${ROW} ${isSmall ? 'h-9 text-sm' : 'h-12 text-base'}" href="${escape(link.href)}">${picture(link.picture, `h-4 w-4 flex-none ${link.dark ? 'text-blue-700' : ''}`)}<span class="truncate ${link.dark ? 'bg-gradient-to-br from-blue-600 to-indigo-700 bg-clip-text font-medium text-transparent' : ''}">${escape(link.name)}</span>${badgeOf(link.badge, 'flex-none px-1.5 py-1 leading-none')}${after}</a>`;
  /** The list at a path: '' is the first one, '0' the first menu, '0.2' the third topic in it. */
  const levelOf = (path: string): string => {
    const [menu, topic] = path ? path.split('.').map(Number) : [];
    const { name = '', topics = [], plain = false } = menus[menu] ?? {};
    const shown = plain ? topics[0] : topics[topic];
    const title = shown?.name ?? name;
    const [first, ...others] = shown?.groups ?? [];
    const items = shown
      ? `${linksOf(first)
          .map((link) => rowOf(link, !plain))
          .join('')}${others
          .map(
            (group) =>
              `${group.title ? `<p class="flex h-12 items-center px-6 text-sm text-muted-foreground">${escape(group.title)}</p>` : ''}${linksOf(
                group
              )
                .map((link) => rowOf(link, true))
                .join('')}`
          )
          .join('')}`
      : path
        ? topics.map((one, i) => wayTo(one.name, `${path}.${i}`, one.badge)).join('')
        : [
            rowOf(
              { name: words.logIn, href: '/login' },
              false,
              icon('arrow-up-right', 'ml-auto h-4 w-4 flex-none')
            ),
            rowOf({ name: words.home, href: '/' }, false),
            ...menus
              .map((one, i) => wayTo(one.name, String(i)))
              .toSpliced(2, 0, rowOf({ name: words.trends, href: '/trends' }, false))
          ].join('');
    const back = `<button type="button" data-path="${path.split('.').slice(0, -1).join('.')}" aria-label="Back" class="-my-2 flex h-8 w-8 items-center justify-center rounded-lg hover:bg-accent">${icon('arrow-left', 'h-4 w-4')}</button>`;
    return `<div class="flex max-h-[calc(90vh-8px)] flex-col">${path ? `<div class="grid flex-none gap-1.5 p-4 pb-0"><h2 class="flex items-center gap-2 text-base font-semibold leading-none tracking-tight">${back}${escape(title)}</h2>${first?.title ? `<p class="ml-2 text-sm text-neutral-400">${escape(first.title)}</p>` : ''}</div>` : ''}<div class="mt-4 min-h-0 overflow-y-auto pb-4">${items}</div></div>`;
  };
  on('click', 'button:has(> .lucide-menu)', (button) => {
    const box = dialog(
      'aa-drawer inset-x-0 bottom-0 w-full rounded-t-lg border bg-background',
      '<div class="mx-auto mt-4 h-2 w-[100px] rounded-full bg-muted"></div><div class="overflow-hidden transition-[height] duration-300 ease-in-out"></div>'
    );
    const holder = box.lastElementChild as HTMLElement;
    const show = (path: string): void => {
      holder.innerHTML = levelOf(path);
      holder.style.height = `${holder.firstElementChild!.clientHeight}px`;
    };
    setOpen(button, true);
    box.addEventListener('close', () => setOpen(button, false));
    box.addEventListener('click', ({ target }) => {
      const way = target instanceof Element && target.closest<HTMLElement>('[data-path]');
      if (!way) return;
      show(way.dataset.path ?? '');
      holder.querySelector<HTMLElement>('button, a')?.focus();
    });
    show('');
  });

  /* Small boxes: where the site is on social networks, the same pages in other languages. */

  on('click', 'button:has(> .lucide-share2)', (button) =>
    popover(
      button,
      'flex-col items-center gap-1 rounded-full bg-neutral-100 p-1',
      (box) => {
        const links = [...document.querySelectorAll<HTMLAnchorElement>('footer a[target=_blank]:has(svg)')];
        box.innerHTML = links
          .slice(0, 3)
          .map(
            ({ href, innerHTML }) =>
              `<a target="_blank" class="flex h-9 w-9 items-center justify-center rounded-full text-neutral-500 transition-colors hover:bg-neutral-200 hover:text-black [&_svg]:h-4 [&_svg]:w-4" href="${escape(href)}">${innerHTML}</a>`
          )
          .join('');
      },
      'right'
    )
  );
}

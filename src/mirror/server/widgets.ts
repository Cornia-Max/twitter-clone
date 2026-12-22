/**
 * Works what a page describes in ARIA: tabs with their panels, and buttons that open or close something. The page's own
 * script would do it, but it does not run here, and the content is mostly there. Where it is not, a click does as little
 * as before. Runs in the page as its own text, so nothing from outside this function may be used in it.
 */
function widgets(): void {
  const STATE = [
    'class',
    'style',
    'hidden',
    'inert',
    'aria-hidden',
    'aria-expanded',
    'data-state',
    'data-open'
  ];
  /** The names under which style sheets keep what is open. */
  const OPEN = [
    'show',
    'open',
    'is-open',
    'opened',
    'active',
    'is-active',
    'expanded',
    'is-expanded',
    'visible'
  ];
  type Memory = Map<string, string | null>;

  const shows = (element: Element): boolean =>
    element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    element.getBoundingClientRect().height > 1;
  /** Whether it and what it says can be seen, once everything has stopped moving. */
  const isVisible = (element: Element): boolean => {
    for (const motion of element.getAnimations({ subtree: true }))
      if (motion.effect?.getComputedTiming().endTime !== Infinity) motion.finish();
    const texts = [...element.querySelectorAll('*')].filter((one) =>
      [...one.childNodes].some((node) => node.nodeType === 3 && node.textContent!.trim())
    );
    return shows(element) && (!texts.length || texts.some(shows));
  };
  const stateOf = (element: Element): Memory =>
    new Map(STATE.map((name) => [name, element.getAttribute(name)]));
  const restore = (element: Element, memory: Memory): void => {
    for (const [name, value] of memory)
      if (value === null) element.removeAttribute(name);
      else element.setAttribute(name, value);
  };

  /* ------------------------------------------------ opening and closing ------------------------------------------ */

  /** What a click changed, to be changed back by the next one. */
  const changed = new Map<Element, { target: HTMLElement; before: [Memory, Memory] }>();
  const undo = (button: Element): void => {
    const { target, before } = changed.get(button)!;
    restore(button, before[0]);
    restore(target, before[1]);
    changed.delete(button);
  };
  const targetOf = (button: Element): HTMLElement | undefined => {
    const id = button.getAttribute('aria-controls')?.split(' ')[0];
    if (id) return document.getElementById(id) ?? undefined;
    // Without a name for it, it is what follows the button or its heading.
    const next = button.nextElementSibling ?? button.closest('h1,h2,h3,h4,h5,h6')?.nextElementSibling;
    return next instanceof HTMLElement && next.textContent!.trim() ? next : undefined;
  };
  const toggle = (button: Element): boolean => {
    if (changed.has(button)) {
      undo(button);
      return true;
    }
    const target = targetOf(button);
    const isOpen = button.getAttribute('aria-expanded') === 'true';
    if (!target || isVisible(target) !== isOpen || !target.textContent!.trim()) return false;
    changed.set(button, { target, before: [stateOf(button), stateOf(target)] });
    button.setAttribute('aria-expanded', String(!isOpen));
    for (const element of [button, target])
      if (/^(open|closed)$/.test(element.getAttribute('data-state') ?? ''))
        element.setAttribute('data-state', isOpen ? 'closed' : 'open');
    if (isOpen) {
      target.style.setProperty('display', 'none', 'important');
      return true;
    }
    for (const name of ['hidden', 'inert', 'aria-hidden']) target.removeAttribute(name);
    target.setAttribute('data-open', '');
    for (const name of OPEN) {
      if (isVisible(target)) break;
      target.classList.add(name);
      if (!isVisible(target)) target.classList.remove(name);
    }
    if (!isVisible(target))
      target.style.cssText +=
        ';display:block!important;visibility:visible!important;opacity:1!important;height:auto!important;max-height:none!important;transform:none!important;pointer-events:auto!important';
    if (!isVisible(target)) {
      undo(button);
      return false;
    }
    return true;
  };
  /** A menu closes when one looks elsewhere. */
  const closeMenus = (except: Node[]): void => {
    for (const [button, { target }] of [...changed])
      if (button.ariaHasPopup && !except.some((node) => node === button || target.contains(node)))
        undo(button);
  };

  /* ------------------------------------------------------ tabs --------------------------------------------------- */

  /** Moves from one element to the other what only the chosen one of `all` has. */
  const pass = (from: Element, to: Element, all: Element[]): void => {
    const others = all.filter((one) => one !== from);
    const only = [...from.classList].filter((name) => !others.some((one) => one.classList.contains(name)));
    const lacking = [...to.classList].filter(
      (name) => !from.classList.contains(name) && others.every((one) => one.classList.contains(name))
    );
    from.classList.remove(...only);
    from.classList.add(...lacking);
    to.classList.remove(...lacking);
    to.classList.add(...only);
    for (const name of [
      'aria-selected',
      'tabindex',
      'data-state',
      'data-selected',
      'data-active',
      'hidden',
      'inert',
      'aria-hidden',
      'style'
    ]) {
      const [a, b] = [from.getAttribute(name), to.getAttribute(name)];
      for (const [element, value] of [
        [from, b],
        [to, a]
      ] as const)
        if (value === null) element.removeAttribute(name);
        else element.setAttribute(name, value);
    }
  };
  const tabsOf = (tab: Element): Element[] => [
    ...(tab.closest('[role=tablist]') ?? tab.parentElement!).querySelectorAll('[role=tab]')
  ];
  const panelsOf = (tabs: Element[]): (Element | null)[] => {
    const named = tabs.map((tab) => {
      const id = tab.getAttribute('aria-controls') ?? tab.getAttribute('href')?.replace(/^.*#/, '');
      return id ? document.getElementById(id) : null;
    });
    if (named.some(Boolean)) return named;
    // Without names, the panels next to the list are in the order of the tabs.
    for (let box = tabs[0].parentElement; box; box = box.parentElement) {
      const panels = [...box.querySelectorAll('[role=tabpanel]')];
      if (panels.length) return panels.length === tabs.length ? panels : [];
    }
    return [];
  };
  const choose = (tab: Element): boolean => {
    const tabs = tabsOf(tab);
    const old = tabs.findIndex((one) => one.ariaSelected === 'true');
    const panels = panelsOf(tabs);
    const [from, to] = [panels[old], panels[tabs.indexOf(tab)]];
    if (!from || !to || !to.innerHTML.trim()) return false;
    if (from === to) return tabs[old] === tab;
    pass(tabs[old], tab, tabs);
    pass(
      from,
      to,
      panels.filter((panel) => panel !== null)
    );
    return true;
  };

  /* ------------------------------------------------------ input -------------------------------------------------- */

  const find = (event: Event, selector: string): Element | undefined =>
    event.composedPath().find((node): node is Element => node instanceof Element && node.matches(selector));
  addEventListener(
    'click',
    (event) => {
      const path = event.composedPath().filter((node): node is Element => node instanceof Element);
      closeMenus(path);
      const tab = find(event, '[role=tab]');
      const button = find(event, '[aria-expanded]:not(input, [role=combobox])');
      if (!(tab && choose(tab)) && !(button && toggle(button))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true
  );
  addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape') closeMenus([]);
      const tab = find(event, '[role=tab]');
      const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!tab || !step) return;
      const tabs = tabsOf(tab) as HTMLElement[];
      const next = tabs.at((tabs.indexOf(tab as HTMLElement) + step) % tabs.length)!;
      if (!choose(next)) return;
      next.focus();
      event.preventDefault();
    },
    true
  );
}

/** The script for a page that has such things, otherwise nothing. */
export const widgetScript = (document: Document): string =>
  document.querySelector('[role="tab"], [aria-expanded]') ? `(${widgets})();` : '';

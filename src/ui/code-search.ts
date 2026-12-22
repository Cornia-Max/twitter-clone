import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  search,
  SearchQuery,
  setSearchQuery
} from '@codemirror/search';
import { EditorView, runScopeHandlers } from '@codemirror/view';
import { codeColour } from './code-theme';
import type { Extension } from '@codemirror/state';
import type { Panel, ViewUpdate } from '@codemirror/view';

const ICONS = {
  up: '<path d="M8 13V3.5M4 7l4-4 4 4"/>',
  down: '<path d="M8 3v9.5M4 9l4 4 4-4"/>',
  close: '<path d="M4 4l8 8M12 4l-8 8"/>',
  more: '<path d="M6 4l4 4-4 4"/>',
  replace: '<path d="M3 4h7M3 8h4M10 7v6m0 0l-2.4-2.4M10 13l2.4-2.4"/>',
  replaceAll: '<path d="M3 3h7M3 6h7M3 9h3M11 8v5m0 0l-2.4-2.4M11 13l2.4-2.4"/>'
};
const MAX_COUNT = 1000;

/** The find widget of VS Code: floating top right, with case, word and regex switches, a count and replace. */
function findWidget(view: EditorView): Panel {
  const dom = document.createElement('div');
  dom.className = 'mw-find';
  dom.setAttribute('role', 'search');

  const field = (placeholder: string): HTMLInputElement =>
    Object.assign(document.createElement('input'), {
      type: 'text',
      placeholder,
      ariaLabel: placeholder,
      autocomplete: 'off',
      spellcheck: false
    });
  const button = (label: string, content: string, run: () => void): HTMLButtonElement => {
    const el = Object.assign(document.createElement('button'), {
      type: 'button',
      title: label,
      ariaLabel: label,
      onclick: run
    });
    if (content in ICONS)
      el.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3">${ICONS[content as keyof typeof ICONS]}</svg>`;
    else el.textContent = content;
    return el;
  };
  const row = (...children: HTMLElement[]): HTMLDivElement => {
    const el = document.createElement('div');
    el.className = 'mw-find-row';
    el.append(...children);
    return el;
  };

  const find = field('Find');
  find.setAttribute('main-field', 'true');
  const replace = field('Replace');
  const count = document.createElement('span');
  count.className = 'mw-find-count';
  count.setAttribute('role', 'status');

  let options = { caseSensitive: false, wholeWord: false, regexp: false };
  const commit = (): void => {
    const query = new SearchQuery({ search: find.value, replace: replace.value, ...options });
    if (!query.eq(getSearchQuery(view.state))) view.dispatch({ effects: setSearchQuery.of(query) });
  };
  const toggle = (label: string, text: string, key: keyof typeof options): HTMLButtonElement => {
    const el = button(label, text, () => {
      options = { ...options, [key]: !options[key] };
      el.setAttribute('aria-pressed', String(options[key]));
      commit();
    });
    el.setAttribute('aria-pressed', 'false');
    return el;
  };
  const toggles = {
    caseSensitive: toggle('Match Case', 'Aa', 'caseSensitive'),
    wholeWord: toggle('Match Whole Word', 'ab', 'wholeWord'),
    regexp: toggle('Use Regular Expression', '.*', 'regexp')
  };
  toggles.wholeWord.style.textDecoration = 'underline';

  const second = row(
    replace,
    button('Replace', 'replace', () => replaceNext(view)),
    button('Replace All', 'replaceAll', () => replaceAll(view))
  );
  second.hidden = true;
  const expand = button('Toggle Replace', 'more', () => {
    second.hidden = !second.hidden;
    expand.classList.toggle('mw-open', !second.hidden);
    expand.setAttribute('aria-expanded', String(!second.hidden));
    (second.hidden ? find : replace).focus();
  });
  expand.className = 'mw-find-expand';
  const box = document.createElement('div');
  box.className = 'mw-find-input';
  box.append(find, ...Object.values(toggles));
  const rows = document.createElement('div');
  rows.append(
    row(
      box,
      count,
      button('Previous Match', 'up', () => findPrevious(view)),
      button('Next Match', 'down', () => findNext(view)),
      button('Close', 'close', () => closeSearchPanel(view))
    ),
    second
  );
  dom.append(...(view.state.readOnly ? [rows] : [expand, rows]));

  const read = (query: SearchQuery): void => {
    if (find.value !== query.search) find.value = query.search;
    if (replace.value !== query.replace) replace.value = query.replace;
    options = { caseSensitive: query.caseSensitive, wholeWord: query.wholeWord, regexp: query.regexp };
    for (const key of Object.keys(options) as (keyof typeof options)[])
      toggles[key].setAttribute('aria-pressed', String(options[key]));
  };
  const tally = (): void => {
    const query = getSearchQuery(view.state);
    if (!query.search || !query.valid) {
      count.textContent = query.search ? 'Invalid' : 'No results';
      count.classList.toggle('mw-none', Boolean(query.search));
      return;
    }
    const { from, to } = view.state.selection.main;
    const cursor = query.getCursor(view.state.doc);
    let total = 0;
    let current = 0;
    for (let next = cursor.next(); !next.done && total < MAX_COUNT; next = cursor.next()) {
      total++;
      if (next.value.from === from && next.value.to === to) current = total;
    }
    count.textContent = total
      ? `${current || '?'} of ${total}${total === MAX_COUNT ? '+' : ''}`
      : 'No results';
    count.classList.toggle('mw-none', !total);
  };

  dom.addEventListener('input', commit);
  dom.addEventListener('keydown', (event) => {
    if (runScopeHandlers(view, event, 'search-panel')) event.preventDefault();
    else if (event.key === 'Enter' && event.target === find) {
      event.preventDefault();
      commit();
      (event.shiftKey ? findPrevious : findNext)(view);
    } else if (event.key === 'Enter' && event.target === replace) {
      event.preventDefault();
      commit();
      replaceNext(view);
    }
  });
  read(getSearchQuery(view.state));
  tally();

  return {
    dom,
    top: true,
    mount: () => find.select(),
    update(update: ViewUpdate) {
      const changed = update.transactions.some((tr) => tr.effects.some((e) => e.is(setSearchQuery)));
      if (changed) read(getSearchQuery(update.state));
      if (changed || update.docChanged || update.selectionSet) tally();
    }
  };
}

const look = EditorView.theme({
  '.cm-panels.cm-panels-top': {
    position: 'absolute',
    top: '0',
    left: 'auto',
    right: '14px',
    maxWidth: 'calc(100% - 20px)',
    zIndex: '20',
    border: 'none',
    background: 'transparent'
  },
  '.mw-find': {
    display: 'flex',
    background: codeColour('widget'),
    color: codeColour('fg'),
    border: `1px solid ${codeColour('widget-border')}`,
    borderTop: 'none',
    borderRadius: '0 0 4px 4px',
    boxShadow: '0 0 8px 2px rgb(0 0 0 / 0.28)',
    padding: '4px 4px 4px 0',
    fontSize: '13px',
    fontFamily: 'var(--font-sans)'
  },
  '.mw-find-row': { display: 'flex', alignItems: 'center', gap: '2px', minHeight: '26px' },
  '.mw-find-row[hidden]': { display: 'none' },
  '.mw-find-row + .mw-find-row': { marginTop: '4px' },
  '.mw-find-input': {
    display: 'flex',
    alignItems: 'center',
    flex: '1 1 210px',
    minWidth: '0',
    background: codeColour('input'),
    border: `1px solid ${codeColour('widget-border')}`,
    borderRadius: '2px',
    paddingRight: '2px'
  },
  '.mw-find-input:focus-within, .mw-find-row > input:focus': {
    borderColor: codeColour('accent')
  },
  '.mw-find input': {
    flex: '1 1 90px',
    width: '110px',
    minWidth: '0',
    height: '24px',
    padding: '0 6px',
    background: 'transparent',
    color: 'inherit',
    outline: 'none',
    font: 'inherit'
  },
  '.mw-find-row > input': {
    background: codeColour('input'),
    border: `1px solid ${codeColour('widget-border')}`,
    borderRadius: '2px'
  },
  '.mw-find button': {
    display: 'grid',
    placeItems: 'center',
    flexShrink: '0',
    minWidth: '22px',
    height: '22px',
    borderRadius: '3px',
    border: '1px solid transparent',
    fontSize: '12px'
  },
  '.mw-find button:hover': { background: 'rgb(128 128 128 / 0.25)' },
  '.mw-find button[aria-pressed=true]': {
    background: `color-mix(in srgb, ${codeColour('accent')} 35%, transparent)`,
    borderColor: codeColour('accent')
  },
  '.mw-find .mw-find-expand': { height: 'auto', minWidth: '18px', margin: '0 2px' },
  '.mw-find-expand.mw-open svg': { transform: 'rotate(90deg)' },
  '.mw-find-count': { minWidth: '68px', padding: '0 6px', whiteSpace: 'nowrap', fontSize: '12px' },
  '.mw-find-count.mw-none': { color: codeColour('escape') }
});

export const codeSearch = (): Extension => [search({ top: true, createPanel: findWidget }), look];

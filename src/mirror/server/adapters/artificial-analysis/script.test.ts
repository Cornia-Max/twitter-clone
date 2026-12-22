import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PageEdit } from '@/contracts/sites';
import { EDIT_SCRIPT } from '../../edit-script';
import { artificialAnalysis } from '../artificial-analysis';
import { samplePage } from './sample';

/* The script as it runs in a page, before the one that lays the changes of the page's owners over it. */

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const one = (selector: string): HTMLElement => all(selector)[0];
const textsOf = (selector: string): string[] => all(selector).map(({ textContent }) => textContent!.trim());
const setIn = (selector: string, name: string): string => one(selector).style.getPropertyValue(name);

let done: boolean[] = [];
/** The models that were signed when the page had just come up, with one release already in it. */
let signedAtStart: (string | undefined)[] = [];
/** What the owners have changed, all of it: whatever is not in the list is taken back. */
const change = (...edits: PageEdit[]): boolean[] => {
  const event = new MessageEvent('message', { data: { type: 'mirror:edit', edits } });
  Object.defineProperty(event, 'source', { value: parent });
  dispatchEvent(event);
  return done;
};
const write = (selector: string, value: string): PageEdit => ({ selector, op: 'text', value });
const copyOf = (selector: string, ...inside: PageEdit[]): PageEdit => ({
  selector,
  op: 'copy',
  value: '',
  group: 'release',
  inside
});

beforeAll(() => {
  // jsdom has no layout, and nothing that would watch it.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      disconnect = vi.fn();
    }
  );
  const page = samplePage();
  const script = artificialAnalysis(page, new URL('https://artificialanalysis.ai/'));
  document.body.innerHTML = page.body.innerHTML;
  window.eval(script);
  const editor = window.eval(`(() => {${EDIT_SCRIPT}; return pageEditor(document); })()`) as {
    edit: (edits: PageEdit[]) => boolean[];
  };
  addEventListener('message', ({ data }) => {
    done = editor.edit((data as { edits: PageEdit[] }).edits);
  });
  addEventListener('DOMContentLoaded', () => void editor.edit([release]));
  document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true }));
  signedAtStart = all('[data-aa-sim]').map(({ dataset }) => dataset.model);
});
beforeEach(() => void change());
afterAll(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

const chart = '#artificial-analysis-intelligence-index-chart';
const heron = `${chart} .aa-bar[data-model="heron-5"]`;
const release = copyOf(heron, write(':scope > b > span', '91'), write(':scope > a', 'Heron 6 (max)'), {
  selector: ':scope > a',
  op: 'link',
  value: 'https://artificialanalysis.ai/models/heron-6'
});

describe('charts that their owners change', () => {
  it('make a model of its own out of a copied bar', () => {
    expect(change(release)).toEqual([true]);
    const added = `${chart} .aa-bar[data-mw]`;
    expect(one(added).dataset).toMatchObject({ model: 'heron-6', value: '91' });
    expect(setIn(added, '--value')).toBe('91');
    expect(setIn(heron, '--value')).toBe('64.82');
  });

  it('grow with the highest bar, and shrink again when it is taken back', () => {
    const before = one(`${chart} .aa-bars`).outerHTML;
    change(release);
    expect(setIn(`${chart} .aa-bars`, '--top')).toBe('100');
    expect(setIn(`${chart} .aa-bars`, '--count')).toBe('4');
    change();
    expect(one(`${chart} .aa-bars`).outerHTML).toBe(before);
  });

  it('give a bar the colour of the lab whose logo it shows', () => {
    change(
      copyOf(heron, write(':scope > a', 'Plover 40B'), {
        selector: 'img',
        op: 'image',
        value: 'https://artificialanalysis.ai/img/logos/plover.svg'
      })
    );
    expect(setIn(`${chart} .aa-bar[data-mw]`, '--color')).toBe('#2243e6');
  });

  it('do not say that the parts of another model are its own', () => {
    const bar = '#cost-per-task-chart .aa-bar';
    change(copyOf(`${bar}[data-model="heron-5"]`, write(':scope > b > span', '$3.20')));
    expect(one(`${bar}[data-mw]`).hasAttribute('data-sum')).toBe(true);
    expect(one(`${bar}[data-model="heron-5"]`).hasAttribute('data-sum')).toBe(false);
  });

  it('move a point, and say where it is now', () => {
    const point = '#intelligence-vs-time-per-task-chart .aa-point[data-model="tern-2"]';
    change({ selector: point, op: 'style', value: '--x:8.25;--y:61' });
    expect(one(point).dataset).toMatchObject({ x: '8.3 min', value: '61' });
  });
});

describe('what the real site does not say', () => {
  const signed = (kind = ''): string[] => textsOf(`${kind}[data-aa-sim]`);

  it('is signed as soon as the page is there', () => {
    expect(signedAtStart).toEqual(['heron-6']);
  });

  it('is signed, whether it was added or only changed', () => {
    const index = 'tr[data-model="tern-2"] > [data-column="intelligence-index"] > div';
    change(release, write(index, '61'));
    expect(all('[data-aa-sim]').map(({ dataset }) => dataset.model)).toEqual(['heron-6', 'tern-2']);
    change();
    expect(signed()).toEqual([]);
  });

  it('is all that is signed in a table with something unfolded', () => {
    const unfold = (): void => one('tr[data-model="heron-5"] button[aria-expanded]').click();
    unfold();
    change(write('tr[data-model="tern-2"] > [data-column="intelligence-index"] > div', '61'));
    expect(textsOf('tr[data-model="heron-5"] > [data-column="model"]')).toHaveLength(3);
    expect(all('[data-aa-sim]').map(({ dataset }) => dataset.model)).toEqual(['tern-2']);
    unfold();
  });

  it('gets into the box with the latest entries as one element', () => {
    const entry = copyOf(
      '[data-aa-entry]',
      write('[data-part="news"]', 'New article published · 4 May'),
      write('a > span', 'Heron 6 scores 91')
    );
    change({ ...entry, place: 'before' });
    expect(textsOf('.grid > [data-aa-entry] > a')).toEqual([
      'Heron 6 scores 91',
      ...['Heron 5 leads the index', 'Heron 5', 'Tern 2']
    ]);
    expect(signed()).toEqual(['New article published · 4 MayHeron 6 scores 91']);
  });

  it('is all that a copied day of the changelog keeps, and stands where its date belongs', () => {
    const day = (date: string): PageEdit =>
      copyOf('[data-aa-timeline] > div', write('h4', date), write('h3', `News of ${date}`));
    change(day('2 May'), day('4 May'));
    expect(textsOf('[data-aa-timeline] h4:not([hidden])')).toEqual(['4 May', '3 May', '2 May']);
    expect(textsOf('[data-aa-timeline] h3')).toEqual([
      'News of 4 May',
      ...['Heron 5 leads the index', 'Heron 5'],
      ...['News of 2 May', 'Tern 2']
    ]);
    expect(signed()).toHaveLength(2);
  });
});

describe('the leaderboard', () => {
  const rows = 'tbody tr';
  const names = (): string[] => textsOf(`${rows} [data-part="name"]`);
  const head = (column: string): HTMLElement => one(`thead [data-column="${column}"] > button`);
  const search = (text: string): void => {
    const field = one('[data-aa-board] input') as HTMLInputElement;
    field.value = text;
    field.dispatchEvent(new Event('input', { bubbles: true }));
  };

  it('starts with the best model, and has those without a number last', () => {
    expect(names()).toEqual(['Heron 5', 'Tern 2', 'Plover 7B', 'Tern Next']);
  });

  it('sorts by a column: falling, rising, then as before', () => {
    head('cost-per-task').click();
    expect(names()).toEqual(['Heron 5', 'Tern 2', 'Plover 7B', 'Tern Next']);
    head('cost-per-task').click();
    expect(names()).toEqual(['Plover 7B', 'Tern 2', 'Heron 5', 'Tern Next']);
    expect(head('cost-per-task').parentElement!.ariaSort).toBe('ascending');
    head('intelligence-index').click();
    expect(names()).toEqual(['Heron 5', 'Tern 2', 'Plover 7B', 'Tern Next']);
  });

  it('finds models and labs by what is typed', () => {
    search('tern');
    expect(names()).toEqual(['Tern 2', 'Tern Next']);
    search('heron labs');
    expect(names()).toEqual(['Heron 5']);
    search('nobody');
    expect(textsOf(rows)).toEqual(['No results.']);
    search('');
    expect(names()).toHaveLength(4);
  });

  it('unfolds the effort levels of a model', () => {
    const cells = (column: string): string[] =>
      textsOf(`tr[data-model="heron-5"] > [data-column="${column}"]`);
    one('tr[data-model="heron-5"] button[aria-expanded]').click();
    expect(cells('model').slice(1)).toEqual(['Max', 'Low']);
    expect(cells('cost-per-task')).toEqual(['', '$9.84', '$1.11']);
    one('tr[data-model="heron-5"] button[aria-expanded]').click();
    expect(cells('cost-per-task')).toEqual(['$9.84']);
  });

  it('takes a copied row in where its number belongs', () => {
    const row = copyOf(
      'tr[data-model="tern-2"]',
      write('[data-part="name"]', 'Tern 3'),
      write('[data-column="intelligence-index"] > div', '60'),
      write('[data-column="cost-per-task"] > div', '$0.05'),
      {
        selector: '[data-column="links"] a:first-child',
        op: 'link',
        value: 'https://artificialanalysis.ai/models/tern-3'
      }
    );
    expect(change(row)).toEqual([true]);
    expect(names()).toEqual(['Heron 5', 'Tern 3', 'Tern 2', 'Plover 7B', 'Tern Next']);
    expect(one(`${rows}[data-mw]`).dataset.model).toBe('tern-3');
    head('cost-per-task').click();
    expect(names()).toEqual(['Heron 5', 'Tern 2', 'Plover 7B', 'Tern 3', 'Tern Next']);
    change();
    expect(names()).toEqual(['Heron 5', 'Tern 2', 'Plover 7B', 'Tern Next']);
  });
});

import type { Articles } from './articles';
import { makeAxes } from './axis';
import type { Changelog } from './changelog';
import { articles } from './frame/articles';
import { makeBoard } from './frame/board';
import { cards } from './frame/cards';
import { changelog } from './frame/changelog';
import { changes } from './frame/changes';
import { charts } from './frame/charts';
import { makeFit, type Fit } from './frame/fit';
import { header } from './frame/header';
import { makeKit, type Kit } from './frame/kit';
import { leaderboard } from './frame/leaderboard';
import { model } from './frame/model';
import { makeNames } from './frame/names';
import { pickers } from './frame/pickers';
import { places } from './frame/places';
import { signs } from './frame/signs';
import { makeSorting, sortable } from './frame/sorting';
import { tabs } from './frame/tabs';
import type { Header } from './header';
import { ICONS } from './icons';
import type { Leaderboard } from './leaderboard';
import type { Lists } from './lists';
import type { ModelPage } from './model';
import { makeNumbers } from './numbers';
import type { Places } from './places';
import { makeRanks } from './ranks';

/** What the parts of the script need to know; a part whose data the page did not bring is left out. */
export interface ForScript {
  header?: Header;
  places: Places;
  articles?: Articles;
  changelog?: Changelog;
  model?: ModelPage;
  /** Empty on a page without charts. */
  lists: Lists;
  leaderboard?: Leaderboard;
  /** Whether there is a table with headings to sort it by. */
  isSortable: boolean;
}

/** As text that can stand inside a script element. */
const written = (data: unknown): string => JSON.stringify(data).replaceAll('<', '\\u003c');
const run = <Data>(part: (kit: Kit, data: Data) => void, data: Data | undefined): string =>
  data === undefined ? '' : `(${part})(kit,${written(data)});`;

/** What only a page with charts needs. */
type ForCharts = (kit: Kit, fit: Fit, lists: Lists, numbers: ReturnType<typeof makeNumbers>) => void;
const forCharts = (...parts: ForCharts[]): string =>
  parts.map((part) => `(${part})(kit,fit,lists,numbers);`).join('');
const chartScript = (lists: Lists): string =>
  Object.keys(lists).length
    ? `const lists=${written(lists)};const fit=(${makeFit})(kit,numbers,(${makeAxes})(),(${makeRanks})(),(${makeNames})());${forCharts(changes, charts, pickers)}`
    : '';

const tableScript = ({ isSortable, leaderboard: board }: ForScript): string =>
  isSortable
    ? `const sorting=(${makeSorting})(kit);${
        board
          ? `const all=${written(board)};(${leaderboard})(kit,sorting,numbers,(${makeBoard})(kit,sorting,numbers,all),all);`
          : `(${sortable})(kit,sorting,numbers);`
      }`
    : '';

/** The script of a page: the functions of ./frame as they are written there, each called with its data. */
export const scriptOf = (page: string, data: ForScript): string =>
  `{const kit=(${makeKit})(${written(ICONS)},${written(page)});const numbers=(${makeNumbers})();${run(header, data.header)}${run(places, data.places)}${run(tabs, null)}${run(cards, null)}${run(articles, data.articles)}${run(model, data.model)}${chartScript(data.lists)}${run(signs, null)}${tableScript(data)}${run(changelog, data.changelog)}}`;

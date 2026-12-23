import { aiBenchmarks } from '../benchmarks';
import { stopWaiting } from '../waiting';
import { escape } from './artificial-analysis/html';
import { simMark, whenRead } from './when-read';
import type { AiBenchmarks } from '@/contracts/mirror';

/*
 * epoch.ai draws the charts of its benchmarking hub with scripts. The numbers behind them are its open data (CC BY 4.0),
 * so the empty places are filled from the same tables: a chart over time, and the ranking below it.
 */

interface Result {
  name: string;
  org: string;
  /** '2026-12-21' */
  date: string;
  score: number;
}
interface Ranking {
  /** What the score is called. */
  label: string;
  /** '%' or nothing. */
  unit: string;
  results: Result[];
}

const HOUR = 3_600_000;
const NEWEST = 120;
let known: { at: number; data: Promise<AiBenchmarks> } | undefined;
function numbers(): Promise<AiBenchmarks> {
  if (!known || Date.now() - known.at > 6 * HOUR) {
    const data = aiBenchmarks();
    known = { at: Date.now(), data };
    data.catch(() => (known = undefined));
  }
  return known.data;
}

/** Which numbers a page of the hub is about. */
export function rankingFor(path: string, { models, benchmarks }: AiBenchmarks): Ranking | undefined {
  const page = path.replace(/\/$/, '');
  const slug = /^\/benchmarks\/([\w-]+)$/.exec(page)?.[1];
  const test = benchmarks.find(({ id }) => id === slug || id === `${slug}-private`);
  if (!test && page !== '/benchmarks' && page !== '/eci') return;
  const results = models
    .flatMap(({ name, lab, releasedAt, index, scores }) => {
      const score = test ? scores[test.id]?.score : index?.score;
      return score === undefined || !releasedAt
        ? []
        : [{ name, org: lab, date: new Date(releasedAt).toISOString().slice(0, 10), score }];
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, NEWEST);
  return results.length < 5
    ? undefined
    : { label: test?.name ?? 'ECI', unit: test?.unit === 'percent' ? '%' : '', results };
}

const STYLE = `
.mirror-epoch{grid-column:1/-1;width:100%;min-width:0;box-sizing:border-box;font-size:15px;line-height:1.4;margin:24px 0}
.mirror-epoch .plot{position:relative;height:320px;margin:12px 12px 34px 40px;border-left:1px solid #c9d1d1;border-bottom:1px solid #c9d1d1}
.mirror-epoch .tick{position:absolute;font-size:12px;color:#5b6b6b;white-space:nowrap}
.mirror-epoch .line{position:absolute;left:0;right:0;border-top:1px solid #e6ebeb}
.mirror-epoch .dot{position:absolute;width:24px;height:24px;margin:-12px;padding:7px;border:0;background:none;cursor:pointer}
.mirror-epoch .dot i{display:block;width:10px;height:10px;border-radius:50%;background:#00a5a6;opacity:.75}
.mirror-epoch .dot.new i{background:#0f2f2f;opacity:1}
.mirror-epoch .tip{position:absolute;z-index:2;max-width:220px;padding:8px 12px;border-radius:8px;background:#0f2f2f;color:#fff;font-size:13px;display:none}
.mirror-epoch table{width:100%;border-collapse:collapse}
.mirror-epoch th{padding:8px 6px;text-align:left;font-size:13px;font-weight:600;border-bottom:1px solid #c9d1d1;cursor:pointer;white-space:nowrap}
.mirror-epoch td{padding:10px 6px;border-bottom:1px solid #e6ebeb;vertical-align:top}
.mirror-epoch [data-part="date"]{white-space:nowrap}
.mirror-epoch td small{display:block;color:#5b6b6b}
.mirror-epoch .number{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.mirror-epoch [hidden]{display:none}
.mirror-epoch .more{margin:14px 0;padding:8px 18px;border:0;border-radius:999px;background:#eef2f2;color:#0f2f2f;font-weight:600;cursor:pointer}
${simMark('[data-part="name"]')}`;

/** Epoch's addresses are the names in small letters. */
const pageOf = (name: string): string =>
  `https://epoch.ai/models/${name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')}`;

export const drawRanking = ({ label, unit, results }: Ranking): string =>
  `<style>${STYLE}</style><div class="mirror-epoch" data-unit="${unit}"><div class="plot" role="img" aria-label="${escape(label)} by release date"></div><table><thead><tr><th>#</th><th>Model</th><th>Released</th><th class="number">${escape(label)}</th></tr></thead><tbody>${results
    .map(
      ({ name, org, date, score }, i) =>
        `<tr data-result><td data-part="rank">${i + 1}</td><td><a data-part="name" href="${pageOf(name)}">${escape(name)}</a><small data-part="org">${escape(org)}</small></td><td data-part="date">${date}</td><td class="number" data-part="score">${score}${unit}</td></tr>`
    )
    .join('')}</tbody></table><button type="button" class="more">Show all</button></div>`;

/** Runs in the page as its own text, so nothing from outside this function may be used in it. */
function ranking(): void {
  const box = document.querySelector<HTMLElement>('.mirror-epoch');
  const body = box?.querySelector('tbody');
  const plot = box?.querySelector<HTMLElement>('.plot');
  const more = box?.querySelector<HTMLElement>('.more');
  if (!box || !body || !plot || !more) return;
  const FIRST = 20;
  const { unit = '' } = box.dataset;
  const part = (row: Element, name: string): string =>
    row.querySelector(`[data-part="${name}"]`)?.textContent?.trim() ?? '';
  const scoreOf = (row: Element): number => parseFloat(part(row, 'score'));
  const dateOf = (row: Element): number => Date.parse(part(row, 'date'));
  const all = (): HTMLTableRowElement[] => [...body.rows];
  let isOpen = false;
  let [column, direction] = [3, -1];

  const order = (): void => {
    const value = (row: HTMLTableRowElement): number | string =>
      column === 1 ? part(row, 'name').toLowerCase() : column === 2 ? dateOf(row) : scoreOf(row);
    const rows = all().sort((a, b) => {
      const [x, y] = [value(a), value(b)];
      return (x < y ? -1 : x > y ? 1 : 0) * direction;
    });
    body.append(...rows);
    // The rank belongs to the score, however the table is sorted.
    const scores = rows.map(scoreOf);
    rows.forEach((row, i) => {
      const rank = row.querySelector('[data-part="rank"]');
      if (rank) rank.textContent = String(1 + scores.filter((score) => score > scores[i]).length);
      // One that its owners have added is what somebody looks for right now.
      row.hidden = !isOpen && i >= FIRST && !row.hasAttribute('data-mw');
    });
    more.hidden = isOpen || rows.length <= FIRST;
  };

  const draw = (): void => {
    const rows = all().filter((row) => dateOf(row) && !Number.isNaN(scoreOf(row)));
    const [dates, scores] = [rows.map(dateOf), rows.map(scoreOf)];
    const [from, to] = [Math.min(...dates), Math.max(...dates)];
    const top = unit === '%' ? 100 : Math.ceil(Math.max(...scores) / 10) * 10;
    const least = Math.min(...scores);
    // Where everybody is good by now, the points would lie on top of each other below the ceiling.
    const low = unit === '%' ? (least > 60 ? 60 : 0) : Math.floor(least / 10) * 10;
    plot.replaceChildren();
    const add = (kind: string, text: string, css: string): HTMLElement => {
      const element = document.createElement('span');
      element.className = kind;
      element.textContent = text;
      element.style.cssText = css;
      plot.append(element);
      return element;
    };
    for (let i = 0; i <= 4; i++) {
      const y = 100 - i * 25;
      add('line', '', `top:${y}%`);
      add(
        'tick',
        `${Math.round(low + ((top - low) * i) / 4)}${unit}`,
        `right:100%;top:${y}%;transform:translate(-6px,-50%)`
      );
    }
    for (let i = 0; i <= 3; i++)
      add(
        'tick',
        new Date(from + ((to - from) * i) / 3).toLocaleDateString('en-US', {
          month: 'short',
          year: 'numeric'
        }),
        `left:${3 + i * 31.3}%;top:100%;transform:translate(-50%,10px)`
      );
    const tip = add('tip', '', '');
    rows.forEach((row, i) => {
      const x = 3 + ((dates[i] - from) / (to - from || 1)) * 94;
      const y = 100 - ((scores[i] - low) / (top - low || 1)) * 100;
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = row.hasAttribute('data-mw') ? 'dot new' : 'dot';
      dot.ariaLabel = `${part(row, 'name')}, ${part(row, 'score')}`;
      dot.style.cssText = `left:${x}%;top:${y}%`;
      dot.append(document.createElement('i'));
      dot.addEventListener('click', () => {
        tip.textContent = `${part(row, 'name')} (${part(row, 'org')}): ${part(row, 'score')}, ${part(row, 'date')}`;
        tip.style.cssText = `display:block;top:calc(${y}% + ${y > 60 ? -70 : 14}px);${x > 50 ? `right:${100 - x}%` : `left:${x}%`}`;
      });
      plot.append(dot);
    });
  };
  const show = (): void => {
    order();
    draw();
  };

  more.addEventListener('click', () => {
    isOpen = true;
    order();
  });
  [...box.querySelectorAll('th')].forEach((head, i) =>
    head.addEventListener('click', () => {
      const wanted = i || 3;
      direction = wanted === column ? -direction : wanted === 1 ? 1 : -1;
      column = wanted;
      order();
    })
  );
  show();
  // Changes its owners have made come after this script, or later with a message.
  addEventListener('DOMContentLoaded', show);
  addEventListener('message', ({ source, data }) => {
    if (source === parent && (data as { type?: string } | null)?.type === 'mirror:edit') show();
  });
}

/** Where the numbers wait until the page has been read. */
const DATA = 'mirror-epoch';

export async function fillEpoch(html: string, url: string): Promise<string | undefined> {
  const { pathname } = new URL(url);
  if (!/^\/(benchmarks|eci)(\/|$)/.test(pathname) || /^\/benchmarks\/(search|reviews|about)/.test(pathname))
    return;
  const found = rankingFor(pathname, await numbers());
  if (!found) return;
  const markup = `<div id="${DATA}" hidden>${drawRanking(found)}</div>`;
  return html.replace(/<\/body>/i, (end) => markup + end);
}

export function epoch(document: Document): string {
  const data = document.getElementById(DATA);
  const markup = data?.innerHTML;
  data?.remove();
  const head = document.querySelector('.benchmark-body-top');
  const chart = document.querySelector('.generic-benchmark-chart, .new-viz-container');
  if (markup && (head || chart)) {
    if (head) head.insertAdjacentHTML('afterend', `<section class="section-content">${markup}</section>`);
    else if (chart) chart.innerHTML = markup;
  }
  // What only sets up a chart that is not drawn here does nothing.
  for (const empty of document.querySelectorAll('.new-viz-container'))
    if (!empty.querySelector('.mirror-epoch')) empty.remove();
  stopWaiting(document);
  return markup ? whenRead(`(${ranking})()`) : '';
}

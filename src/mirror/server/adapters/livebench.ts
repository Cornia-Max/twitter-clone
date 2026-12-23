import { absolute } from '../css';
import { request } from '../http';
import { escape } from './artificial-analysis/html';
import { whenRead } from './when-read';

/*
 * livebench.ai is an empty page whose script fetches the results as tables. They are public files of the site (its
 * robots.txt allows all of it, the results are CC BY 4.0), so the page is put together here from the same files.
 */

interface Info {
  name: string;
  org: string;
  open: boolean;
}
interface Row extends Info {
  id: string;
  /** One per category, in their order. Nothing where the site has no result. */
  scores: (number | null)[];
  /** What all tasks of a category cost together, and how many there were. */
  costs: ([number, number] | null)[];
}
export interface LiveBench {
  date: string;
  releases: string[];
  categories: string[];
  weights: number[];
  rows: Row[];
}

type Table = Record<string, string>[];
export function parseTable(csv: string): Table {
  const [head, ...lines] = csv.trim().split(/\r?\n/);
  const names = head.split(',');
  return lines
    .filter((line) => line.trim())
    .map((line) => {
      const values = line.split(',');
      return Object.fromEntries(names.map((name, i) => [name, values[i]?.trim() ?? '']));
    });
}
const numberIn = (text: string | undefined): number | null =>
  text && Number.isFinite(Number(text)) ? Number(text) : null;

/** What the site's own script knows about its models. It is only read as text. */
function infoOf(script: string, id: string): Info | undefined {
  const start = script.indexOf(`"${id}":{`);
  if (start < 0) return;
  const text = script.slice(start, start + 700);
  const own = text.slice(0, text.indexOf('}') + 1);
  const name = /displayName:"([^"]+)"/.exec(own)?.[1];
  return (
    (name && {
      name,
      org: /organization:"([^"]+)"/.exec(own)?.[1] ?? 'Other',
      open: /openweight:!0/.test(own)
    }) ||
    undefined
  );
}

/** The dates of its releases, newest last, as the script lists them. */
export const releasesIn = (script: string): string[] =>
  [...(/\[("20\d{6}"(?:,"20\d{6}")*)\]/.exec(script)?.[1] ?? '').matchAll(/20\d{6}/g)].map(([date]) => date);

export function readLiveBench(
  script: string,
  results: string,
  cost: string,
  categories: Record<string, unknown>
): Omit<LiveBench, 'date' | 'releases'> {
  const { _overall_weights: weights = {}, ...groups } = categories as Record<string, string[]> & {
    _overall_weights?: Record<string, number>;
  };
  const names = Object.keys(groups);
  const costOf = new Map(parseTable(cost).map((row) => [row.model, row]));
  const rows = parseTable(results).flatMap((row): Row[] => {
    const info = infoOf(script, row.model);
    if (!info) return [];
    const spent = costOf.get(row.model);
    return [
      {
        ...info,
        id: row.model,
        scores: names.map((name) => {
          const values = groups[name].map((task) => numberIn(row[task])).filter((value) => value !== null);
          return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
        }),
        costs: names.map((name) => {
          const task = groups[name][0];
          const [total, count] = [numberIn(spent?.[task]), numberIn(spent?.[`nq_${task}`])];
          return total !== null && count ? [total, count] : null;
        })
      }
    ];
  });
  return { categories: names, weights: names.map((name) => weights[name] ?? 1), rows };
}

const inWords = (date: string): string => `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;

/** Runs in the page as its own text, so nothing from outside this function may be used in it. */
function board({ rows, weights, categories }: LiveBench): void {
  const HEAT = [0.24, 0.17, 0.115, 0.07, 0.035].map((alpha) => `rgba(47,84,235,${alpha})`);
  const all = <Kind extends HTMLElement>(selector: string): Kind[] => [
    ...document.querySelectorAll<Kind>(selector)
  ];
  const body = document.querySelector<HTMLTableSectionElement>('.lb-tbl tbody')!;
  const lines = new Map(all<HTMLTableRowElement>('.lb-tbl tbody tr').map((tr) => [tr.dataset.model!, tr]));
  const heads = all<HTMLTableCellElement>('.lb-tbl th[data-key]');
  const search = document.querySelector<HTMLInputElement>('.lb-search input')!;
  const org = document.querySelector<HTMLSelectElement>('.lb-org-select')!;
  const [open, showOrg] = ['open', 'org'].map((name) =>
    document.querySelector<HTMLElement>(`[data-switch="${name}"]`)!
  );
  const chips = all('[data-category]');
  let chosen = new Set<number>();
  let key = 'overall';
  let direction = -1;
  const isOn = (button: HTMLElement): boolean => button.getAttribute('aria-pressed') === 'true';

  const paint = (): void => {
    const picked = categories.map((_, i) => i).filter((i) => !chosen.size || chosen.has(i));
    const valueOf = (row: (typeof rows)[number], name: string): number | string | null => {
      if (name === 'model') return row.name.toLowerCase();
      if (name === 'org') return row.org.toLowerCase();
      if (name !== 'overall' && name !== 'cost') return row.scores[Number(name)];
      const known = picked.filter((i) => row.scores[i] !== null);
      const weight = known.reduce((sum, i) => sum + weights[i], 0);
      const overall = weight ? known.reduce((sum, i) => sum + row.scores[i]! * weights[i], 0) / weight : null;
      if (name === 'overall') return overall;
      const spent = picked.map((i) => row.costs[i]).filter((one) => one !== null);
      const tasks = spent.reduce((sum, [, count]) => sum + count, 0);
      return tasks && overall
        ? (spent.reduce((sum, [total]) => sum + total, 0) / tasks / overall) * 100
        : null;
    };
    const words = search.value.trim().toLowerCase();
    const shown = rows
      .filter(
        (row) =>
          (!isOn(open) || row.open) &&
          (!org.value || row.org === org.value) &&
          (row.name.toLowerCase().includes(words) || row.id.includes(words))
      )
      .map((row) => ({ row, value: valueOf(row, key) }))
      .sort((a, b) => {
        if (a.value === null) return 1;
        if (b.value === null) return -1;
        return (a.value < b.value ? -1 : a.value > b.value ? 1 : 0) * direction;
      })
      .map(({ row }) => row);

    // With one category chosen its own column says the same as the overall one.
    const isHidden = (name: string): boolean =>
      name === 'org'
        ? !isOn(showOrg)
        : name === 'overall'
          ? chosen.size === 1
          : /^\d+$/.test(name) && !picked.includes(Number(name));
    for (const line of lines.values()) line.style.display = 'none';
    for (const row of shown) {
      const line = lines.get(row.id)!;
      line.style.display = '';
      body.append(line);
    }
    for (const head of heads) {
      const name = head.dataset.key!;
      head.style.display = isHidden(name) ? 'none' : '';
      head.querySelector('.arr')?.remove();
      if (name === key) {
        const arrow = document.createElement('span');
        arrow.className = 'arr';
        arrow.textContent = direction < 0 ? '▼' : '▲';
        head.querySelector('.th-h')!.append(arrow);
      }
      const isScore = name === 'overall' || /^\d+$/.test(name);
      const best = isScore
        ? shown
            .filter((row) => valueOf(row, name) !== null)
            .sort((a, b) => Number(valueOf(b, name)) - Number(valueOf(a, name)))
        : [];
      for (const row of rows) {
        const cell = lines.get(row.id)!.cells[head.cellIndex];
        cell.style.display = head.style.display;
        if (name === 'model' || name === 'org') continue;
        const value = valueOf(row, name) as number | null;
        cell.textContent = value === null ? '—' : name === 'cost' ? `$${value.toFixed(3)}` : value.toFixed(1);
        cell.style.background = HEAT[best.indexOf(row)] ?? '';
      }
    }
  };

  for (const head of heads)
    head.addEventListener('click', () => {
      const name = head.dataset.key!;
      direction = name === key ? -direction : ['model', 'org', 'cost'].includes(name) ? 1 : -1;
      key = name;
      paint();
    });
  for (const button of [open, showOrg])
    button.addEventListener('click', () => {
      button.setAttribute('aria-pressed', String(!isOn(button)));
      paint();
    });
  for (const chip of chips)
    chip.addEventListener('click', () => {
      const index = Number(chip.dataset.category);
      if (index < 0) chosen = new Set();
      else if (!chosen.delete(index)) chosen.add(index);
      for (const other of chips) {
        const own = Number(other.dataset.category);
        other.setAttribute('aria-pressed', String(own < 0 ? !chosen.size : chosen.has(own)));
      }
      key = chosen.size === 1 ? String([...chosen][0]) : 'overall';
      direction = -1;
      paint();
    });
  search.addEventListener('input', paint);
  org.addEventListener('change', paint);
  paint();
}

/** The page as the site's script would have built it, with its own class names. */
export function drawLiveBench(data: LiveBench): string {
  const { date, releases, categories, weights, rows } = data;
  const chip = (attributes: string, label: string, isOn = false): string =>
    `<button type="button" class="lb-chip" ${attributes} aria-pressed="${isOn}">${escape(label)}</button>`;
  const head = (key: string, label: string, kind = ''): string =>
    `<th class="${kind}" data-key="${key}"><span class="th-h"><span class="th-t">${label}</span></span></th>`;
  const orgs = [...new Set(rows.map(({ org }) => org))].sort();
  const special = categories.flatMap((name, i) => (weights[i] === 1 ? [] : [`${name} ×${weights[i]}`]));
  const link = (href: string, label: string): string =>
    `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  return `<nav class="lb-nav" aria-label="Primary"><div class="lb-nav-in"><div class="lb-brand"><a href="https://livebench.ai/"><span class="lb-pulse"></span>LiveBench 2.0</a><span aria-hidden="true">-</span>${link('https://abacus.ai', 'Abacus AI')}</div><div class="lb-links"><a href="#lb-leaderboard">Leaderboard</a>${link('https://arxiv.org/abs/2406.19314', 'Paper')}</div></div></nav>
<header class="lb-hero"><div class="lb-wrap"><p class="lb-eyebrow">LiveBench 2.0</p><h1>A challenging, contamination-free long-horizon AI benchmark.</h1><p class="sub">We give models real work (decks, research reports, bug fixes, apps that run for hours) and grade what they hand back.</p><p class="lb-tl-note" style="max-width:62ch">Last updated <b>${inWords(date)}</b> — the latest of ${releases.length} releases. <span style="color:var(--live)">● live</span></p></div></header>
<section class="lb-section" id="lb-leaderboard"><div class="lb-wrap"><div class="lb-sec-head"><span class="lb-sec-no">01</span><h2>Leaderboard</h2></div><p class="lb-sec-sub">Overall + every suite, sortable.</p>
<div class="lb-controls"><div class="lb-search"><input type="text" placeholder="Search models…" aria-label="Search models"></div>${chip('data-switch="open"', 'Open weights')}${chip('data-switch="org"', 'Show org')}<select class="lb-org-select" aria-label="Filter by organization"><option value="">All organizations</option>${orgs.map((org) => `<option value="${escape(org)}">${escape(org)}</option>`).join('')}</select></div>
<div class="lb-cats"><span class="lb-cats-label">Category</span>${chip('data-category="-1"', 'All', true)}${categories.map((name, i) => chip(`data-category="${i}"`, name)).join('')}</div>
<div class="lb-tbl-scroll"><table class="lb-tbl"><thead><tr><th class="l" style="width:30px" aria-hidden="true"></th>${head('model', 'Model', 'l mdl-col')}${head('org', 'Org', 'l org-col')}${head('overall', 'Overall')}${categories.map((name, i) => head(String(i), escape(name), 'sub')).join('')}${head('cost', 'Cost per<br>successful&nbsp;task', 'grp wrap2')}</tr></thead><tbody>${rows
    .map(
      ({ id, name, org, open }) =>
        `<tr class="row" data-model="${escape(id)}"><td class="l lb-rank"></td><td class="l mdl-col"><div class="lb-mdl"><span class="nm">${escape(name)}</span>${open ? '<span class="opn">open</span>' : ''}</div></td><td class="l org-col">${escape(org)}</td><td class="lb-ovr"></td>${categories.map(() => '<td class="lb-cat"></td>').join('')}<td class="lb-cost-col"></td></tr>`
    )
    .join('')}</tbody></table></div></div></section>
<footer class="lb-footer"><div class="lb-wrap"><span>LiveBench 2.0 · sponsored by Abacus.AI · results licensed ${link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0')}.</span><span class="mono" style="color:var(--faint)">Overall = ${special.length ? `weighted mean of the suites with a score (${escape(special.join(', '))}, the rest ×1)` : 'mean of the suites with a score'} · one run per suite</span></div></footer>`;
}

/** Where the page waits for its adapter, which has to run after the scripts are gone. */
const DATA = 'mirror-livebench';

/** The page's markup with its results in it, or nothing if the site keeps them in another way by now. */
export async function fillLiveBench(html: string, url: string): Promise<string | undefined> {
  const source = /<script[^>]+src="([^"]*\/main\.[^"]+\.js)"/.exec(html)?.[1];
  const address = source && absolute(source, url);
  if (!address) return;
  const read = async (file: string, maxBytes = 1_000_000): Promise<string> => {
    const answer = await request(file, { maxBytes, timeoutMs: 8000 });
    return answer.status === 200 ? answer.text() : '';
  };
  const script = await read(address, 4_000_000);
  const releases = releasesIn(script);
  const date = releases.at(-1);
  if (!date) return;
  const [results, cost, categories] = await Promise.all(
    ['table.csv', 'cost.csv', 'categories.json'].map((file) =>
      read(new URL(`/data/${date}/${file}`, address).href)
    )
  );
  if (!results.startsWith('model,') || !categories) return;
  const data: LiveBench = {
    date,
    releases,
    ...readLiveBench(script, results, cost || 'model', JSON.parse(categories))
  };
  if (!data.rows.length) return;
  const json = JSON.stringify(data).replaceAll('<', '\\u003c');
  return html.replace(
    /<div id="root"><\/div>/,
    () =>
      `<div id="root">${drawLiveBench(data)}</div><script type="application/json" id="${DATA}">${json}</script>`
  );
}

export function liveBench(document: Document): string {
  const data = document.getElementById(DATA)?.textContent;
  return data ? whenRead(`(${board})(${data.replaceAll('<', '\\u003c')})`) : '';
}

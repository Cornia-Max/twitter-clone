import { escape } from './artificial-analysis/html';
import { simMark, whenRead } from './when-read';

/* swebench.com brings all its results along as JSON and leaves it to a script to make a table of them. */

interface Result {
  name: string;
  model_display?: string | null;
  agent?: string | null;
  resolved: number | string;
  date?: string | null;
  instance_cost?: number | null;
  logo?: string[] | null;
  site?: string | null;
  trajs_docent?: string | false | null;
  reasoning_effort?: string | null;
  os_model?: boolean | null;
  checked?: boolean | null;
  tags?: string[] | null;
  warning?: string | null;
  'mini-swe-agent_version'?: string | null;
}
interface Board {
  name: string;
  results: Result[];
}

const MINI = 'mini-SWE-agent';
/** The boards on which the site can show nothing but the runs of its own agent. */
const WITH_CHOICE = 'Verified';

const attribute = (value: unknown): string => escape(String(value ?? ''));
const external = (url: string): string =>
  /^https?:/.test(url)
    ? `<a href="${attribute(url)}" target="_blank" rel="noopener noreferrer"><i class="fas fa-external-link-alt"></i></a>`
    : '<span class="text-muted">-</span>';
const shownName = (result: Result): string =>
  result.model_display || result.name.replace(/\s*\((?:\d{8}|\d{4}-\d{2}-\d{2})\)/g, '').trim();
const orgOf = ({ tags, name }: Result): string =>
  tags?.find((tag) => tag.startsWith('Org: '))?.slice(5) ?? name;

const heading = (label: string, kind = '', type = 'number'): string =>
  `<th class="sortable ${kind}" data-type="${type}">${label}</th>`;
const cell = (value: unknown, html: string, kind = ''): string =>
  `<td class="${kind}" data-value="${attribute(value)}">${html}</td>`;

function modelCell(result: Result, withHarness: boolean): string {
  const name = shownName(result);
  const parts = [`<span class="model-name fw-medium">${attribute(name)}</span>`];
  if (result.reasoning_effort)
    parts.push(
      `<span class="model-effort" title="Reasoning effort">${attribute(result.reasoning_effort)}</span>`
    );
  if (result.os_model)
    parts.push(
      '<span class="model-tag model-tag-open" title="Open-weights model"><i class="fa-solid fa-lock-open"></i></span>'
    );
  if (!withHarness && result.checked)
    parts.push(
      '<span class="model-tag model-tag-verified" title="Checked by the SWE-bench team"><i class="fa-solid fa-circle-check"></i></span>'
    );
  return cell(name.toLowerCase(), `<div class="model-cell-inner">${parts.join('')}</div>`, 'model-cell');
}

/** One table the way the site draws it. Only runs of its own agent come with costs and a version. */
function table(id: string, all: Result[], withHarness: boolean): string {
  const results = all
    .filter(({ warning }) => !warning)
    .map((result) => ({ ...result, score: Number(result.resolved) || 0 }))
    .sort((a, b) => b.score - a.score);
  const best = results[0]?.score || 100;
  const rows = results.map((result, index) => {
    const { score, agent, date, site } = result;
    const cost = result.instance_cost || 0;
    const version = result['mini-swe-agent_version'] ?? '';
    const width = ((score / best) * 100).toFixed(1);
    const logos = (result.logo ?? [])
      .map((logo) => `<img src="${attribute(logo)}" alt="" class="org-logo" loading="lazy">`)
      .join('');
    const cells = [
      modelCell(result, withHarness),
      cell(
        (agent ?? '').toLowerCase(),
        `<span class="agent-name">${attribute(agent || '—')}</span>`,
        'agent-cell'
      ),
      cell(
        score,
        `<span class="resolved-meter"><span class="resolved-value">${score.toFixed(2)}</span><span class="resolved-track"><span class="resolved-fill" style="width:${width}%"></span></span></span>`,
        'resolved-cell'
      ),
      ...(withHarness
        ? [
            cell(cost, `<span class="number">${cost ? `$${cost.toFixed(2)}` : ''}</span>`, 'text-right'),
            cell(
              result.trajs_docent ? 1 : 0,
              external(result.trajs_docent || ''),
              'centered-text text-center'
            )
          ]
        : []),
      cell(orgOf(result).toLowerCase(), `<div class="org-logos">${logos}</div>`, 'org-cell'),
      cell(date, `<span class="label-date text-muted">${attribute(date)}</span>`),
      withHarness
        ? cell(version, `<span class="text-muted font-mono">${attribute(version || '-')}</span>`)
        : cell(site ? 1 : 0, external(site ?? ''), 'centered-text text-center')
    ];
    return `<tr><td class="rank-cell">${index + 1}</td>${cells.join('')}</tr>`;
  });
  const widths = ['rank', '', 'agent', 'resolved', ...(withHarness ? ['cost', 'trajs'] : []), 'org', 'date'];
  const headings = [
    heading('Model', 'col-model', 'text'),
    heading('Agent', 'col-agent', 'text'),
    heading('% Resolved', 'col-resolved sort-active sort-desc'),
    ...(withHarness ? [heading('Avg. $'), heading('Trajs')] : []),
    heading('Org', 'col-org', 'text'),
    heading('Date', '', 'date'),
    withHarness ? heading('Release', '', 'text') : heading('Site')
  ];
  const columns = [...widths, withHarness ? 'release' : 'site']
    .map((width) => (width ? `<col class="cw-${width}">` : '<col>'))
    .join('');
  return `<div class="tabcontent" id="board-${id}"><div class="table-responsive"><table class="table scrollable data-table" data-harness="${withHarness}"><colgroup>${columns}</colgroup><thead><tr><th class="col-rank">#</th>${headings.join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div></div>`;
}

/** Runs in the page as its own text, so nothing from outside this function may be used in it. */
function boards(): void {
  const toggle = document.querySelector<HTMLInputElement>('#bash-only-toggle');
  const wrapper = document.querySelector<HTMLElement>('#bash-only-toggle-wrapper');
  const tabs = [...document.querySelectorAll<HTMLElement>('.tablinks')];
  const open = (name: string): void => {
    const only = document.getElementById(`board-${name}-mini`);
    if (wrapper) wrapper.style.display = only ? '' : 'none';
    const shown = only && toggle?.checked ? only : document.getElementById(`board-${name}`);
    for (const board of document.querySelectorAll<HTMLElement>('#leaderboard-container .tabcontent')) {
      board.classList.toggle('active', board === shown);
      board.style.display = board === shown ? 'block' : 'none';
    }
    for (const tab of tabs) tab.classList.toggle('active', tab.dataset.leaderboard === name);
  };
  for (const tab of tabs) tab.addEventListener('click', () => open(tab.dataset.leaderboard!));
  toggle?.addEventListener('change', () =>
    open(tabs.find((tab) => tab.classList.contains('active'))?.dataset.leaderboard ?? 'Verified')
  );
  for (const heading of document.querySelectorAll<HTMLTableCellElement>('#leaderboard-container th.sortable'))
    heading.addEventListener('click', () => {
      const { type } = heading.dataset;
      const isActive = heading.classList.contains('sort-active');
      const isUp = isActive ? !heading.classList.contains('sort-asc') : type === 'text';
      for (const other of heading.parentElement!.children)
        other.classList.remove('sort-active', 'sort-asc', 'sort-desc');
      heading.classList.add('sort-active', isUp ? 'sort-asc' : 'sort-desc');
      const body = heading.closest('table')!.tBodies[0];
      const valueOf = (row: HTMLTableRowElement): string => row.cells[heading.cellIndex].dataset.value ?? '';
      const rows = [...body.rows].sort((a, b) => {
        const order =
          type === 'number' ? Number(valueOf(a)) - Number(valueOf(b)) : valueOf(a).localeCompare(valueOf(b));
        return isUp ? order : -order;
      });
      body.append(...rows);
    });
  /** A row its owners have added is a copy of another one: its values follow its words, and its score gives it its place. */
  const settle = (): void => {
    for (const row of document.querySelectorAll<HTMLTableRowElement>('#leaderboard-container tr[data-mw]')) {
      if (row.hasAttribute('data-settled')) continue;
      row.dataset.settled = '';
      const body = row.closest('tbody')!;
      const scoreIn = (one: HTMLTableRowElement): number =>
        Number(one.querySelector('.resolved-value')?.textContent) || 0;
      const own = scoreIn(row);
      for (const cell of row.cells) cell.dataset.value = cell.textContent?.trim().toLowerCase() ?? '';
      const runs = row.querySelector('.centered-text');
      if (runs && !runs.children.length) runs.textContent = '-';
      const fill = row.querySelector<HTMLElement>('.resolved-fill');
      const others = [...body.rows].filter((other) => other !== row);
      if (fill) fill.style.width = `${Math.min(100, (own / Math.max(own, ...others.map(scoreIn))) * 100)}%`;
      const next = others.find((other) => scoreIn(other) < own);
      if (next) next.before(row);
      else body.append(row);
      [...body.rows].forEach((one, i) => (one.cells[0].textContent = String(i + 1)));
    }
  };
  settle();
  addEventListener('DOMContentLoaded', settle);
  addEventListener('message', ({ source, data }) => {
    if (source === parent && (data as { type?: string } | null)?.type === 'mirror:edit') settle();
  });
  if (toggle) toggle.checked = true;
  open('Verified');
}

export function sweBench(document: Document): string {
  const place = document.querySelector('#leaderboard-container');
  const data = document.querySelector('#leaderboard-data');
  if (!place || !data) return '';
  const all = JSON.parse(data.textContent ?? '') as Board[];
  data.remove();
  place.innerHTML = all
    .map(({ name, results }) => {
      const mini = results.filter(({ agent }) => agent === MINI);
      const whole = table(name, results, mini.length === results.length);
      return name === WITH_CHOICE ? table(`${name}-mini`, mini, true) + whole : whole;
    })
    .join('');
  // Charts of chosen runs and filters by facet are the work of the site's own code; without it they would be dead.
  for (const control of document.querySelectorAll('#compare-btn, .filter-menu-container')) control.remove();
  document.head?.insertAdjacentHTML('beforeend', `<style>${simMark('.model-name')}</style>`);
  return whenRead(`(${boards})()`);
}

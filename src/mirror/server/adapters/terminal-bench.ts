import { stopWaiting } from '../waiting';
import { escape } from './artificial-analysis/html';
import { readFlight, type Props, type Value } from './flight';
import { whenRead } from './when-read';

/* tbench.ai sends its results along in the page's own data and shows grey bars until a script has drawn them. */

const propsOf = (value: Value): Props =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
const labelled = (value: Value): string => {
  const { label, url } = propsOf(value);
  const text = escape(String(label ?? '—'));
  return typeof url === 'string' && url.startsWith('https:')
    ? `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer" class="hover:underline">${text}</a>`
    : text;
};
/** Next.js writes a dollar sign twice where it could be taken for one of its references. */
const shown = (value: Value): string => escape(String(value ?? '—').replace(/^\$\$/, '$'));

/** The list of results, wherever among the page's data it is. */
function resultsIn(value: Value, depth = 0): Props[] {
  if (typeof value !== 'object' || value === null || depth > 8) return [];
  if (!Array.isArray(value) && Array.isArray(value.rows)) {
    const rows = value.rows.map(propsOf);
    if (typeof propsOf(rows[0]?.metrics).accuracy === 'number') return rows;
  }
  for (const part of Object.values(value)) {
    const found = resultsIn(part, depth + 1);
    if (found.length) return found;
  }
  return [];
}

/** Runs in the page as its own text, so nothing from outside this function may be used in it. */
function sorting(): void {
  const table = document.querySelector<HTMLTableElement>('table[data-mirror-results]');
  const heads = [...(table?.tHead?.rows[0].cells ?? [])];
  let [column, direction] = [0, 1];
  for (const head of heads) {
    head.style.cursor = 'pointer';
    head.addEventListener('click', () => {
      const body = table!.tBodies[0];
      const valueOf = (row: HTMLTableRowElement): string => row.cells[head.cellIndex].dataset.value ?? '';
      const isNumber = [...body.rows].every(
        (row) => valueOf(row) !== '' && !Number.isNaN(Number(valueOf(row)))
      );
      // The best come first: high rates and low ranks, costs and names from A.
      direction =
        column === head.cellIndex ? -direction : /rate|tokens/i.test(head.textContent ?? '') ? -1 : 1;
      column = head.cellIndex;
      const order = (a: HTMLTableRowElement, b: HTMLTableRowElement): number =>
        isNumber ? Number(valueOf(a)) - Number(valueOf(b)) : valueOf(a).localeCompare(valueOf(b));
      body.append(...[...body.rows].sort((a, b) => order(a, b) * direction));
      for (const other of heads) other.removeAttribute('aria-sort');
      head.setAttribute('aria-sort', direction > 0 ? 'ascending' : 'descending');
    });
  }
}

export function terminalBench(document: Document): string {
  const flight = readFlight(document);
  const table = [...document.querySelectorAll('table')].find((one) =>
    /resolution rate/i.test(one.querySelector('thead')?.textContent ?? '')
  );
  const body = table?.querySelector('tbody');
  const pattern = body?.querySelector('tr');
  const results =
    flight && pattern
      ? resultsIn(
          flight
            .components()
            .filter(({ name }) => /Hydration|HomeView|Leaderboard/.test(name))
            .map(({ props }) => flight.read(props))
        )
      : [];
  if (table && body && pattern && results.length) {
    const kinds = [...pattern.querySelectorAll('td')].map((cell) => cell.getAttribute('class') ?? '');
    const line = pattern.getAttribute('class') ?? '';
    body.innerHTML = results
      .map((result) => {
        const [metadata, metrics] = [propsOf(result.metadata), propsOf(result.metrics)];
        const rate = Number(metrics.accuracy);
        const margin = Number(metrics.accuracy_ci95_half_width);
        const effort = metadata.reasoning_effort;
        const cells: [Value, string, string?][] = [
          [result.rank, shown(result.rank), 'text-align:right'],
          [
            propsOf(metadata.model_display).label,
            `<span class="font-medium">${labelled(metadata.model_display)}</span>${effort ? ` <span class="text-muted-foreground">${shown(effort)}</span>` : ''}`
          ],
          [propsOf(metadata.agent_display).label, labelled(metadata.agent_display)],
          [
            rate,
            `<div class="flex min-w-52 items-center gap-3"><span class="shrink-0" style="min-width:7rem"><b>${rate.toFixed(1)}%</b>${margin ? ` ± ${margin.toFixed(1)}%` : ''}</span><span class="bg-muted h-3 min-w-0 flex-1" style="display:block"><span style="display:block;height:100%;width:${rate}%;background:currentColor"></span></span></div>`
          ],
          [metrics.total_cost_usd, shown(metrics.display_cost), 'text-align:right'],
          [metrics.total_tokens, shown(metrics.display_total_tokens), 'text-align:right']
        ];
        return `<tr data-slot="table-row" class="${line}">${cells
          .map(
            ([value, html, style = ''], i) =>
              `<td data-slot="table-cell" class="${kinds[i] ?? ''}" style="${style}" data-value="${escape(String(value ?? ''))}">${html}</td>`
          )
          .join('')}</tr>`;
      })
      .join('');
    table.setAttribute('data-mirror-results', '');
  }
  stopWaiting(document);
  return whenRead(`(${sorting})()`);
}

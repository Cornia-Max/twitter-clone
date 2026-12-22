import type { Flight, Value } from '../flight';
import { isRecord, textAt } from './sources';

const INDEX = 'artificial-analysis-intelligence-index';
const last = (path: string | null | undefined): string => path?.split('/').at(-1) ?? '';

/** The lines of a list among the elements in the data of the page. */
function linesOf(value: Value): string[] {
  if (!Array.isArray(value)) return [];
  const [, tag, , props] = value;
  if (tag === 'li' && isRecord(props)) return [String(props.children)];
  return (isRecord(props) ? [props.children] : value).flatMap(linesOf);
}

/** Says next to a badge or a rank what the page shows when the pointer is on it. */
export function fillTips(document: Document, flight: Flight): void {
  const components = flight.components();
  const changes = flight.read(
    components.find(({ name }) => name === 'EvaluationChangeIndicatorProvider')?.props.value
  );
  for (const badge of document.querySelectorAll('span.cursor-default[data-state]')) {
    const link = badge.parentElement?.querySelector('a[href*="/evaluations/"]');
    const change = isRecord(changes) && changes[link ? last(link.getAttribute('href')) : INDEX];
    if (isRecord(change)) badge.setAttribute('data-aa-tip', textAt(change, 'description'));
  }

  const lists = components
    .filter(({ name }) => name === 'TooltipContent')
    .map(({ props }) => linesOf(flight.read(props.children)))
    .filter(({ length }) => length);
  const ranks = [...document.querySelectorAll('button[data-state]')].filter(({ textContent }) =>
    /^#\d+ \/ \d+$/.test(textContent ?? '')
  );
  if (lists.length === ranks.length)
    ranks.forEach((rank, i) => rank.setAttribute('data-aa-tip', lists[i].join('\n')));
}

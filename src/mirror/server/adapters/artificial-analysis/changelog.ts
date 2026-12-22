import type { Flight } from '../flight';
import { textAt } from './sources';

/** What the page says when no entry is left. */
export interface Changelog {
  title: string;
  description: string;
  clear: string;
}

/** A provider's entry names the models it offers now, each with a link that tells what kind of model it is. */
const KINDS: [topic: string, path: RegExp][] = [
  ['Video', /video/],
  ['Image', /image/],
  ['Speech', /speech|transcri/],
  ['Music', /music/],
  ['Language', /\/models\//]
];

/** Makes an entry known, and in it the words that say what happened: 'New article published · 21 Dec'. */
function nameEntry(entry: Element): void {
  entry.setAttribute('data-aa-entry', '');
  entry.querySelector('.text-xs, .text-sm')?.setAttribute('data-part', 'news');
}

/** The box with the latest entries on other pages has four loose cells for each. As one element they can be copied. */
export function joinEntries(document: Document): void {
  const box = document.querySelector('a[aria-label="Open changelog"]')?.closest('.flex-col');
  const cells = [...(box?.querySelector('.grid')?.children ?? [])];
  for (let i = 0; cells[i + 3]?.localName === 'a'; i += 4) {
    const entry = document.createElement('div');
    cells[i].before(entry);
    entry.append(...cells.slice(i, i + 4));
    nameEntry(entry);
  }
}

/** Marks what every entry is about, so that the buttons beside the timeline can pick from it. */
export function fillChangelog(document: Document, flight: Flight): Changelog | undefined {
  const component = flight.components().find(({ name }) => name === 'ChangelogPage');
  const group = document.querySelector('[role=group]:has(> button[aria-pressed])');
  const timeline = document.querySelector('h4 + div + div')?.parentElement?.parentElement;
  if (!component || !group || !timeline) return undefined;

  const iconOf = (element: Element): string =>
    /lucide-[\w-]+/.exec(element.querySelector('svg')?.getAttribute('class') ?? '')?.[0] ?? '';
  const topics = new Map<string, string>();
  for (const button of group.children) {
    const topic = button.getAttribute('aria-label')!;
    button.setAttribute('data-aa-topic', topic);
    button.removeAttribute('tabindex');
    topics.set(iconOf(button), topic);
  }
  group.nextElementSibling?.setAttribute('data-aa-clear', '');

  timeline.setAttribute('data-aa-timeline', '');
  for (const day of timeline.children)
    for (const entry of day.lastElementChild!.children) {
      nameEntry(entry);
      const topic = topics.get(iconOf(entry));
      if (topic) {
        entry.setAttribute('data-topic', topic);
        continue;
      }
      entry.setAttribute('data-host', entry.querySelector('.font-medium')?.textContent ?? '');
      for (const link of entry.querySelectorAll('a')) {
        const path = link.getAttribute('href') ?? '';
        link.setAttribute('data-topic', KINDS.find(([, kind]) => kind.test(path))?.[0] ?? '');
      }
    }
  // Older entries would be fetched by the site's own script: here they would be loading forever.
  timeline.nextElementSibling?.remove();

  const word = (key: string): string => textAt(flight.read(component.props.messages), `timeline.${key}`);
  return {
    title: word('noEntriesTitle'),
    description: word('noEntriesDescription'),
    clear: word('clearFilters')
  };
}

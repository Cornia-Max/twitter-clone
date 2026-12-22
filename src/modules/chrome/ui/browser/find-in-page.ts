import type { PageState } from './page-state';

interface Highlights {
  set: (name: string, value: unknown) => void;
  delete: (name: string) => void;
}
const registry = (): Highlights | undefined => (CSS as unknown as { highlights?: Highlights }).highlights;
const highlight = (ranges: Range[]): unknown =>
  new (window as unknown as { Highlight: new (...ranges: Range[]) => unknown }).Highlight(...ranges);

let last = { text: '', at: 0 };

/** Marks a text in a page that is part of this document, and scrolls to the next place it stands. */
export function findIn(root: HTMLElement, text: string, backwards: boolean): NonNullable<PageState['find']> {
  registry()?.delete('chrome-find');
  registry()?.delete('chrome-found');
  const wanted = text.toLowerCase();
  if (!wanted) return { text, count: 0, at: 0 };
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      const parent = node.parentElement;
      if (!parent || parent.closest('script,style,noscript,textarea')) return NodeFilter.FILTER_REJECT;
      return parent.checkVisibility() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    }
  });
  for (let node = walker.nextNode(); node && ranges.length < 1000; node = walker.nextNode()) {
    const content = node.textContent?.toLowerCase() ?? '';
    for (let i = content.indexOf(wanted); i >= 0; i = content.indexOf(wanted, i + wanted.length)) {
      const range = document.createRange();
      range.setStart(node, i);
      range.setEnd(node, i + wanted.length);
      ranges.push(range);
    }
  }
  const count = ranges.length;
  if (!count) {
    last = { text, at: 0 };
    return { text, count, at: 0 };
  }
  const next = last.text === text ? last.at + (backwards ? -1 : 1) : 1;
  const at = ((next - 1 + count) % count) + 1;
  last = { text, at };
  registry()?.set('chrome-find', highlight(ranges));
  registry()?.set('chrome-found', highlight([ranges[at - 1]]));
  ranges[at - 1].startContainer.parentElement?.scrollIntoView({ block: 'center' });
  return { text, count, at };
}

export function stopFinding(): void {
  registry()?.delete('chrome-find');
  registry()?.delete('chrome-found');
}

export const FIND_CSS =
  '::highlight(chrome-find){background:#ffeb3b;color:#000}::highlight(chrome-found){background:#ff9632;color:#000}';

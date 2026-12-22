import { labelOf } from './dom';
import type { PageView } from './dom';

/**
 * A page as a short numbered text, so that a small model can say "a card like 41, but with this heading". Only what a
 * visitor sees is in it, with its words, and rows of things that look alike are marked as such.
 */
export interface Outline {
  text: string;
  /** Reference number → element of the view. */
  refs: Map<number, Element>;
  /** Words of real people (customer quotes, testimonials): nobody puts others into their mouth. */
  quotes: Set<Element>;
  /** Everything a visitor reads or sees inside an element, whether or not it is listed in the text. */
  leaves: (element: Element) => Leaf[];
}

export interface Leaf {
  element: Element;
  kind: 'heading' | 'text' | 'link' | 'button' | 'picture' | 'logo' | 'field';
  text: string;
}

type Kind = Leaf['kind'] | 'box';
interface Node {
  element: Element;
  kind: Kind;
  text: string;
  quote?: boolean;
  children: Node[];
}

const INLINE =
  /^(span|b|strong|em|i|small|br|sup|sub|code|mark|u|s|del|ins|wbr|font|svg|a|time|abbr|label|kbd|picture|img|bdi|q|cite|data)$/;
const PICTURE = /^(img|svg|picture|video)$/;
const SKIPPED = /^(script|style|noscript|template|dialog|canvas|path|g)$/;
const QUOTE = /testimonial|quote|review(er)?s?\b|endorse/i;

const press = (element: Element): boolean =>
  /^(a|button)$/.test(element.localName) || element.getAttribute('role') === 'button';

function wordy(view: PageView, element: Element): Element[] {
  return [...element.children].filter((child) => labelOf(child) && view.visible(child));
}

/**
 * Words set apart from each other inside one element: a label and its value, a badge and a title. The innermost elements
 * around each of them, or [] when it reads as one text.
 */
function partsOf(view: PageView, element: Element): Element[] {
  let at = element;
  for (;;) {
    if (hasOwnWords(at)) return [];
    const inside = wordy(view, at);
    if (inside.length !== 1) break;
    [at] = inside;
  }
  const parts = wordy(view, at);
  const boxes = parts.map((part) => view.box(part));
  const sentence = /^(p|h[1-6])$/.test(element.localName);
  const gaps = boxes.slice(1).map((box, i) => {
    const before = boxes[i];
    if (sentence && Math.abs(box.y - before.y) > 4) return false;
    const size = Math.max(before.fontSize, 10);
    return (
      box.x - before.x - before.width > size * 0.42 ||
      box.y >= before.y + before.height - 2 ||
      Math.abs(box.fontSize - before.fontSize) >= 2
    );
  });
  const apart = press(element) ? gaps.some(Boolean) : gaps.every(Boolean);
  return parts.length > 1 && parts.length <= 6 && apart && new Set(parts.map(labelOf)).size > 1 ? parts : [];
}

/** Text that belongs together: a paragraph with a link in it, a heading made of spans. */
function isOneText(view: PageView, element: Element): boolean {
  if (!labelOf(element)) return false;
  const all = [...element.querySelectorAll('*')];
  if (all.some((node) => !INLINE.test(node.localName) && !node.closest('svg') && labelOf(node))) return false;
  const presses = all.filter((node) => press(node) && labelOf(node));
  if (!presses.length)
    return press(element) || /^h[1-6]$/.test(element.localName) || !partsOf(view, element).length;
  if (element.localName === 'p' || /^h[1-6]$/.test(element.localName)) return true;
  if (press(element)) return true;
  return hasOwnWords(element);
}

const hasOwnWords = (element: Element): boolean =>
  [...element.childNodes].some((node) => node.nodeType === 3 && (node.textContent ?? '').trim().length > 2);

const isLogo = (view: PageView, element: Element): boolean => {
  const { width, height } = view.box(element);
  const says = `${element.getAttribute('src') ?? ''} ${element.getAttribute('class') ?? ''} ${labelOf(element)}`;
  return (
    height <= 90 &&
    width <= 320 &&
    (/logo/i.test(says) || (width >= 44 && height >= 12 && width / Math.max(1, height) > 1.3))
  );
};

function pictureNode(view: PageView, element: Element): Node[] {
  const { width, height } = view.box(element);
  // Arrows, chevrons and other small furniture say nothing.
  if (width * height < 700 || height < 12) return [];
  const logo = isLogo(view, element);
  if (element.localName === 'svg' && !logo && width < 60) return [];
  return [{ element, kind: logo ? 'logo' : 'picture', text: labelOf(element), children: [], quote: false }];
}

type Skip = (element: Element) => boolean;

function read(view: PageView, element: Element, quoted: boolean, skip?: Skip): Node[] {
  const tag = element.localName;
  if (SKIPPED.test(tag) || skip?.(element)) return [];
  if (PICTURE.test(tag)) return view.visible(element) ? pictureNode(view, element) : [];
  const quote =
    quoted ||
    tag === 'blockquote' ||
    QUOTE.test(`${element.getAttribute('class') ?? ''} ${element.getAttribute('id') ?? ''}`.slice(0, 300)) ||
    /^["“„«].{30,}["”“»]\s*$/.test(labelOf(element).slice(0, 800));
  if (/^(input|textarea)$/.test(tag)) {
    const placeholder = element.getAttribute('placeholder')?.trim();
    return placeholder && view.visible(element)
      ? [{ element, kind: 'field', text: placeholder, children: [] }]
      : [];
  }
  if (isOneText(view, element)) {
    // A box around a single link is that link.
    const inner = wordy(view, element);
    if (inner.length === 1 && !press(element) && labelOf(inner[0]) === labelOf(element) && press(inner[0]))
      return read(view, inner[0], quote, skip);
    if (!view.visible(element)) return [];
    const pictures = press(element)
      ? [...element.querySelectorAll('img, svg, picture')]
          .filter((node) => !node.parentElement?.closest('svg, picture') && view.visible(node))
          .flatMap((node) => pictureNode(view, node))
          .filter(({ element: node }) => view.box(node).width > 40)
      : [];
    const parts = press(element)
      ? partsOf(view, element).map((part): Node => ({
          element: part,
          kind: 'text',
          text: view.words(part),
          quote,
          children: []
        }))
      : [];
    const kind: Kind = /^h[1-6]$/.test(tag)
      ? 'heading'
      : tag === 'a'
        ? 'link'
        : press(element)
          ? 'button'
          : view.box(element).fontSize >= 28
            ? 'heading'
            : 'text';
    return [{ element, kind, text: view.words(element), quote, children: [...parts, ...pictures] }];
  }
  const { width, height, visible } = view.box(element);
  // Collapsed menus and tab panels. Boxes without a size of their own can still hold positioned children.
  if (!visible && width * height > 0) return [];
  const children = [...element.children].flatMap((child) => read(view, child, quote, skip));
  if (!children.length) return [];
  const landmark = /^(header|nav|main|section|footer|article|form|table)$/.test(tag);
  if (children.length === 1 && (!landmark || children[0].kind === 'box'))
    // Keep the outer element of a card or list item: that is what gets copied.
    return children[0].children.length && !landmark ? [{ ...children[0], element }] : children;
  return [{ element, kind: 'box', text: '', quote, children }];
}

const shape = (node: Node): string =>
  node.children.length
    ? `${node.element.localName}(${[...new Set(node.children.map(({ kind }) => kind))].join()})`
    : `${node.kind}${node.kind === 'link' || node.kind === 'logo' ? '' : node.element.localName}`;

/** Three or more neighbours built the same way: cards, menu entries, logos. */
function isRow(node: Node): boolean {
  if (node.children.length < 3) return false;
  const shapes = node.children.map(shape);
  const most = Math.max(...shapes.map((one) => shapes.filter((other) => other === one).length));
  return most >= 3 && most >= shapes.length * 0.7;
}

const cut = (text: string, most: number): string =>
  text.length > most ? `${text.slice(0, most - 1)}…` : text;

const MOST_LINES = 320;
const MOST_CHARACTERS = 21_000;

/** `skip` leaves parts of the page out. */
export function outlineOf(view: PageView, skip?: Skip): Outline {
  const refs = new Map<number, Element>();
  const quotes = new Set<Element>();
  const lines: string[] = [];
  let size = 0;
  const number = (node: Node): number => {
    const ref = refs.size + 1;
    refs.set(ref, node.element);
    if (node.quote) quotes.add(node.element);
    return ref;
  };
  const target = (element: Element): string => {
    const href = element.closest('a')?.getAttribute('href') ?? '';
    try {
      const { host, pathname } = new URL(href);
      const short = pathname.length > 1 ? cut(pathname, 48) : host;
      return ` → ${short}`;
    } catch {
      return '';
    }
  };
  const leaf = (node: Node, most: number): string => {
    const ref = number(node);
    const { width, height } = view.box(node.element);
    const words = node.text ? ` "${cut(node.text, most)}"` : '';
    const measures = node.kind === 'picture' || node.kind === 'logo' ? ` ${width}x${height}` : '';
    const link = node.kind === 'link' || node.kind === 'logo' ? target(node.element) : '';
    const more = node.children.map((child) => ` + ${leaf(child, most)}`).join('');
    return `${ref} ${node.kind}${words}${measures}${link}${node.quote ? ' (a real quote, not yours to change)' : ''}${more}`;
  };
  const say = (depth: number, text: string): void => {
    const line = `${'  '.repeat(Math.min(depth, 7))}${text}`;
    lines.push(line);
    size += line.length;
  };
  const full = (): boolean => lines.length > MOST_LINES || size > MOST_CHARACTERS;

  const describe = (node: Node, depth: number, item = false): void => {
    if (!node.children.length || node.text) return say(depth, leaf(node, 160));
    const tag = /^(header|nav|main|section|footer|article|form|table|aside)$/.test(node.element.localName)
      ? node.element.localName
      : item
        ? 'item'
        : 'box';
    const row = isRow(node);
    const ref = number(node);
    if (full()) {
      const heading = firstHeading(node);
      return say(depth, `${ref} ${tag}${heading ? ` about "${cut(heading, 80)}"` : ''} (left out here)`);
    }
    const { children } = node;
    const flatRow = children.every((child) => !child.children.length && child.text.length < 40);
    const label = row ? `${tag} with ${children.length} alike in a row` : tag;
    if (flatRow && children.length > 1) {
      const shown = children.slice(0, 14);
      const rest = children.length - shown.length;
      return say(
        depth,
        `${ref} ${label}: ${shown.map((child) => leaf(child, 60)).join(' | ')}${rest ? ` | and ${rest} more` : ''}`
      );
    }
    say(depth, `${ref} ${label}`);
    const inFooter = !!node.element.closest('footer');
    const most = row ? (inFooter ? 6 : 7) : 60;
    for (const child of children.slice(0, most)) describe(child, depth + 1, row);
    if (children.length > most) say(depth + 1, `and ${children.length - most} more of these`);
  };

  const roots = [...view.body.children].flatMap((child) => read(view, child, false, skip));
  for (const root of roots) describe(root, 0);
  const all = roots.flatMap(leavesOf);
  return {
    text: lines.join('\n'),
    refs,
    quotes,
    leaves: (element) => all.filter((leaf) => element.contains(leaf.element))
  };
}

const leavesOf = (node: Node): Leaf[] => {
  const inside = node.children.flatMap(leavesOf);
  // A link made of a badge and a title is its parts; a link with a picture in it is both.
  if (node.kind === 'box' || inside.some(({ kind }) => kind === 'text')) return inside;
  return [{ element: node.element, kind: node.kind, text: node.text }, ...inside];
};

const firstHeading = (node: Node): string =>
  node.kind === 'heading' ? node.text : (node.children.map(firstHeading).find(Boolean) ?? '');

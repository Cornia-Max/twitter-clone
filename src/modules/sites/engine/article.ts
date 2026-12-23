import { labelOf } from './dom';
import { escapeText } from './plan';
import type { PageView } from './dom';

/** What a published article is made of, so that another one can be set in the same type. */
export interface ArticleParts {
  title: Element;
  /** The old text, everything between the head of the article and what follows it. Neighbours in one container. */
  units: Element[];
  /** What else belonged to the old article: further sections after it, its table of contents. */
  extra: Element[];
  /** `units` are all there is in their container. */
  whole: boolean;
  /** The large picture on top. */
  hero?: Element;
  /** Opening words, as an example of how they write. */
  sample: string;
  /** Sets Markdown the way the old text was set. */
  typeset: (markdown: string) => string;
}

const ASIDE =
  'header nav, body > header, nav, footer, aside, form, dialog, [role="navigation"], [role="dialog"]';
const LONG = 70;

export const DATE =
  /\b(?:\d{4}[-/.年]\s?\d{1,2}[-/.月]\s?\d{1,2}|\d{1,2}[/.]\d{1,2}[/.]\d{2,4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+\d{4})\b/i;

const childOf = (container: Element, element: Element): Element => {
  let at = element;
  while (at.parentElement && at.parentElement !== container) at = at.parentElement;
  return at;
};

export function dissect(view: PageView): ArticleParts | null {
  const aside = (element: Element): boolean => !!element.closest(ASIDE);
  const headings = [...view.body.querySelectorAll('h1')].filter((one) => view.visible(one) && labelOf(one));
  const largest = (): Element | undefined =>
    [...view.body.querySelectorAll('h2, h3, p, div')].find(
      (one) =>
        view.visible(one) &&
        !aside(one) &&
        view.box(one).fontSize >= 30 &&
        !one.children.length &&
        labelOf(one)
    );
  const title = headings.sort((a, b) => view.box(b).fontSize - view.box(a).fontSize)[0] ?? largest();
  if (!title) return null;
  const below = view.box(title).y;
  const paragraphs = [...view.body.querySelectorAll('p')].filter(
    (p) =>
      view.visible(p) &&
      !aside(p) &&
      labelOf(p).length >= LONG &&
      view.box(p).y > below &&
      !p.closest('blockquote, a')
  );
  if (paragraphs.length < 3) return null;

  const total = paragraphs.reduce((sum, p) => sum + labelOf(p).length, 0);
  let container = paragraphs[1].parentElement ?? view.body;
  const share = (): number =>
    paragraphs.filter((p) => container.contains(p)).reduce((sum, p) => sum + labelOf(p).length, 0) / total;
  while (container.parentElement && container !== view.body && share() < 0.93)
    container = container.parentElement;
  const inside = paragraphs.filter((p) => container.contains(p));
  // The introduction right under the title often stands alone; the text proper starts where paragraphs follow each other.
  const first = childOf(container, inside.find((p) => !childOf(container, p).contains(title)) ?? inside[0]);
  if (first.contains(title)) return null;
  const children = [...container.children];
  const apart = !container.contains(title);
  // Lists, charts and headings before the first long paragraph are part of the text; date and share buttons are not.
  const isText = (child: Element): boolean =>
    /^(h[2-6]|ul|ol|figure|table|p|blockquote|pre|img)$/.test(child.localName) ||
    (apart && (labelOf(child).length > 80 || !!child.querySelector('h2, h3, ul, figure, img')));
  let start = children.indexOf(first);
  while (
    start > 0 &&
    !children[start - 1].contains(title) &&
    children[start - 1] !== title &&
    (isText(children[start - 1]) || !labelOf(children[start - 1])) &&
    !DATE.test(labelOf(children[start - 1]).slice(0, 60))
  )
    start--;
  const whole = apart && start === 0;
  const more = (child: Element): boolean =>
    !child.matches('header, footer, nav, aside, script, style') && !leadsElsewhere(child);
  let end = childIndex(container, inside.at(-1)!);
  while (end + 1 < children.length && more(children[end + 1])) end++;
  const units = whole ? children : children.slice(start, end + 1);

  const flows = inside.map((p) => flowOf(p, container));
  const count = (flow: Element): number => flows.filter((other) => other === flow).length;
  const flow = flows.reduce((best, one) => (count(one) > count(best) ? one : best));
  const head = view.box(title);
  const shown = [...view.body.querySelectorAll('img, video, svg, picture')].find((one) => {
    const box = view.box(one);
    return (
      box.visible &&
      box.height > 150 &&
      box.width > view.seen.width * 0.35 &&
      box.y < view.box(first).y + 40 &&
      // What lies behind the title belongs to the site.
      (box.y >= head.y || box.y + box.height <= head.y + 4) &&
      !units.some((unit) => unit.contains(one)) &&
      !one.parentElement?.closest('picture, svg')
    );
  });
  // A picture that has not arrived yet takes no room. It stands between the title and the text all the same.
  const hero =
    shown ??
    [...view.body.querySelectorAll('img[src]')].find(
      (one) =>
        view.box(one).height < 8 &&
        !(Number(one.getAttribute('width') ?? 999) < 200) &&
        !!(title.compareDocumentPosition(one) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        !!(one.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        !units.some((unit) => unit.contains(one)) &&
        !one.closest('nav, header nav, footer, button')
    );
  return {
    title,
    units,
    extra: [...sequels(view, container, title), ...contentsOf(view, units)],
    whole,
    hero,
    sample: inside
      .map((p) => labelOf(p))
      .join('\n')
      .slice(0, 900),
    typeset: typesetter(view, container, flow)
  };
}

const childIndex = (container: Element, element: Element): number =>
  [...container.children].indexOf(childOf(container, element));

/** A block of teasers for other articles. */
export const leadsElsewhere = (element: Element): boolean => {
  const links = [...element.querySelectorAll('a[href]')];
  const linked = links.reduce((sum, link) => sum + labelOf(link).length, 0);
  return links.length >= 2 && linked > labelOf(element).length * 0.5;
};

const SITEWIDE = /subscribe|newsletter|related|keep reading|read (more|next)|more from|latest|up next|share/i;

/** Sections of the article that follow its main text in an outer box. */
function sequels(view: PageView, container: Element, title: Element): Element[] {
  const found: Element[] = [];
  for (let at = container; at.parentElement && at !== view.body; at = at.parentElement) {
    if (/^(main|body)$/.test(at.localName)) break;
    for (let next = at.nextElementSibling; next; next = next.nextElementSibling) {
      if (next.matches(`${ASIDE}, script, style, footer`) || next.contains(title) || !labelOf(next)) continue;
      const box = view.box(next);
      // Beside it stand date and category, below it the rest.
      if (box.y < view.box(container).y + view.box(container).height - 30) continue;
      const heading = labelOf(next.querySelector('h1, h2, h3, h4, h5, h6') ?? next).slice(0, 60);
      if (leadsElsewhere(next) || next.querySelector('form, input, footer, nav') || SITEWIDE.test(heading))
        continue;
      found.push(next);
    }
  }
  return found;
}

/** A table of contents lists headings that are gone now. */
function contentsOf(view: PageView, units: Element[]): Element[] {
  const headings = new Set(
    units
      .flatMap((unit) => [unit, ...unit.querySelectorAll('h2, h3, h4')])
      .map((one) => labelOf(one).toLowerCase())
  );
  const entries = [...view.body.querySelectorAll('a, li, button')].filter(
    (one) =>
      !units.some((unit) => unit.contains(one)) && headings.has(labelOf(one).toLowerCase()) && labelOf(one)
  );
  if (entries.length < 2) return [];
  let box = entries[0].parentElement;
  while (box && !entries.every((entry) => box!.contains(entry))) box = box.parentElement;
  if (!box || units.some((unit) => box.contains(unit)) || box.querySelector('h1')) return [];
  let label = box.previousElementSibling;
  for (let up = box.parentElement; !label && up?.children.length === 1; up = up.parentElement)
    label = up.previousElementSibling;
  return label && /^(table of )?contents$|^(on|in) this (page|article|post)$/i.test(labelOf(label))
    ? [label, box]
    : [box];
}

/** The element whose children are the paragraphs and headings of the text. */
function flowOf(paragraph: Element, container: Element): Element {
  let at = paragraph;
  while (at !== container && at.parentElement && at.parentElement !== container) {
    if (labelOf(at.parentElement) !== labelOf(at)) return at.parentElement;
    at = at.parentElement;
  }
  return container;
}

const shell = (element: Element): string =>
  [...element.attributes]
    .filter(({ name }) => /^(class|style|dir|data-(?!mw))/.test(name) && name !== 'data-reactroot')
    .map(({ name, value }) => ` ${name}="${escapeText(value)}"`)
    .join('');
const open = (element: Element): string => `<${element.localName}${shell(element)}>`;
const close = (element: Element): string => `</${element.localName}>`;

/** Opening and closing tags of everything from below `outer` down to `inner`. */
function sleeve(outer: Element, inner: Element): [string, string] {
  const chain: Element[] = [];
  for (let at: Element | null = inner; at && at !== outer; at = at.parentElement) chain.unshift(at);
  return [chain.map(open).join(''), [...chain].reverse().map(close).join('')];
}

function typesetter(view: PageView, container: Element, flow: Element): (markdown: string) => string {
  const sample = (selector: string, fits: (element: Element) => boolean = () => true): Element | undefined =>
    [...flow.querySelectorAll(selector)].find(
      (one) => view.visible(one) && fits(one) && !one.closest('figure, table, [data-mw]')
    );
  const alone = (one: Element): boolean => labelOf(one).length === labelOf(childOf(flow, one)).length;
  const plain = (one: Element): boolean =>
    labelOf(one).length >= LONG && !one.closest('blockquote, li') && alone(one);
  const models = {
    p: sample('p', plain) ?? sample('p'),
    h2: sample('h2', alone) ?? sample('h3', alone) ?? sample('h4', alone),
    ul: sample('ul', (one) => alone(one) && one.querySelector('li') !== null),
    ol: sample('ol', (one) => alone(one) && one.querySelector('li') !== null)
  };
  const link = sample('p a[href], li a[href]');
  const anchor = link ? shell(link) : '';
  const [before, after] = flow === container ? ['', ''] : sleeve(container, flow);

  const inline = (text: string): string =>
    escapeText(text)
      .replace(
        /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
        (_, words, url) => `<a href="${url}"${anchor}>${words}</a>`
      )
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|\W)\*([^*\n]+)\*(?=\W|$)/g, '$1<em>$2</em>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  // Where the example has no heading or list, one is made from its paragraph: grids place their children by class.
  const like = (style: string): [string, string] => {
    if (!models.p) return ['<div>', '</div>'];
    const parent = models.p.parentElement!;
    const [start, end] = parent === flow || !flow.contains(parent) ? ['', ''] : sleeve(flow, parent);
    const own = shell(models.p).replace(/ style="([^"]*)"/, (_, css: string) => ` style="${css};${style}"`);
    return [`${start}<div${/ style="/.test(own) ? own : `${own} style="${style}"`}>`, `</div>${end}`];
  };
  const block = (tag: 'p' | 'h2', text: string): string => {
    const model = models[tag];
    if (!model) {
      const [start, end] = like(
        'font-weight:600;font-size:1.3em;line-height:1.35;margin-top:1.4em;margin-bottom:0.6em'
      );
      return `${start}${inline(text)}${end}`;
    }
    const [start, end] = sleeve(flow, model);
    // Headings often hold their size in a span or a <strong>.
    let words = inline(text);
    const only =
      model.children.length === 1 && labelOf(model.children[0]) === labelOf(model) ? model.children[0] : null;
    if (only && /^(span|strong|b)$/.test(only.localName)) words = `${open(only)}${words}${close(only)}`;
    return `${start}${words}${end}`;
  };
  const list = (tag: 'ul' | 'ol', items: string[]): string => {
    const model = models[tag] ?? models.ul ?? models.ol;
    if (!model) {
      const [start, end] = like('');
      const marks = `list-style:${tag === 'ul' ? 'disc' : 'decimal'} outside;padding-left:1.4em;margin:0`;
      return `${start}<${tag} style="${marks}">${items.map((item) => `<li style="margin:0.35em 0">${inline(item)}</li>`).join('')}</${tag}>${end}`;
    }
    const item = model.querySelector('li')!;
    const text = [...item.querySelectorAll('p, span')].find((one) => labelOf(one) === labelOf(item));
    const [start, end] = sleeve(flow, model);
    const [inner, outer] = text ? sleeve(item, text) : ['', ''];
    return `${start}${items.map((one) => `${open(item)}${inner}${inline(one)}${outer}${close(item)}`).join('')}${end}`;
  };

  return (markdown) =>
    before +
    blocksOf(markdown)
      .map((one) => ('items' in one ? list(one.kind, one.items) : block(one.kind, one.text)))
      .join('') +
    after;
}

interface TextBlock {
  kind: 'p' | 'h2';
  text: string;
}
interface ListBlock {
  kind: 'ul' | 'ol';
  items: string[];
}
type Block = TextBlock | ListBlock;

/** The little Markdown that announcements need. */
export function blocksOf(markdown: string): Block[] {
  const blocks: Block[] = [];
  for (const part of markdown
    .replace(/\r/g, '')
    .split(/\n{2,}|\n(?=#{1,4} |[-*] |\d+[.)] )|(?<=^#{1,4} [^\n]*)\n/m)) {
    const text = part.trim();
    if (!text) continue;
    const heading = /^#{1,4}\s+(.+)$/s.exec(text);
    const bullet = /^[-*]\s+(.+)$/s.exec(text);
    const number = /^\d+[.)]\s+(.+)$/s.exec(text);
    if (heading) blocks.push({ kind: 'h2', text: heading[1].replace(/\*\*/g, '') });
    else if (bullet || number) {
      const kind = bullet ? 'ul' : 'ol';
      const item = (bullet ?? number)![1].replace(/\s*\n\s*/g, ' ');
      const last = blocks.at(-1);
      if (last && 'items' in last && last.kind === kind) last.items.push(item);
      else blocks.push({ kind, items: [item] });
    } else blocks.push({ kind: 'p', text: text.replace(/\s*\n\s*/g, ' ') });
  }
  return blocks;
}

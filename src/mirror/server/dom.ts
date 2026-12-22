import { parseHTML } from 'linkedom';

/* HTML lets authors leave out <html>, <head> and <body>. Browsers put them back; linkedom does not, and loses the
   content of such pages. */

const HEAD_CONTENT =
  /\s+|<!--[\s\S]*?-->|<(title|style|script|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>|<(?:meta|link|base)\b[^>]*>/iy;

/**
 * The tags whose beginning `start` finds, each up to its `>`. A pattern like /<meta[^>]*>/g looks through the rest of the
 * page again for every tag that is never closed, which takes a hostile page hours; this reads it once.
 */
export function tagsIn(html: string, start: RegExp): { index: number; tag: string }[] {
  const found: { index: number; tag: string }[] = [];
  const pattern = new RegExp(start.source, 'gi');
  for (let match = pattern.exec(html); match; match = pattern.exec(html)) {
    const end = html.indexOf('>', pattern.lastIndex) + 1;
    if (!end) break;
    found.push({ index: match.index, tag: html.slice(match.index, end) });
    pattern.lastIndex = end;
  }
  return found;
}

function withoutTags(html: string, start: RegExp): string {
  let at = 0;
  const kept = tagsIn(html, start).map(({ index, tag }) => {
    const before = html.slice(at, index);
    at = index + tag.length;
    return before;
  });
  return kept.join('') + html.slice(at);
}

/** Where the doctype begins, behind any white space and comments; -1 without one. */
function doctypeAt(html: string): number {
  let at = 0;
  for (;;) {
    while (/\s/.test(html.charAt(at))) at++;
    if (!html.startsWith('<!--', at)) break;
    const end = html.indexOf('-->', at + 4);
    if (end < 0) return -1;
    at = end + 3;
  }
  return /^<!doctype/i.test(html.slice(at, at + 9)) ? at : -1;
}
export const hasDoctype = (html: string): boolean => doctypeAt(html) >= 0;

/** `html` with all three tags in place. */
export function complete(html: string): string {
  const doctype = doctypeAt(html);
  const source = doctype < 0 ? html : html.slice(html.indexOf('>', doctype) + 1);
  const opening = tagsIn(source.slice(0, 20_000), /<html\b/)[0]?.tag ?? '<html>';
  if (/<(body|frameset)\b/i.test(source) && /<html\b/i.test(source)) return source;
  let rest = withoutTags(source, /<\/?html\b/);
  const [body] = tagsIn(rest, /<(?:body|frameset)\b/);
  if (body)
    return `${opening}<head>${headOf(rest.slice(0, body.index))}</head>${rest.slice(body.index)}</html>`;
  const closed = /<\/head\s*>/i.exec(rest);
  if (closed) {
    const head = headOf(rest.slice(0, closed.index));
    return `${opening}<head>${head}</head><body>${rest.slice(closed.index + closed[0].length)}</body></html>`;
  }
  rest = headOf(rest);
  HEAD_CONTENT.lastIndex = 0;
  let at = 0;
  while (HEAD_CONTENT.test(rest)) at = HEAD_CONTENT.lastIndex;
  return `${opening}<head>${rest.slice(0, at)}</head><body>${rest.slice(at)}</body></html>`;
}
const headOf = (text: string): string => withoutTags(text, /<\/?head\b/);

/**
 * Browsers read HREF as href, SVG included; linkedom keeps capitals, and then neither its selectors nor our checks find
 * them. Of two attributes with the same name the first one counts.
 */
export function lowerCaseAttributes(root: ParentNode): void {
  for (const element of root.querySelectorAll('*')) {
    const attributes = [...element.attributes];
    if (!attributes.some(({ name }) => /[A-Z]/.test(name))) continue;
    for (const { name } of attributes) element.removeAttribute(name);
    for (const { name, value } of attributes)
      if (!element.hasAttribute(name.toLowerCase())) element.setAttribute(name.toLowerCase(), value);
  }
}

export function openDocument(html: string): Document {
  const { document } = parseHTML(complete(html)) as unknown as { document: Document };
  lowerCaseAttributes(document);
  return document;
}

import { parseHTML } from 'linkedom';

/* HTML lets authors leave out <html>, <head> and <body>. Browsers put them back; linkedom does not, and loses the
   content of such pages. */

const HEAD_CONTENT =
  /\s+|<!--[\s\S]*?-->|<(title|style|script|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>|<(?:meta|link|base)\b[^>]*>/iy;

/** `html` with all three tags in place. */
export function complete(html: string): string {
  const source = html.replace(/^\s*(?:<!--[\s\S]*?-->\s*)*<!doctype[^>]*>/i, '');
  const [opening = '<html>'] = /<html\b[^>]*>/i.exec(source.slice(0, 20_000)) ?? [];
  if (/<(body|frameset)\b/i.test(source) && /<html\b/i.test(source)) return source;
  let rest = source.replace(/<\/?html\b[^>]*>/gi, '');
  const body = /<(body|frameset)\b[^>]*>/i.exec(rest);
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
const headOf = (text: string): string => text.replace(/<\/?head\b[^>]*>/gi, '');

export const openDocument = (html: string): Document =>
  (parseHTML(complete(html)) as unknown as { document: Document }).document;

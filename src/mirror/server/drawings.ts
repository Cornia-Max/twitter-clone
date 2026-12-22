import { openDocument } from './dom';
import { request } from './http';
import { Lru } from './limits';
import { decodeEntities } from './text';

/*
 * Two kinds of drawing are only loaded from the page's own origin: symbols that <use> takes out of another file, and
 * masks. A mirrored page has an opaque origin, so its icons would be missing. The files are put into the page itself.
 */

const MOST_FILES = 60;
const MOST_FILE_BYTES = 300_000;
const MOST_BYTES = 900_000;
const PATIENCE_MS = 2500;
const DAY_MS = 86_400_000;

const files = new Lru<string>(600, 30_000_000);

async function drawing(url: string): Promise<string> {
  const known = files.get(url);
  if (known !== undefined) return known;
  const response = await request(url, {
    accept: 'image/svg+xml',
    timeoutMs: PATIENCE_MS,
    maxBytes: MOST_FILE_BYTES,
    strictSize: true
  });
  const text = response.status === 200 && /svg/i.test(response.contentType) ? response.text() : '';
  if (response.status === 200) files.set(url, text, DAY_MS, text.length + 1);
  return text;
}

/** Whether an element of a drawing may stand in somebody's page: shapes only, nothing that runs or loads. */
function harmless(root: Element): Element {
  for (const node of [
    ...root.querySelectorAll('script, foreignObject, foreignobject, image, a, iframe, style')
  ])
    node.remove();
  for (const node of [root, ...root.querySelectorAll('*')])
    for (const { name, value } of [...node.attributes])
      if (/^on/i.test(name) || (/href$/i.test(name) && !value.startsWith('#'))) node.removeAttribute(name);
  return root;
}

const USE = /(<use\b[^>]*?\b(?:xlink:)?href=")(https:\/\/[^"#]+)#([^"]+)(")/gi;
/** Also those that a page keeps in a variable first. */
const MASK =
  /((?:(?:-webkit-)?mask(?:-image)?\s*:[^;{}]{0,200}?|--[\w-]*(?:icon|mask)[\w-]*\s*:\s*)url\(\s*)(['"]?)(https:\/\/[^'")\s]+)\2(\s*\))/gi;

/** One symbol of a file under a name of its own, as markup. '' when the file does not have it. */
function symbolOf(svg: string, id: string, name: string): string {
  const document = openDocument(`<body>${svg.replace(/<\?xml[^>]*>|<!doctype[^>]*>/gi, '')}</body>`);
  const found = [...document.querySelectorAll('[id]')].find((node) => node.getAttribute('id') === id);
  if (!found) return '';
  const inside = harmless(found);
  const box = inside.getAttribute('viewBox') ?? inside.closest('svg')?.getAttribute('viewBox');
  inside.setAttribute('id', name);
  return inside.localName === 'symbol' || !box
    ? inside.outerHTML
    : `<symbol id="${name}" viewBox="${box.replace(/[^\d.\s-]/g, '')}">${inside.outerHTML.replace(` id="${name}"`, '')}</symbol>`;
}

export async function withDrawings(html: string): Promise<string> {
  const uses = [...html.matchAll(USE)].map(([, , url]) => decodeEntities(url));
  const masks = [...html.matchAll(MASK)].map(([, , , url]) => url);
  const wanted = [...new Set([...uses, ...masks])].slice(0, MOST_FILES);
  if (!wanted.length) return html;
  const loaded = new Map<string, string>();
  await Promise.race([
    Promise.all(wanted.map(async (url) => loaded.set(url, await drawing(url).catch(() => '')))),
    new Promise((done) => setTimeout(done, PATIENCE_MS + 300))
  ]);

  let room = MOST_BYTES;
  const symbols = new Map<string, { name: string; markup: string }>();
  const drawn = html
    .replace(USE, (whole, before: string, address: string, id: string, after: string) => {
      const url = decodeEntities(address);
      const key = `${url}#${id}`;
      if (!symbols.has(key)) {
        const name = `mirror-symbol-${symbols.size + 1}`;
        const markup = symbolOf(loaded.get(url) ?? '', decodeEntities(id), name);
        symbols.set(key, { name, markup: markup.length > room ? '' : markup });
        room -= symbols.get(key)!.markup.length;
      }
      const { name, markup } = symbols.get(key)!;
      return markup ? `${before}#${name}${after}` : whole;
    })
    .replace(MASK, (whole, before: string, _quote: string, url: string, after: string) => {
      const svg = loaded.get(url);
      if (!svg || svg.length > room) return whole;
      room -= svg.length;
      return `${before}data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}${after}`;
    });
  const all = [...symbols.values()].map(({ markup }) => markup).join('');
  if (!all) return drawn;
  // Behind everything else: what was changed on the page finds its place by counting elements.
  const end = drawn.lastIndexOf('</body>');
  const sheet = `<svg aria-hidden="true" style="position:absolute;width:0;height:0">${all}</svg>`;
  return end < 0 ? drawn : drawn.slice(0, end) + sheet + drawn.slice(end);
}

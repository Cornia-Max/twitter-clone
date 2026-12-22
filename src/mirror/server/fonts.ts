import { absoluteCss } from './css';
import { withDrawings } from './drawings';
import { request } from './http';
import { Lru } from './limits';

/*
 * A mirrored page lives in an opaque origin, and browsers only load fonts across origins when the server says so. Most
 * sites do not, and lose their typeface. The few files a page really needs are therefore put into the page itself.
 */

interface Face {
  family: string;
  weight: string;
  style: string;
  url: string;
  format: string;
  /** The whole @font-face rule without its src. */
  rest: string;
}

const MOST_FONTS = 9;
/** Looked at before choosing; more than any real page has. */
const MOST_FACES = 400;
const MOST_BYTES = 1_100_000;
const PATIENCE_MS = 2600;
const DAY_MS = 86_400_000;

/** Fonts as data: URLs; '' for those the browser can fetch by itself. */
const files = new Lru<string>(300, 60_000_000);
const sheets = new Lru<string>(200, 20_000_000);

const property = (rule: string, name: string): string =>
  new RegExp(`(?:^|[;{\\s])${name}\\s*:\\s*([^;}]+)`, 'i').exec(rule)?.[1].trim() ?? '';

/** Ranges that contain the ordinary letters, or no range at all. */
const isLatin = (range: string): boolean =>
  !range || /U\+0{0,4}(?:0-|\?|20|41|61)|U\+0{2,4}-|U\+0-|U\+0{0,3}\?\?/i.test(range.replace(/\s/g, ''));

/** Up to the last closed rule: behind it every "@font-face{" would search the whole rest in vain. */
const closed = (css: string): string => css.slice(0, css.lastIndexOf('}') + 1);

export function facesIn(css: string): Face[] {
  return [...closed(css).matchAll(/@font-face\s*\{([^}]*)\}/gi)].flatMap(([, rule]) => {
    const family = property(rule, 'font-family').replace(/^['"]|['"]$/g, '');
    const sources = [
      ...rule.matchAll(/url\(\s*['"]?([^'"()\s]+)['"]?\s*\)(?:\s*format\(\s*['"]?([\w-]+))?/gi)
    ].map(([, url, format]) => ({ url, format: format ?? /\.(\w+)(?:[?#]|$)/.exec(url)?.[1] ?? '' }));
    const best =
      sources.find(({ format }) => /woff2/i.test(format)) ?? sources.find((s) => /woff/i.test(s.format));
    if (!family || !best || !/^https:/i.test(best.url) || !isLatin(property(rule, 'unicode-range')))
      return [];
    return [
      {
        family,
        weight: property(rule, 'font-weight') || '400',
        style: property(rule, 'font-style') || 'normal',
        ...best,
        rest: rule.replace(/(^|;)\s*src\s*:(?:[^;"']|"[^"]*"|'[^']*')*/gi, '$1').trim()
      }
    ];
  });
}

async function sheet(url: string): Promise<string> {
  const known = sheets.get(url);
  if (known !== undefined) return known;
  const response = await request(url, { accept: 'text/css', timeoutMs: PATIENCE_MS, maxBytes: 3_000_000 });
  const css = response.status === 200 ? absoluteCss(response.text(), response.url) : '';
  if (css) sheets.set(url, css, DAY_MS, css.length);
  return css;
}

async function file({ url, format }: Face): Promise<string> {
  const known = files.get(url);
  if (known !== undefined) return known;
  const response = await request(url, {
    accept: 'font/woff2,*/*',
    timeoutMs: PATIENCE_MS,
    maxBytes: 400_000,
    strictSize: true
  });
  const free = /^(\*|null)$/.test(response.headers['access-control-allow-origin'] ?? '');
  const data =
    response.status !== 200 || free
      ? ''
      : `data:font/${/woff2/i.test(format) ? 'woff2' : 'woff'};base64,${response.body.toString('base64')}`;
  if (response.status === 200) files.set(url, data, DAY_MS, data.length + 1);
  return data;
}

/** Fonts the page itself announces, then the upright text weights of families its style sheets use. */
function mostUseful(faces: Face[], css: string, announced: string[]): Face[] {
  const usedIn = closed(css).replace(/@font-face\s*\{[^}]*\}/gi, '');
  const uses = new Map<string, number>();
  const usesOf = (family: string): number => {
    if (!uses.has(family)) uses.set(family, usedIn.split(family).length - 1);
    return uses.get(family)!;
  };
  const value = (face: Face): number => {
    const used = usesOf(face.family);
    const weight = /\s/.test(face.weight)
      ? 3
      : /^(400|normal)$/.test(face.weight)
        ? 2.5
        : /^(500|600|700|bold)$/.test(face.weight)
          ? 2
          : 0;
    return (
      (announced.includes(face.url) ? 100 : 0) +
      (used ? Math.min(used, 6) : -50) +
      weight -
      (/italic|oblique/i.test(face.style) ? 4 : 0)
    );
  };
  const seen = new Set<string>();
  return faces
    .filter(({ url }) => !seen.has(url) && seen.add(url))
    .slice(0, MOST_FACES)
    .map((face) => ({ face, worth: value(face) }))
    .filter(({ worth }) => worth > -20)
    .sort((a, b) => b.worth - a.worth)
    .slice(0, MOST_FONTS)
    .map(({ face }) => face);
}

const MOST_CSS = 2_500_000;
const hrefOf = (tag: string): string => (/\bhref="([^"]*)"/i.exec(tag)?.[1] ?? '').replace(/&amp;/g, '&');

/**
 * A mirrored page with its style sheets and typefaces inside, so that it arrives in one piece: no flash of bare text, no
 * half-dressed page when one of ten requests is lost. What is slow or too large stays a link.
 */
export async function dressed(html: string, document: Document, announced: string[] = []): Promise<string> {
  const links = [...document.querySelectorAll('link[rel~="stylesheet"][href]')]
    .map((link) => link.getAttribute('href') ?? '')
    .filter((href) => /^https:/i.test(href) && !/fonts\.googleapis\.com|use\.typekit\.net/i.test(href))
    .slice(0, 60);
  const inline = [...document.querySelectorAll('style')].map((style) => style.textContent ?? '').join('\n');
  const loaded = new Map<string, string>();
  let fonts = '';
  const inside: string[] = [];
  const collect = async (): Promise<void> => {
    await Promise.all(links.map(async (url) => loaded.set(url, await sheet(url).catch(() => ''))));
    const css = [inline, ...links.map((url) => loaded.get(url))].join('\n');
    const faces = mostUseful(facesIn(css), css, announced);
    const files = await Promise.all(
      faces.map(async (face) => ({ face, data: await file(face).catch(() => '') }))
    );
    let room = MOST_BYTES;
    const rules = files.flatMap(({ face, data }) => {
      if (!data || data.length > room) return [];
      room -= data.length;
      inside.push(face.url);
      return `@font-face{${face.rest.replace(/;?$/, ';')}src:url(${data}) format("${/woff2/i.test(face.format) ? 'woff2' : 'woff'}")}`;
    });
    if (rules.length) fonts = `<style data-mirror-fonts>${contained(rules.join(''))}</style>`;
  };
  await Promise.race([collect().catch(() => {}), new Promise((done) => setTimeout(done, PATIENCE_MS + 400))]);
  let room = MOST_CSS;
  const whole = html.replace(/<link\b[^>]*>/gi, (tag) => {
    const css = /\brel="[^"]*\bstylesheet\b/i.test(tag) && loaded.get(hrefOf(tag));
    if (!css || css.length > room || /\b(disabled|rel="[^"]*alternate)\b/i.test(tag)) return tag;
    room -= css.length;
    const media = /\bmedia="[^"]*"/i.exec(tag)?.[0];
    return `<style${media ? ` ${media}` : ''}>${contained(css.replace(/^\uFEFF|@charset [^;]+;/g, ''))}</style>`;
  });
  const drawn = await withDrawings(whole);
  if (!fonts) return drawn;
  // The rules these replace would only be asked for in vain.
  return drawn
    .replace(/@font-face\s*\{[^}]*\}/gi, (rule) => (inside.some((url) => rule.includes(url)) ? '' : rule))
    .replace(/<\/head>/i, () => `${fonts}</head>`);
}

/** CSS that cannot end its own element. */
const contained = (css: string): string => css.replace(/<\//g, '<\\/');

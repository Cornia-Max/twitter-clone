import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import { openDocument } from './dom';
import { MirrorError } from './guard';
import { requestPage } from './http';
import { resolveNewsLink } from './news';
import { hostOf, httpsUrl, plain, plainValue, toMs } from './text';
import type { ArticleView } from '@/contracts/mirror';

/* Reader view: the article itself, unaltered, without the site around it. */

const KEEP: Record<string, string[]> = {
  a: ['href'],
  img: ['src', 'alt', 'width', 'height'],
  time: ['datetime'],
  td: ['colspan', 'rowspan'],
  th: ['colspan', 'rowspan', 'scope'],
  ol: ['start'],
  code: ['class']
};
const ALLOWED = new Set(
  'a abbr b blockquote br caption cite code dd del div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 hr i img ins kbd li mark ol p picture pre q s samp section small span strong sub sup table tbody td tfoot th thead time tr u ul var'.split(
    ' '
  )
);
const DROP = new Set(
  'script style noscript iframe object embed svg math form input button select textarea video audio canvas template link meta base title head'.split(
    ' '
  )
);

/** Allow-list sanitiser working on the parsed tree. Unknown elements are replaced by their children. */
export function sanitize(root: Element, base: string): void {
  for (const element of [...root.querySelectorAll('*')]) {
    const tag = element.localName.toLowerCase();
    if (DROP.has(tag)) {
      element.remove();
      continue;
    }
    if (!ALLOWED.has(tag)) {
      element.replaceWith(...element.childNodes);
      continue;
    }
    for (const { name, value } of [...element.attributes]) {
      if (!KEEP[tag]?.includes(name.toLowerCase())) element.removeAttribute(name);
      else if (/^(href|src)$/i.test(name)) {
        const url = httpsUrl(value, base);
        if (url) element.setAttribute(name, url);
        else element.removeAttribute(name);
      }
    }
    if (tag === 'img' && !element.getAttribute('src')) element.remove();
    if (tag === 'a') {
      element.setAttribute('rel', 'noopener noreferrer nofollow');
      element.setAttribute('target', '_blank');
    }
  }
}

interface LinkedData {
  headline?: string;
  articleBody?: string;
  datePublished?: string;
  author?: { name?: string } | { name?: string }[] | string;
  publisher?: { name?: string };
}
function linkedData(document: Document): LinkedData {
  for (const script of document.querySelectorAll('script[type="application/ld+json"]'))
    try {
      const parsed = JSON.parse(script.textContent ?? '') as
        Record<string, unknown> | Record<string, unknown>[];
      const nodes = (Array.isArray(parsed) ? parsed : [parsed]).flatMap((node) =>
        Array.isArray(node['@graph']) ? (node['@graph'] as Record<string, unknown>[]) : [node]
      );
      const found = nodes.find((node) => /Article|BlogPosting|Report/.test(String(node?.['@type'])));
      if (found) return found as LinkedData;
    } catch {
      // Publishers ship broken JSON often enough.
    }
  return {};
}

const authorName = (author: LinkedData['author']): string | undefined =>
  typeof author === 'string'
    ? author
    : Array.isArray(author)
      ? author
          .map((a) => a?.name)
          .filter(Boolean)
          .join(', ')
      : author?.name;

/** Same picture at another size or in another format still counts as the same. */
const imageKey = (url: string | undefined): string =>
  (url ?? '')
    .split('?')[0]
    .split('/')
    .at(-1)!
    .replace(/[-_]?\d{1,5}x\d{1,5}|\.\w{1,5}$/g, '')
    .toLowerCase();

const escape = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** "Headline | Site" and "Headline - Site" without the site. */
export function bareTitle(title: string, names: string[]): { title: string; site?: string } {
  const [, headline, tail] = /^(.*\S)\s+[|\-–—·»]\s+([^|]+)$/.exec(title) ?? [];
  const key = (text: string): string => text.toLowerCase().replace(/^the |\.\w+$|[^\p{L}\p{N}]/gu, '');
  return headline && names.some((name) => name && key(name) === key(tail))
    ? { title: headline, site: tail }
    : { title };
}

export function readArticle(html: string, url: string): ArticleView | null {
  const document = openDocument(html);
  const meta = (...names: string[]): string | undefined => {
    for (const name of names) {
      const value = document
        .querySelector(`meta[property="${name}"], meta[name="${name}"], meta[itemprop="${name}"]`)
        ?.getAttribute('content')
        ?.trim();
      if (value) return plainValue(value);
    }
    return undefined;
  };
  const data = linkedData(document);
  const heroImage = httpsUrl(meta('og:image:secure_url', 'og:image', 'twitter:image'), url);
  const published = toMs(
    meta(
      'article:published_time',
      'datePublished',
      'publishedDate',
      'publish-date',
      'pubdate',
      'parsely-pub-date',
      'dc.date.issued',
      'date'
    ) ??
      data.datePublished ??
      document.querySelector('time[datetime]')?.getAttribute('datetime')
  );
  const site = meta('og:site_name') ?? data.publisher?.name ?? hostOf(url);
  const byline = meta('author', 'parsely-author') ?? authorName(data.author);
  const metaTitle = meta('og:title', 'twitter:title') ?? data.headline;

  // Lazy images carry their address in another attribute until a script runs.
  for (const image of document.querySelectorAll('img')) {
    const lazy = ['data-src', 'data-original', 'data-lazy-src']
      .map((a) => image.getAttribute(a))
      .find(Boolean);
    const src = image.getAttribute('src');
    if (lazy && (!src || src.startsWith('data:'))) image.setAttribute('src', lazy);
  }

  const parsed = new Readability(document, { charThreshold: 250 }).parse();
  const { document: body } = parseHTML(
    `<!doctype html><html><body>${parsed?.content ?? ''}</body></html>`
  ) as unknown as { document: Document };
  sanitize(body.body, url);
  const heroKey = imageKey(heroImage);
  for (const image of body.querySelectorAll('img'))
    if (heroKey && imageKey(image.getAttribute('src') ?? undefined) === heroKey)
      (image.closest('figure') ?? image).remove();
  for (const element of [...body.querySelectorAll('p, div, span, figure, section, li')].reverse())
    if (!element.textContent?.trim() && !element.querySelector('img, br, hr')) element.remove();

  let content = body.body.innerHTML.trim();
  let text = [...body.body.querySelectorAll('p, h2, h3, h4, li, blockquote, pre')]
    .filter((element) => !element.parentElement?.closest('li, blockquote'))
    .map((element) => element.textContent?.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n');
  if (text.length < 400 && (data.articleBody?.length ?? 0) > text.length) {
    text = data.articleBody!.trim();
    content = text
      .split(/\n+/)
      .map((paragraph) => `<p>${escape(paragraph.trim())}</p>`)
      .join('');
  }
  if (text.length < 120) return null;
  const host = hostOf(url);
  const bare = bareTitle(plainValue(metaTitle ?? parsed?.title ?? '').slice(0, 1000), [
    site,
    parsed?.siteName ?? '',
    ...host.split('.')
  ]);
  return {
    url,
    title: bare.title,
    site: bare.site ?? (plain(parsed?.siteName ?? site) || site),
    byline: byline && !/^https?:/.test(byline) ? plain(byline).replace(/^by\s+/i, '') : undefined,
    publishedAt: published || undefined,
    heroImage,
    html: content,
    text
  };
}

export async function article(input: string): Promise<ArticleView | null> {
  const url = await resolveNewsLink(input);
  const response = await requestPage(url, {
    accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
    maxBytes: 5_000_000
  });
  if (response.status >= 400) throw new MirrorError('status', 'The publisher refused', response.status);
  if (!/html|xml/.test(response.contentType)) return null;
  return readArticle(response.text(), response.url);
}

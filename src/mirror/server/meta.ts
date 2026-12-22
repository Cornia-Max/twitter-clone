import { tagsIn } from './dom';
import { requestPage } from './http';
import { Lru } from './limits';
import { clip, httpsUrl, plainValue } from './text';

/* What a page says about itself in its head: the picture, title and summary of link previews. */

export interface LinkMeta {
  title?: string;
  description?: string;
  imageUrl?: string;
}

const known = new Lru<LinkMeta>(2000);
const DAY = 86_400_000;

export function parseMeta(html: string, url: string): LinkMeta {
  const values = new Map<string, string>();
  for (const { tag } of tagsIn(html, /<meta\s/)) {
    const name = /\b(?:property|name|itemprop)\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1]?.toLowerCase();
    const content = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const value = content?.[1] ?? content?.[2];
    if (name && value && !values.has(name)) values.set(name, value);
  }
  const first = (...names: string[]): string | undefined =>
    names.map((name) => values.get(name)).find((value) => value?.trim());
  const title = plainValue(
    first('og:title', 'twitter:title') ?? /<title\b[^<>]*>([^<]*)/i.exec(html)?.[1] ?? ''
  );
  const description = plainValue(first('og:description', 'twitter:description', 'description') ?? '');
  return {
    title: title || undefined,
    description: description ? clip(description, 200) : undefined,
    imageUrl: httpsUrl(first('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image'), url)
  };
}

export async function linkMeta(url: string): Promise<LinkMeta> {
  const cached = known.get(url);
  if (cached) return cached;
  try {
    const response = await requestPage(url, { accept: 'text/html', maxBytes: 250_000, timeoutMs: 5000 });
    const meta = response.status === 200 ? parseMeta(response.text(), response.url) : {};
    known.set(url, meta, DAY);
    return meta;
  } catch {
    known.set(url, {}, DAY / 24);
    return {};
  }
}

/** Runs the lookups and waits at most `ms`; those that finish later are ready for the next request. */
export async function linkMetas(urls: string[], ms: number): Promise<Map<string, LinkMeta>> {
  const found = new Map<string, LinkMeta>();
  let open = true;
  await Promise.race([
    Promise.all(
      [...new Set(urls)].map(async (url) => {
        const meta = await linkMeta(url);
        if (open) found.set(url, meta);
      })
    ),
    new Promise((resolve) => setTimeout(resolve, ms))
  ]);
  open = false;
  return found;
}

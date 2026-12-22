import { requestOk } from './http';
import { clip, httpsUrl, num } from './text';
import type { Gif, GifTopic } from '@/contracts/mirror';

/* What the GIF buttons of X and Discord search. Tenor's pages carry their results as data. */

interface Format {
  url?: string;
  dims?: number[];
}
interface TenorGif {
  id?: string;
  media_formats?: Record<string, Format | undefined>;
  content_description?: string;
  h1_title?: string;
  itemurl?: string;
}
interface TenorPage {
  tags?: { trending?: { tags?: { searchterm?: string; image?: string }[] } };
  gifs?: { featured?: { results?: TenorGif[] } };
  universal?: { search?: Record<string, { results?: TenorGif[] } | undefined> };
}

export function gifsFromTenor(html: string): { gifs: Gif[]; topics: GifTopic[] } {
  const [, data] = /<script id="store-cache"[^>]*>([\s\S]*?)<\/script>/.exec(html) ?? [];
  if (!data) throw new Error('The page carries no results.');
  const page = JSON.parse(data) as TenorPage;
  const lists = [page.gifs?.featured, ...Object.values(page.universal?.search ?? {})];
  const seen = new Set<string>();
  const gifs = lists
    .flatMap((list) => list?.results ?? [])
    .flatMap(({ id, media_formats: formats, content_description, h1_title, itemurl }) => {
      const film = formats?.mp4 ?? formats?.mediumgif ?? formats?.gif;
      const url = httpsUrl(film?.url);
      if (!id || !url || seen.has(id)) return [];
      seen.add(id);
      return [
        {
          id,
          url,
          thumbUrl: httpsUrl((formats?.tinywebp ?? formats?.tinygif)?.url) ?? url,
          title: clip(content_description || h1_title || 'GIF', 160),
          width: num(film?.dims?.[0]),
          height: num(film?.dims?.[1]),
          sourceUrl: httpsUrl(itemurl) ?? url
        }
      ];
    });
  const topics = (page.tags?.trending?.tags ?? []).flatMap(({ searchterm, image }) => {
    const imageUrl = httpsUrl(image);
    return searchterm && imageUrl ? [{ term: clip(searchterm, 40), imageUrl }] : [];
  });
  return { gifs, topics };
}

/** Without a query: what is popular right now, and what people look for. */
export async function gifs(query: string): Promise<{ gifs: Gif[]; topics: GifTopic[] }> {
  const slug = encodeURIComponent(
    query
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '')
  );
  const page = await requestOk(`https://tenor.com/${slug ? `search/${slug}-gifs` : ''}`, {
    accept: 'text/html',
    maxBytes: 3_000_000,
    strictSize: true
  });
  return gifsFromTenor(page.text());
}

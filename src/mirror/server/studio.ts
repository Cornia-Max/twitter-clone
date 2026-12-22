import { getJson, requestOk } from './http';
import { clip, httpsUrl, num, plain } from './text';
import type { ArchivePicture, Typeface } from '@/contracts/mirror';

/* What designers work with: pictures that belong to everybody, and typefaces. */

/* ------------------------------------------------- public domain ------------------------------------------------- */

interface CommonsFile {
  title?: string;
  index?: number;
  imageinfo?: {
    url?: string;
    thumburl?: string;
    descriptionurl?: string;
    width?: number;
    height?: number;
    mime?: string;
    extmetadata?: Record<string, { value?: string }>;
  }[];
}

/** Wikimedia only makes thumbnails of certain widths. */
const thumb = (url: string, width: 330 | 1280): string => url.replace(/\/\d+px-/, `/${width}px-`);

export const archiveFromCommons = (answer: { query?: { pages?: CommonsFile[] } }): ArchivePicture[] =>
  (answer.query?.pages ?? [])
    .sort((a, b) => num(a.index) - num(b.index))
    .flatMap((file) => {
      const info = file.imageinfo?.[0];
      const url = httpsUrl(info?.thumburl?.split('?')[0]);
      const free = /public domain|cc0|no restrictions|^pd/i.test(
        plain(info?.extmetadata?.LicenseShortName?.value ?? '')
      );
      if (!info || !url || !free || !/^image\/(jpeg|png|webp)$/.test(info.mime ?? '')) return [];
      return [
        {
          url: thumb(url, 1280),
          thumbUrl: thumb(url, 330),
          title: clip((file.title ?? '').replace(/^File:|\.\w+$/g, '').replace(/_/g, ' '), 120),
          width: num(info.width),
          height: num(info.height),
          credit: `${clip(plain(info.extmetadata?.Artist?.value ?? ''), 60) || 'Unknown author'}, public domain, via Wikimedia Commons`,
          sourceUrl: httpsUrl(info.descriptionurl) ?? url
        }
      ];
    });

export const archiveFromChicago = (answer: {
  data?: {
    id?: number;
    title?: string;
    image_id?: string | null;
    artist_title?: string | null;
    thumbnail?: { width?: number; height?: number } | null;
  }[];
}): ArchivePicture[] =>
  (answer.data ?? []).flatMap(({ id, title, image_id, artist_title, thumbnail }) =>
    image_id && /^[\w-]+$/.test(image_id)
      ? [
          {
            url: `https://www.artic.edu/iiif/2/${image_id}/full/843,/0/default.jpg`,
            thumbUrl: `https://www.artic.edu/iiif/2/${image_id}/full/400,/0/default.jpg`,
            title: clip(title ?? '', 120),
            width: num(thumbnail?.width),
            height: num(thumbnail?.height),
            credit: `${artist_title || 'Unknown artist'}, public domain, Art Institute of Chicago`,
            sourceUrl: `https://www.artic.edu/artworks/${id}`
          }
        ]
      : []
  );

export const archiveFromCleveland = (answer: {
  data?: {
    title?: string;
    url?: string;
    creators?: { description?: string }[];
    images?: { web?: { url?: string; width?: string; height?: string } } | null;
  }[];
}): ArchivePicture[] =>
  (answer.data ?? []).flatMap(({ title, url: page, creators, images }) => {
    const url = httpsUrl(images?.web?.url);
    return url
      ? [
          {
            url,
            thumbUrl: url,
            title: clip(title ?? '', 120),
            width: num(images?.web?.width),
            height: num(images?.web?.height),
            credit: `${clip(creators?.[0]?.description ?? '', 60) || 'Unknown artist'}, CC0, Cleveland Museum of Art`,
            sourceUrl: httpsUrl(page) ?? url
          }
        ]
      : [];
  });

/** Pictures anybody may cut up and print over: public domain and CC0 only. */
export async function archive(query: string, limit: number): Promise<ArchivePicture[]> {
  const count = Math.min(Math.max(limit, 1), 20);
  const commons = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: `filetype:bitmap haslicense:unrestricted ${query}`,
    gsrnamespace: '6',
    gsrlimit: String(count),
    prop: 'imageinfo',
    iiprop: 'url|size|mime|extmetadata',
    iiextmetadatafilter: 'Artist|LicenseShortName',
    iiurlwidth: '1280',
    format: 'json',
    formatversion: '2'
  });
  const words = encodeURIComponent(query);
  const results = await Promise.allSettled([
    getJson<Parameters<typeof archiveFromCommons>[0]>(
      `https://commons.wikimedia.org/w/api.php?${commons}`
    ).then(archiveFromCommons),
    getJson<Parameters<typeof archiveFromChicago>[0]>(
      `https://api.artic.edu/api/v1/artworks/search?q=${words}&query[term][is_public_domain]=true&limit=${count}&fields=id,title,image_id,artist_title,thumbnail`
    ).then(archiveFromChicago),
    getJson<Parameters<typeof archiveFromCleveland>[0]>(
      `https://openaccess-api.clevelandart.org/api/artworks/?q=${words}&cc0&has_image=1&limit=${count}&fields=title,creators,images,url`
    ).then(archiveFromCleveland)
  ]);
  const found = results.map((result) => (result.status === 'fulfilled' ? result.value : []));
  const failed = results.find((result) => result.status === 'rejected');
  if (failed && !found.some((list) => list.length)) throw failed.reason;
  // The best of each first: they answer very different questions well.
  return Array.from({ length: count }, (_, i) => found.flatMap((list) => list[i] ?? []))
    .flat()
    .slice(0, count);
}

/* --------------------------------------------------- typefaces --------------------------------------------------- */

/** Families that are drawn differently for headlines than for small print. Without asking, one gets the small print. */
const OPTICAL: Record<string, [least: number, most: number]> = {
  Fraunces: [9, 144],
  'Source Serif 4': [8, 60],
  Newsreader: [6, 72],
  Literata: [7, 72],
  Playfair: [5, 1200],
  'DM Sans': [9, 40],
  Inter: [14, 32],
  'Bricolage Grotesque': [12, 96]
};

interface Cut {
  axes: string;
  weight: number;
  italic: boolean;
}

/** From exactly what was asked for to what every family has. */
export function cutsOf(family: string, weight: number, italic: boolean, size: number): Cut[] {
  const optical = OPTICAL[family];
  const opsz = optical && Math.min(Math.max(Math.round(size), optical[0]), optical[1]);
  const near = weight > 600 ? 700 : weight === 500 || weight === 600 ? 500 : 400;
  const slant = italic ? 1 : 0;
  const cuts: Cut[] = [
    ...(opsz ? [{ axes: `:ital,opsz,wght@${slant},${opsz},${weight}`, weight, italic }] : []),
    ...(opsz && !italic ? [{ axes: `:opsz,wght@${opsz},${weight}`, weight, italic }] : []),
    ...(italic ? [{ axes: `:ital,wght@1,${weight}`, weight, italic }] : []),
    { axes: `:wght@${weight}`, weight, italic: false },
    ...(near === weight ? [] : [{ axes: `:wght@${near}`, weight: near, italic: false }]),
    ...(italic ? [{ axes: ':ital@1', weight: 400, italic }] : []),
    { axes: '', weight: 400, italic: false }
  ];
  return cuts;
}

/** One typeface of Google Fonts, reduced to the characters that are needed. Null when there is no such family. */
export async function typeface(
  family: string,
  weight: number,
  italic: boolean,
  size: number,
  text: string
): Promise<Typeface | null> {
  const name = encodeURIComponent(family).replace(/%20/g, '+');
  for (const cut of cutsOf(family, weight, italic, size)) {
    const css = await requestOk(
      `https://fonts.googleapis.com/css2?family=${name}${cut.axes}&text=${encodeURIComponent(text)}`,
      { maxBytes: 100_000 }
    ).catch((error: unknown) => {
      // "400 Bad Request" is how this service says that it does not have such a cut.
      if ((error as { status?: number }).status === 400) return null;
      throw error;
    });
    const url = css && /url\((https:\/\/fonts\.gstatic\.com\/[^)\s]+)\)/.exec(css.text())?.[1];
    if (!url) continue;
    const file = await requestOk(url, { maxBytes: 600_000, strictSize: true });
    return {
      family,
      weight: cut.weight,
      italic: cut.italic,
      dataUrl: `data:${file.contentType.split(';')[0] || 'font/ttf'};base64,${file.body.toString('base64')}`
    };
  }
  return null;
}

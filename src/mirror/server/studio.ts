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

export const archiveFromWellcome = (answer: {
  results?: {
    id?: string;
    thumbnail?: { url?: string };
    locations?: { license?: { id?: string } }[];
    source?: { id?: string; title?: string };
    aspectRatio?: number;
  }[];
}): ArchivePicture[] =>
  (answer.results ?? []).flatMap(({ thumbnail, locations, source, aspectRatio }) => {
    const [, image] =
      /^https:\/\/iiif\.wellcomecollection\.org\/image\/([\w.-]+)\//.exec(thumbnail?.url ?? '') ?? [];
    if (!image || !locations?.some(({ license }) => /^(?:pdm|cc-0)$/.test(license?.id ?? ''))) return [];
    const at = (width: number): string =>
      `https://iiif.wellcomecollection.org/image/${image}/full/${width},/0/default.jpg`;
    return [
      {
        url: at(1200),
        thumbUrl: at(400),
        title: clip(source?.title ?? '', 120),
        width: aspectRatio ? 1200 : 0,
        height: aspectRatio ? Math.round(1200 / aspectRatio) : 0,
        credit: 'public domain, Wellcome Collection',
        sourceUrl: `https://wellcomecollection.org/works/${source?.id ?? ''}`
      }
    ];
  });

export const archiveFromNasa = (answer: {
  collection?: {
    items?: { data?: { nasa_id?: string; title?: string }[]; links?: { href?: string; rel?: string }[] }[];
  };
}): ArchivePicture[] =>
  (answer.collection?.items ?? []).flatMap(({ data, links }) => {
    const url = httpsUrl(links?.find(({ href }) => /~thumb\.jpg$/i.test(href ?? ''))?.href);
    const { nasa_id, title } = data?.[0] ?? {};
    return url && nasa_id
      ? [
          {
            url: url.replace(/~thumb(\.jpg)$/i, '~medium$1'),
            thumbUrl: url,
            title: clip(title ?? '', 120),
            width: 0,
            height: 0,
            credit: 'NASA',
            sourceUrl: `https://images.nasa.gov/details/${encodeURIComponent(nasa_id)}`
          }
        ]
      : [];
  });

/** Words that say what kind of picture is wanted, not what is on it. */
const KIND =
  /^(?:old|vintage|antique|historic(?:al)?|early|public|domain|coloured|colored|engrav\w*|etchings?|lithographs?|woodcuts?|plates?|prints?|draw(?:n|ings?)|diagrams?|illustrat\w*|photo\w*|pictures?|images?|botanical|scientific|technical|patent|close|up|with|from|the|of|and|for|in|on|an?)$/;
/** Designers want things here, and nobody has to meet the insides of a hospital because of a poster. */
const PEOPLE =
  /\b(?:m[ae]n|wom[ae]n|girls?|boys?|bab(?:y|ies)|child(?:ren)?|famil(?:y|ies)|lad(?:y|ies)|gentlem[ae]n|portraits?|self-portrait|nudes?|naked|saints?|st\.|virgin|christ|jesus|madonna|angels?|prisoners?|patients?|doctors?|physicians?|surgeons?|nurses?|soldiers?|sailors?|slaves?|vendors?|workers?|employees?|astronauts?|crew|commander|barber|player|hunters?|king|queen|monks?|priests?)\b/i;
const GRIM =
  /\b(?:diseas\w*|syphil\w*|leprosy|smallpox|tumou?rs?|cysts?|surg\w+|amput\w*|dissect\w*|corpses?|skulls?|wounds?|lesions?|urin\w*|f(?:o?e)t(?:al|us)|genital\w*|breasts?|navel|tortur\w*|execut\w*|punish\w*|sex|war|dead|death)\b/i;

const wordsIn = (text: string): string[] =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .match(/[\p{L}\d]{2,}/gu) ?? [];
const stem = (word: string): string => word.replace(/(?:ies|es|s|ing|y)$/, '');

/** What a search is about, without the kind of picture. */
export const subjectOf = (query: string): string[] => wordsIn(query).filter((word) => !KIND.test(word));

/** How much of the subject a title names. 0 when it is something else, or nothing for a designer. */
export function fits(title: string, subject: string[]): number {
  if (PEOPLE.test(title) || GRIM.test(title)) return 0;
  const words = wordsIn(title).map(stem);
  const hits = subject
    .map(stem)
    .filter((word) => words.some((other) => other === word || other.startsWith(word)));
  return hits.length >= Math.ceil(subject.length / 3) ? hits.length : 0;
}

/** Pictures anybody may cut up and print over: public domain and CC0 only, and only what the words really name. */
export async function archive(query: string, limit: number): Promise<ArchivePicture[]> {
  const count = Math.min(Math.max(limit, 1), 20);
  const subject = subjectOf(query);
  if (!subject.length) return [];
  const about = encodeURIComponent(subject.join(' '));
  const commons = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: `filetype:bitmap haslicense:unrestricted ${query}`,
    gsrnamespace: '6',
    gsrlimit: '20',
    prop: 'imageinfo',
    iiprop: 'url|size|mime|extmetadata',
    iiextmetadatafilter: 'Artist|LicenseShortName',
    iiurlwidth: '1280',
    format: 'json',
    formatversion: '2'
  });
  const results = await Promise.allSettled([
    getJson<Parameters<typeof archiveFromWellcome>[0]>(
      `https://api.wellcomecollection.org/catalogue/v2/images?query=${about}&locations.license=pdm,cc-0&pageSize=40`
    ).then(archiveFromWellcome),
    getJson<Parameters<typeof archiveFromCommons>[0]>(
      `https://commons.wikimedia.org/w/api.php?${commons}`
    ).then(archiveFromCommons),
    getJson<Parameters<typeof archiveFromChicago>[0]>(
      `https://api.artic.edu/api/v1/artworks/search?q=${about}&query[term][is_public_domain]=true&limit=30&fields=id,title,image_id,artist_title,thumbnail`
    ).then(archiveFromChicago),
    getJson<Parameters<typeof archiveFromCleveland>[0]>(
      `https://openaccess-api.clevelandart.org/api/artworks/?q=${about}&cc0&has_image=1&limit=30&fields=title,creators,images,url`
    ).then(archiveFromCleveland),
    getJson<Parameters<typeof archiveFromNasa>[0]>(
      `https://images-api.nasa.gov/search?q=${about}&media_type=image&page_size=20`
    ).then(archiveFromNasa)
  ]);
  const found = results.map((result) =>
    result.status === 'fulfilled'
      ? result.value
          .map((picture) => ({ picture, hits: fits(picture.title, subject) }))
          .filter(({ hits }) => hits)
          .sort((a, b) => b.hits - a.hits)
      : []
  );
  const failed = results.filter((result) => result.status === 'rejected');
  if (failed.length === results.length) throw failed[0].reason;
  // The best of each first: they answer very different questions well.
  const mixed = Array.from({ length: 40 }, (_, i) => found.flatMap((list) => list[i] ?? [])).flat();
  const titles = new Set<string>();
  return mixed
    .sort((a, b) => b.hits - a.hits)
    .flatMap(({ picture }) => {
      if (titles.has(picture.title)) return [];
      titles.add(picture.title);
      return [picture];
    })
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

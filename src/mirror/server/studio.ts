import { american, best, grim, lookOf, subjectOf, tagsFor } from '../archive';
import { getJson, requestOk } from './http';
import { clip, httpsUrl, num, plain } from './text';
import type { ArchivePicture, Typeface } from '@/contracts/mirror';

/* What designers work with: pictures that belong to everybody, and typefaces. */

/* ------------------------------------------------- public domain ------------------------------------------------- */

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
            thumbUrl: `https://www.artic.edu/iiif/2/${image_id}/full/600,/0/default.jpg`,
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
        // Whoever crops one leaf out of a plate needs all of its pixels.
        url: at(2400),
        thumbUrl: at(600),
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

interface FlickrFeed {
  items?: { title?: string; link?: string; media?: { m?: string }; tags?: string; description?: string }[];
}
interface House {
  id: string;
  /** What all of its pictures are. */
  what: string;
  credit: string;
}
/** Insects, wings, flowers and feathers so close that every hair shows, on black. */
const BEE_LAB: House = {
  id: '54563451@N08',
  what: 'close-up photograph',
  credit: 'photograph, public domain, USGS Native Bee Inventory and Monitoring Lab'
};
/** The plates of three centuries of books about animals and plants. */
const HERITAGE: House = {
  id: '61021753@N02',
  what: 'plate from an old book',
  credit: 'Biodiversity Heritage Library'
};

/** What a public institution shows on Flickr under one of these tags. The titles there are mostly numbers. */
export const archiveFromFlickr = (answer: FlickrFeed, wanted: string[], house: House): ArchivePicture[] =>
  (answer.items ?? []).flatMap(({ title = '', link, media, tags = '', description = '' }) => {
    const [, file] =
      /^(https:\/\/live\.staticflickr\.com\/\d+\/\d+_[\da-f]+)_m\.jpg$/.exec(media?.m ?? '') ?? [];
    const named = tags.split(' ').filter((tag) => wanted.includes(tag));
    if (!file || !named.length || grim(tags)) return [];
    const [, width, height] = /width="(\d+)" height="(\d+)"/.exec(description) ?? [];
    const own = /^n?\d+(?:_w\d+)?$/.test(title.trim()) ? '' : title.replace(/_(?:19|20)\d\d.*$/, '');
    return [
      {
        url: `${file}_b.jpg`,
        thumbUrl: `${file}_z.jpg`,
        title: clip([`${named.join(', ')} (${house.what})`, plain(own)].filter(Boolean).join(': '), 120),
        width: Math.round((num(width) * 1024) / 240),
        height: Math.round((num(height) * 1024) / 240),
        credit: house.credit,
        sourceUrl: httpsUrl(link) ?? `${file}_b.jpg`
      }
    ];
  });

/** Photographs of the Library of Congress: titles that name the thing, and scans of any size. */
export const archiveFromCongress = (answer: {
  results?: { title?: string; image_url?: string[]; url?: string }[];
}): ArchivePicture[] =>
  (answer.results ?? []).flatMap(({ title = '', image_url = [], url: page }) => {
    // "…/8b37022v.jpg#h=765&w=1024", with other letters for the smaller ones.
    const sizes = image_url.flatMap((address) => {
      const [, file, h, w] = /^(https:\/\/tile\.loc\.gov\/[^#]+\.jpg)#h=(\d+)&w=(\d+)/.exec(address) ?? [];
      return file ? [{ file, w: Number(w), h: Number(h) }] : [];
    });
    const large = sizes.at(-1);
    if (!large || large.w < 700) return [];
    return [
      {
        url: large.file,
        thumbUrl: (sizes.find(({ w }) => w >= 500) ?? large).file,
        title: clip(title.replace(/^\[?Untitled photo, possibly related to: /, ''), 120),
        width: large.w,
        height: large.h,
        credit: 'photograph, public domain, Library of Congress',
        sourceUrl: httpsUrl(page) ?? large.file
      }
    ];
  });

interface MetObject {
  objectID?: number;
  isPublicDomain?: boolean;
  primaryImage?: string;
  primaryImageSmall?: string;
  title?: string;
  objectName?: string;
  artistDisplayName?: string;
  objectURL?: string;
}

export const archiveFromMet = (objects: MetObject[]): ArchivePicture[] =>
  objects.flatMap((object) => {
    const url = httpsUrl(object.primaryImage);
    if (!url || !object.isPublicDomain) return [];
    // The address the museum gives only leads to this one, without the header that lets a page read the picture.
    const direct = (address: string): string =>
      address.replace('https://images.metmuseum.org/', 'https://images2.metmuseum.org/');
    const [title = '', kind = ''] = [object.title, object.objectName].map((text) => plain(text ?? ''));
    return [
      {
        url: direct(url),
        thumbUrl: direct(httpsUrl(object.primaryImageSmall) ?? url),
        title: clip(
          kind && !title.toLowerCase().includes(kind.toLowerCase()) ? `${title} (${kind})` : title,
          120
        ),
        width: 0,
        height: 0,
        credit: `${object.artistDisplayName || 'Unknown maker'}, public domain, The Metropolitan Museum of Art`,
        sourceUrl: httpsUrl(object.objectURL) ?? url
      }
    ];
  });

async function met(about: string): Promise<ArchivePicture[]> {
  const base = 'https://collectionapi.metmuseum.org/public/collection';
  const { objectIDs } = await getJson<{ objectIDs?: number[] | null }>(
    `${base}/v1.1/search?q=${about}&hasImages=true&isPublicDomain=true&limit=14`
  );
  const objects = await Promise.allSettled(
    (objectIDs ?? []).slice(0, 14).map((id) => getJson<MetObject>(`${base}/v1/objects/${id}`))
  );
  return archiveFromMet(objects.flatMap((object) => (object.status === 'fulfilled' ? object.value : [])));
}

/** Pictures anybody may cut up and print over: public domain and CC0 only, and only what the words really name. */
export async function archive(query: string, limit: number): Promise<ArchivePicture[]> {
  const count = Math.min(Math.max(limit, 1), 24);
  const subject = subjectOf(query);
  if (!subject.length) return [];
  const about = encodeURIComponent(subject.join(' '));
  const look = lookOf(query);
  const tags = tagsFor(subject);
  const flickr = (house: House): Promise<ArchivePicture[]> =>
    getJson<FlickrFeed>(
      `https://www.flickr.com/services/feeds/photos_public.gne?id=${encodeURIComponent(house.id)}&tags=${encodeURIComponent(tags.join(','))}&tagmode=any&format=json&nojsoncallback=1`
    ).then((answer) => archiveFromFlickr(answer, tags, house));
  // Takes its time, and is worth it for photographs only.
  const congress = (collection: string): Promise<ArchivePicture[]> | [] =>
    look === 'photograph'
      ? getJson<Parameters<typeof archiveFromCongress>[0]>(
          `https://www.loc.gov/collections/${collection}/?q=${encodeURIComponent(subject.map(american).join(' '))}&fo=json&c=25&at=results`,
          { timeoutMs: 12_000 }
        ).then(archiveFromCongress)
      : [];
  const results = await Promise.allSettled([
    look === 'engraving' ? [] : flickr(BEE_LAB),
    look === 'photograph' ? [] : flickr(HERITAGE),
    getJson<Parameters<typeof archiveFromWellcome>[0]>(
      `https://api.wellcomecollection.org/catalogue/v2/images?query=${about}&locations.license=pdm,cc-0&pageSize=40`
    ).then(archiveFromWellcome),
    met(about),
    // Mills, tools, fields and streets from 1935 to 1944; towns, harbours, ships and trains from 1890 to 1920.
    congress('fsa-owi-black-and-white-negatives'),
    congress('detroit-publishing-company'),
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
  const failed = results.filter((result) => result.status === 'rejected');
  if (failed.length === results.length) throw failed[0].reason;
  return best(
    results.map((result) => (result.status === 'fulfilled' ? result.value : [])),
    query,
    count
  );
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

import { clip, httpsUrl, num, plain } from './server/text';
import { ask } from './store';
import type { ArchivePicture, MirrorApi } from '@/contracts/mirror';

/* Wikimedia Commons, asked by the browser itself: a hosted server shares its address with many strangers and is turned
   away because of them. */

type Picture = Awaited<ReturnType<MirrorApi['images']>>[number];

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
    extmetadata?: Record<string, { value?: string } | undefined>;
  }[];
}
export interface CommonsAnswer {
  query?: { pages?: CommonsFile[] };
}

const search = (words: string, limit: number, width: number): Promise<CommonsAnswer> =>
  ask<CommonsAnswer>(
    'images',
    'https://commons.wikimedia.org/w/api.php',
    {
      action: 'query',
      generator: 'search',
      gsrsearch: words,
      gsrnamespace: 6,
      gsrlimit: limit,
      prop: 'imageinfo',
      iiprop: 'url|size|mime|extmetadata',
      iiextmetadatafilter: 'Artist|LicenseShortName|ObjectName',
      iiurlwidth: width,
      format: 'json',
      formatversion: 2,
      origin: '*'
    },
    {}
  );

const filesOf = (answer: CommonsAnswer) =>
  [...(answer.query?.pages ?? [])]
    .sort((a, b) => num(a.index) - num(b.index))
    .flatMap(({ title = '', imageinfo }) => {
      const info = imageinfo?.[0];
      const url = httpsUrl(info?.url);
      if (!info || !url) return [];
      const meta = (name: string): string => plain(info.extmetadata?.[name]?.value ?? '');
      return [
        {
          info,
          url,
          name: title.replace(/^File:|\.\w+$/g, '').replace(/_/g, ' '),
          author: clip(meta('Artist'), 80) || 'Unknown author',
          license: meta('LicenseShortName'),
          title: meta('ObjectName'),
          width: num(info.width),
          height: num(info.height),
          sourceUrl: httpsUrl(info.descriptionurl) ?? url
        }
      ];
    });

export const imagesFromCommons = (answer: CommonsAnswer): Picture[] =>
  filesOf(answer).flatMap(({ info, url, name, author, license, title, width, height, sourceUrl }) =>
    /^image\/(jpeg|png|webp|gif)$/.test(info.mime ?? '')
      ? [
          {
            url,
            thumbUrl: httpsUrl(info.thumburl) ?? url,
            title: title || name,
            width,
            height,
            credit: [author, license, 'via Wikimedia Commons'].filter(Boolean).join(', '),
            sourceUrl
          }
        ]
      : []
  );

/** Wikimedia only makes thumbnails of certain widths. */
const thumb = (url: string, width: 330 | 1280): string =>
  url.split('?')[0].replace(/\/\d+px-/, `/${width}px-`);

/** Only what belongs to everybody. */
export const archiveFromCommons = (answer: CommonsAnswer): ArchivePicture[] =>
  filesOf(answer).flatMap(({ info, name, author, license, width, height, sourceUrl }) => {
    const url = httpsUrl(info.thumburl);
    return url &&
      /^image\/(jpeg|png|webp)$/.test(info.mime ?? '') &&
      /public domain|cc0|no restrictions|^pd/i.test(license)
      ? [
          {
            url: thumb(url, 1280),
            thumbUrl: thumb(url, 330),
            title: clip(name, 120),
            width,
            height,
            credit: `${author}, public domain, via Wikimedia Commons`,
            sourceUrl
          }
        ]
      : [];
  });

export const commons = {
  images: async (query: string, limit: number): Promise<Picture[]> =>
    imagesFromCommons(await search(`filetype:bitmap ${query}`, limit, 640)),
  archive: async (query: string): Promise<ArchivePicture[]> =>
    archiveFromCommons(await search(`filetype:bitmap haslicense:unrestricted ${query}`, 20, 1280))
};

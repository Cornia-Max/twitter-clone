import { mirror } from '@/mirror';
import { mimeOf } from '@/ui/mime';

/** A picture of the real world, with whom it belongs to. */
export interface Found {
  url: string;
  thumbUrl: string;
  title: string;
  width: number;
  height: number;
  /** Author, licence and archive in one line. */
  credit: string;
  sourceUrl: string;
}

const PICTURE = /\.(?:png|jpe?g|webp|gif|svg)$/i;
/** What was found here before, so that a file saved later still knows its author. */
const credits = new Map<string, Found>();
const remember = (found: Found[]): Found[] => {
  for (const one of found) credits.set(one.url, one);
  return found;
};

/** A sentence instead of a list when there is nothing. */
export async function findPictures(words: string, repo?: string): Promise<Found[] | string> {
  if (repo) return ofRepo(repo, words);
  const seen = new Set<string>();
  const found = [...(await mirror.images(words, 12)), ...(await mirror.archive(words, 6))]
    .filter(({ url }) => !seen.has(url) && seen.add(url))
    .slice(0, 12);
  return found.length
    ? remember(found)
    : `No picture was found for "${words}". Fewer or plainer words may help.`;
}

/** The pictures of a repository on the real Hugging Face: its files, and what a dataset shows in its viewer. */
async function ofRepo(id: string, words: string): Promise<Found[] | string> {
  const name = id.replace(/^(?:https?:\/\/)?(?:www\.)?huggingface\.co\//, '').replace(/^\/+|\/+$/g, '');
  const wanted = /^(datasets|spaces)\//.exec(name)?.[1];
  const bare = name.replace(/^(?:datasets|spaces|models)\//, '');
  const types = wanted ? [wanted as 'datasets' | 'spaces'] : (['datasets', 'models', 'spaces'] as const);
  for (const type of types) {
    const repo = await mirror.hfRepo(type, bare);
    if (!repo) continue;
    const sourceUrl = `https://huggingface.co/${type === 'models' ? '' : `${type}/`}${bare}`;
    const license = licenseOf(repo);
    const credit = `${bare} on Hugging Face${license ? `, licence ${license}` : ', no licence stated'}`;
    const files = filesOf(repo)
      .filter((path) => PICTURE.test(path))
      .sort(
        (a, b) =>
          Number(b.toLowerCase().includes(words.toLowerCase())) -
          Number(a.toLowerCase().includes(words.toLowerCase()))
      )
      .slice(0, 12)
      .map((path) => {
        const url = `${sourceUrl}/resolve/main/${path.split('/').map(encodeURIComponent).join('/')}`;
        return { url, thumbUrl: url, title: path, width: 0, height: 0, credit, sourceUrl };
      });
    if (files.length) return remember(files);
    if (type === 'datasets') {
      const rows = await mirror.hfRows(bare, 12);
      const shown =
        JSON.stringify(rows ?? null).match(/https:\/\/[^"\\\s]+?\.(?:png|jpe?g|webp)(?:\?[^"\\\s]*)?/gi) ??
        [];
      if (shown.length)
        return remember(
          [...new Set(shown)].slice(0, 12).map((url, i) => ({
            url,
            thumbUrl: url,
            title: `row ${i + 1}`,
            width: 0,
            height: 0,
            credit,
            sourceUrl
          }))
        );
    }
    return `${bare} is there, but it has no pictures among its files.`;
  }
  return `${bare} was not found on Hugging Face.`;
}

const filesOf = (repo: object): string[] => {
  const list =
    (repo as { files?: unknown; siblings?: unknown }).files ?? (repo as { siblings?: unknown }).siblings;
  return Array.isArray(list)
    ? list.flatMap((file: unknown) => {
        const path =
          typeof file === 'string'
            ? file
            : ((file as { path?: string; rfilename?: string }).path ??
              (file as { rfilename?: string }).rfilename);
        return path ? [path] : [];
      })
    : [];
};
const licenseOf = (repo: object): string => {
  const { license, tags } = repo as { license?: string; tags?: string[] };
  return license ?? tags?.find((tag) => tag.startsWith('license:'))?.slice(8) ?? '';
};

const LARGEST = 12_000_000;

/** The file behind an address, or why there is none. */
export async function pictureFile(
  address: string
): Promise<{ bytes: Uint8Array; mime: string; name: string; credit: string; title: string } | string> {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return `"${address}" is not an address.`;
  }
  if (url.protocol !== 'https:') return 'Only https addresses can be downloaded.';
  // "Blob" pages of Hugging Face show a file; "resolve" is the file.
  if (url.host === 'huggingface.co') url.pathname = url.pathname.replace('/blob/', '/resolve/');
  let bytes: Uint8Array | undefined;
  let mime = '';
  let why = 'the server did not answer';
  try {
    const answer = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    why = `${answer.status} ${answer.statusText}`.trim();
    if (answer.ok) {
      mime = answer.headers.get('content-type')?.split(';')[0] ?? '';
      bytes = new Uint8Array(await answer.arrayBuffer());
    }
  } catch {
    // Servers that let no other page read them are asked by the mirror.
  }
  if (!bytes) {
    const answer = await mirror.raw(url.href, { base64: true });
    if (answer) {
      why = answer.truncated ? 'the file is too large' : `HTTP ${answer.status}`;
      if (answer.status === 200 && !answer.truncated) {
        mime = answer.contentType.split(';')[0];
        bytes = Uint8Array.from(atob(answer.body), (c) => c.charCodeAt(0));
      }
    }
  }
  if (!bytes) return `${url.href} was not downloaded: ${why}.`;
  if (!mime.startsWith('image/')) mime = PICTURE.test(url.pathname) ? mimeOf(url.pathname) : mime;
  if (!mime.startsWith('image/')) return `${url.href} is ${mime || 'no picture'}, not a picture.`;
  if (bytes.length > LARGEST) return `${url.href} is too large (${Math.round(bytes.length / 1e6)} MB).`;
  const known = credits.get(address) ?? credits.get(url.href);
  const last = decodeURIComponent(url.pathname.split('/').pop() || 'picture');
  return {
    bytes,
    mime,
    name: last.replace(/[\\/:*?"<>|]+/g, ' ').slice(-90),
    title: known?.title ?? '',
    credit: known ? `${known.credit}. Source: ${known.sourceUrl}` : ''
  };
}

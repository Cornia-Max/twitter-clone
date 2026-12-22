import { hash } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { load } from '@/world/pictures/files';
import { isAnybodys, pictureHash, type SourceFile } from './compare';
import { takedowns } from './state';
import type { Located } from '@/world/published';

/* The insides of published things, read once per version. */

const TEXT =
  /\.(?:md|txt|rst|html?|css|scss|m?[jt]sx?|vue|svelte|py|ipynb|rb|go|rs|java|kt|swift|c|h|cc|cpp|hpp|cs|php|sh|sql|toml|ya?ml|json|jsonl|csv|tsv|tex|jinja)$/i;
const LARGEST = 300_000;
const MOST = 250;

/** The disk behind it, when it is made of files. */
export function volumeOf(item: Located): string | undefined {
  if (item.volume) return item.volume;
  if (item.platform === 'github')
    return tryService('github')?.repo(new URL(item.url).pathname.slice(1).split('/').slice(0, 2).join('/'))
      ?.volume;
  if (item.platform === 'huggingface') {
    const colon = item.ref.indexOf(':');
    const [type, id] = [item.ref.slice(0, colon), item.ref.slice(colon + 1)];
    return tryService('hub')
      ?.repos()
      .find((repo) => repo.type === type && repo.id.toLowerCase() === id.toLowerCase())?.volume;
  }
  if (item.platform === 'vercel') {
    const project = tryService('web')
      ?.projects()
      .find(({ id, defaultHost, domains }) => {
        const { host } = new URL(item.url);
        return id === item.ref || host === defaultHost || domains.some(({ name }) => name === host);
      });
    // While a site is switched off its newest version waits for the day it comes back.
    const live = project?.deployments.find(({ id, target, readyAt }) =>
      project.productionId ? id === project.productionId : target !== 'preview' && !!readyAt
    );
    return live?.sourceVolume ?? live?.volume;
  }
  return undefined;
}

export async function readFiles(volume: string, dir = '/'): Promise<SourceFile[]> {
  const files = (await vfs.tree(volume, dir).catch(() => []))
    .filter(
      ({ type, path, size }) =>
        type === 'file' &&
        size > 0 &&
        size < LARGEST &&
        (TEXT.test(path) || /licen[cs]e|copying|notice/i.test(path))
    )
    .filter(({ path }) => !isAnybodys(path) || /licen[cs]e|copying|notice/i.test(path.split('/').pop() ?? ''))
    .slice(0, MOST);
  const prefix = dir === '/' ? 1 : dir.length + 1;
  return Promise.all(
    files.map(async ({ path }) => ({
      path: path.slice(prefix),
      text: await vfs.readText(volume, path).catch(() => '')
    }))
  );
}

/** Changes when what everybody can see changes. Likes and stars do not count. */
export async function versionOf(item: Located): Promise<string> {
  const volume = volumeOf(item);
  if (!volume) return hash(item.shows.replace(/\d[\d.,kKmM]* (?:stars|likes|downloads)/g, '')).toString(36);
  const files = await vfs.tree(volume).catch(() => []);
  return hash(
    files
      .filter(({ type, path }) => type === 'file' && !path.startsWith('/.git/'))
      .map(({ path, size, mtime }) => `${path}:${size}:${mtime}`)
      .join('\n')
  ).toString(36);
}

export function picturesOf(item: Located): string[] {
  if (item.pictures) return item.pictures;
  if (item.platform !== 'x') return [];
  return (tryService('social')?.post(item.ref)?.media ?? []).flatMap(({ kind, url, posterUrl }) =>
    kind === 'image' ? [url] : posterUrl ? [posterUrl] : []
  );
}

/** The perceptual hash of a picture, worked out once. Null when it cannot be read or shows nothing. */
export async function hashOf(url: string): Promise<string | null> {
  const known = takedowns.get().pictures[url];
  if (known !== undefined) return known || null;
  const loaded = await load({ kind: 'image', url }, 256).catch(() => null);
  if (!loaded) return null;
  const small = document.createElement('canvas');
  [small.width, small.height] = [9, 8];
  const context = small.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.imageSmoothingQuality = 'high';
  context.drawImage(loaded.canvas, 0, 0, 9, 8);
  const { data } = context.getImageData(0, 0, 9, 8);
  const grey = Array.from(
    { length: 72 },
    (_, i) => 0.3 * data[i * 4] + 0.59 * data[i * 4 + 1] + 0.11 * data[i * 4 + 2]
  );
  const print = pictureHash(grey);
  takedowns.set((s) => void (s.pictures[url] = print ?? ''));
  return print;
}

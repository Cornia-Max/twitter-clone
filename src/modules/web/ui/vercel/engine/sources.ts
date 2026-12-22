import { mirror } from '@/mirror';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { currentAccount } from '@/world/accounts';
import type { PickedFile } from '@/ui/file-picker';
import type { Template } from '../templates';

/** Code on its way into a project, waiting in a volume of its own. */
export interface Source {
  volume: string;
  root: string;
  name: string;
  /** The player's own repository, which keeps building on every push. */
  repo?: { fullName: string; branch: string };
  /** Where a copy came from. */
  from?: string;
}

const VOLUME = 'vercel_';

const fresh = (): string => `${VOLUME}${newId('src')}`;

/** A project's own copy of its code; removed together with the project. */
export const isOwnCopy = (volume: string): boolean => volume.startsWith(VOLUME);

export interface OwnRepo {
  fullName: string;
  name: string;
  volume: string;
  branch: string;
  private: boolean;
  changedAt: number;
}

/** The player's repositories on GitHub, most recently changed first. */
export async function ownRepos(): Promise<OwnRepo[]> {
  const github = tryService('github');
  const login = currentAccount('github')?.username;
  if (!github || !login) return [];
  const prefix = `gh_${login}_`.toLowerCase();
  const volumes = (await vfs.volumes()).filter((v) => v.toLowerCase().startsWith(prefix));
  const repos = await Promise.all(
    volumes.map(async (volume) => {
      const repo = github.repo(`${login}/${volume.slice(prefix.length)}`);
      if (!repo) return null;
      const top = await vfs.list(repo.volume, '/').catch(() => []);
      return {
        fullName: repo.fullName,
        name: repo.fullName.split('/')[1],
        volume: repo.volume,
        branch: repo.defaultBranch,
        private: repo.private,
        changedAt: Math.max(0, ...top.map(({ mtime }) => mtime))
      };
    })
  );
  return repos.filter((repo) => repo !== null).sort((a, b) => b.changedAt - a.changedAt);
}

/** 'https://github.com/vercel/next.js/tree/canary/examples/blog' to its repository and folder. */
export function readRepoUrl(input: string): { fullName: string; folder: string } | null {
  const [, owner, name, folder = ''] =
    /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/tree\/[^/]+(\/.+?))?\/?(?:[?#].*)?$/i.exec(
      input.trim()
    ) ?? [];
  return owner && name ? { fullName: `${owner}/${name}`, folder } : null;
}

const PICTURE = /\.(png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|mp3|mp4|webm|pdf)$/i;
const MOST_PICTURES = 60;
const PICTURE_BYTES = 1_500_000;

const bytesOf = (base64: string): Uint8Array => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

/** The mirror's archive has only text. Pictures and fonts come one by one, as far as GitHub lets us. */
async function copyPictures(fullName: string, folder: string, volume: string): Promise<void> {
  const answer = await mirror.raw(`https://api.github.com/repos/${fullName}/git/trees/HEAD?recursive=1`);
  if (answer?.status !== 200) return;
  const { tree = [] } = JSON.parse(answer.body) as { tree?: { path: string; type: string; size?: number }[] };
  const inside = folder ? `${folder.slice(1)}/` : '';
  const wanted = tree
    .filter(({ path, type, size = 0 }) => type === 'blob' && size < PICTURE_BYTES && PICTURE.test(path))
    .filter(({ path }) => path.startsWith(inside))
    .slice(0, MOST_PICTURES);
  await Promise.all(
    wanted.map(async ({ path }) => {
      const url = `https://raw.githubusercontent.com/${fullName}/HEAD/${path.split('/').map(encodeURIComponent).join('/')}`;
      const file = await mirror.raw(url, { base64: true });
      if (file?.status === 200 && file.encoding === 'base64' && !file.truncated)
        await vfs.write(volume, `/${path}`, bytesOf(file.body));
    })
  );
}

/** Copies a public repository of the real GitHub. */
export async function importPublic(url: string): Promise<Source> {
  const place = readRepoUrl(url);
  if (!place)
    throw new Error('Enter the URL of a GitHub repository, like https://github.com/vercel/next.js.');
  const own = tryService('github')?.repo(place.fullName);
  if (own && !own.private)
    return {
      volume: own.volume,
      root: place.folder || '/',
      name: own.fullName.split('/')[1],
      repo: { fullName: own.fullName, branch: own.defaultBranch }
    };
  const files = await mirror.githubTree(place.fullName, 600);
  if (!files.length)
    throw new Error(
      `We could not read ${place.fullName}. It may be private, empty or too large, or GitHub cannot be reached right now.`
    );
  const inside = files.filter(({ path }) => `/${path}`.startsWith(`${place.folder}/`));
  if (!inside.length) throw new Error(`There is no folder "${place.folder.slice(1)}" in ${place.fullName}.`);
  const volume = fresh();
  await Promise.all(files.map(({ path, content }) => vfs.write(volume, `/${path}`, content)));
  await copyPictures(place.fullName, place.folder, volume).catch(() => undefined);
  return {
    volume,
    root: place.folder || '/',
    name: (place.folder.split('/').pop() || place.fullName.split('/')[1]).toLowerCase(),
    from: `github.com/${place.fullName}`
  };
}

export async function importTemplate(template: Template, name: string): Promise<Source> {
  const volume = fresh();
  await Promise.all(Object.entries(template.files).map(([path, text]) => vfs.write(volume, path, text)));
  return { volume, root: '/', name, from: `Template: ${template.name}` };
}

/** Files chosen on the phone. A folder around everything is not part of the site. */
export async function importFiles(files: PickedFile[]): Promise<Source> {
  if (!files.length) throw new Error('No files were chosen.');
  const tops = new Set(files.map(({ relativePath }) => relativePath.split('/')[0]));
  const nested = files.every(({ relativePath }) => relativePath.includes('/'));
  const wrap = tops.size === 1 && nested ? [...tops][0] : '';
  const volume = fresh();
  for (const file of files)
    await vfs.write(
      volume,
      `/${wrap ? file.relativePath.slice(wrap.length + 1) : file.relativePath}`,
      await vfs.read(file.volume, file.path)
    );
  const folder = files[0].path.split('/').slice(0, -files[0].relativePath.split('/').length).pop();
  return { volume, root: '/', name: (wrap || folder || 'my-site').replace(/\.zip$/i, '') };
}

/** Replaces the code of a project that was uploaded before. */
export async function replaceFiles(volume: string, files: PickedFile[]): Promise<void> {
  const next = await importFiles(files);
  const old = (await vfs.tree(volume, '/')).filter(({ type }) => type === 'file');
  const kept = new Set<string>();
  for (const { path, type } of await vfs.tree(next.volume, '/')) {
    if (type !== 'file') continue;
    kept.add(path);
    await vfs.write(volume, path, await vfs.read(next.volume, path));
  }
  for (const { path } of old) if (!kept.has(path)) await vfs.rm(volume, path);
  await vfs.removeVolume(next.volume);
}

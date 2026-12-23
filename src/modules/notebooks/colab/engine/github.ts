import { mirror } from '@/mirror';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { NotebookDocument, keepDocument, openDocument } from './document';
import { newCell, parseNotebook, serializeNotebook } from './nbformat';
import type { NotebookFile } from './nbformat';

/** Notebooks on GitHub: real repositories through the mirror, and the player's own from this world. */

export interface GitHubPlace {
  owner: string;
  repo?: string;
  ref?: string;
  path?: string;
}

/** 'https://github.com/a/b/blob/main/c.ipynb', 'a/b' or 'a'. */
export function parseGitHub(text: string): GitHubPlace | null {
  const clean = text
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?(github\.com|colab\.research\.google\.com\/github)\//i, '');
  const raw = /^(?:https?:\/\/)?raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/i.exec(
    text.trim()
  );
  if (raw) return { owner: raw[1], repo: raw[2], ref: raw[3], path: decodeURIComponent(raw[4]) };
  const match =
    /^([\w.-]+)(?:\/([\w.-]+?)(?:\.git)?(?:\/(?:blob|tree)\/([^/]+)(?:\/(.+?))?)?)?\/?(?:[?#].*)?$/.exec(
      clean
    );
  if (!match) return null;
  return {
    owner: match[1],
    repo: match[2],
    ref: match[3],
    path: match[4] && decodeURIComponent(match[4])
  };
}

export class GitHubError extends Error {}

async function api<T>(path: string): Promise<T> {
  const answer = await mirror.raw(`https://api.github.com/${path}`);
  if (!answer) throw new GitHubError('GitHub could not be reached. Check the connection and try again.');
  if (answer.status === 404) throw new GitHubError('Could not find it on GitHub. It may be private.');
  if (answer.status === 403 || answer.status === 429)
    throw new GitHubError('GitHub has rate limited these requests. Try again in a while.');
  if (answer.status >= 400) throw new GitHubError(`GitHub answered with error ${answer.status}.`);
  try {
    return JSON.parse(answer.body) as T;
  } catch {
    throw new GitHubError('GitHub answered with something unexpected.');
  }
}

export async function listRepos(owner: string): Promise<string[]> {
  const repos = await api<{ name: string }[]>(
    `users/${encodeURIComponent(owner)}/repos?per_page=100&sort=pushed`
  );
  return repos.map(({ name }) => name);
}

export async function listNotebooks(
  owner: string,
  repo: string,
  ref?: string
): Promise<{ ref: string; paths: string[] }> {
  const own = tryService('github')?.repo(`${owner}/${repo}`);
  if (own) {
    const files = await vfs.tree(own.volume, '/');
    return {
      ref: ref ?? own.defaultBranch,
      paths: files.filter((file) => isNotebook(file.path)).map((file) => file.path.slice(1))
    };
  }
  const name = `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  try {
    const branch = ref ?? (await api<{ default_branch: string }>(`repos/${name}`)).default_branch;
    const { tree } = await api<{ tree: { path: string; type: string }[] }>(
      `repos/${name}/git/trees/${encodeURIComponent(branch)}?recursive=1`
    );
    return {
      ref: branch,
      paths: tree.filter(({ type, path }) => type === 'blob' && isNotebook(path)).map(({ path }) => path)
    };
  } catch (error) {
    // The API has a small hourly limit; the archive of the repository does not, but it leaves out large files.
    const files = ref ? [] : await mirror.githubTree(`${owner}/${repo}`, 600);
    const paths = files.map(({ path }) => path).filter(isNotebook);
    if (!paths.length) throw error;
    return { ref: 'HEAD', paths };
  }
}
/** The branches of one of the player's own repositories, the one everybody sees first. */
export async function branchesOf(fullName: string): Promise<string[]> {
  const repo = tryService('github')?.repo(fullName);
  if (!repo) return [];
  const root = '/.git/refs/heads/';
  const refs = await vfs.tree(repo.volume, root).catch(() => []);
  const names = refs.filter(({ type }) => type === 'file').map(({ path }) => path.slice(root.length));
  return [repo.defaultBranch, ...names.filter((name) => name !== repo.defaultBranch)];
}

const BADGE = 'https://colab.research.google.com/assets/colab-badge.svg';

/** A commit with the notebook as it is now. Returns the address of the file. */
export async function saveToGitHub(
  file: NotebookFile,
  to: { fullName: string; branch: string; path: string; message: string; link: boolean }
): Promise<{ ok: true; url: string; key: string } | { ok: false; error: string }> {
  const commit = tryService('github')?.commit;
  if (!commit) return { ok: false, error: 'GitHub could not be reached.' };
  const path = to.path.trim().replace(/^\/+/, '');
  if (!/\.ipynb$/i.test(path)) return { ok: false, error: 'The file path has to end in .ipynb.' };
  const place = `${to.fullName}/blob/${to.branch}/${encodeURI(path)}`;
  const cells = file.cells.filter(({ id }) => id !== 'view-in-github');
  const badge = {
    ...newCell(
      'markdown',
      `<a href="https://colab.research.google.com/github/${place}" target="_parent"><img src="${BADGE}" alt="Open In Colab"/></a>`
    ),
    id: 'view-in-github',
    metadata: { colab_type: 'text' }
  };
  const done = await commit({
    fullName: to.fullName,
    branch: to.branch,
    message: to.message.trim() || 'Created using Colab',
    files: [{ path, data: serializeNotebook({ ...file, cells: to.link ? [badge, ...cells] : cells }) }]
  });
  return done.ok
    ? { ok: true, url: `https://github.com/${place}`, key: `github:${to.fullName}/${to.branch}/${path}` }
    : done;
}

const isNotebook = (path: string): boolean => path.endsWith('.ipynb') && !path.startsWith('/.git/');

export async function openFromGitHub(rest: string): Promise<NotebookDocument> {
  const key = `github:${rest}`;
  const ready = openDocument(key);
  if (ready) return ready;
  const [owner, repo, ref, ...parts] = rest.split('/');
  const path = parts.join('/');
  const own = tryService('github')?.repo(`${owner}/${repo}`);
  let text: string;
  if (own) text = await vfs.readText(own.volume, `/${path}`);
  else {
    const url = `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${path.split('/').map(encodeURIComponent).join('/')}`;
    const answer = await mirror.raw(url);
    if (!answer) throw new GitHubError('GitHub could not be reached. Check the connection and try again.');
    if (answer.status !== 200) throw new GitHubError('Could not find this notebook on GitHub.');
    text = answer.body;
  }
  return keepDocument(
    new NotebookDocument(key, path.split('/').at(-1) ?? path, parseNotebook(text), text, null)
  );
}

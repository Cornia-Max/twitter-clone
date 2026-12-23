import type { HubCommit, HubDiscussion, HubFile, HubRefs, HubRepo, RepoType } from '@/contracts/hub';

/** What a request to huggingface.co is about. */
export type HubRoute =
  | { kind: 'whoami' }
  | { kind: 'validate' }
  | { kind: 'create' }
  | { kind: 'telemetry' }
  | { kind: 'list'; type: RepoType; author: string | null; search: string }
  | { kind: 'info' | 'refs' | 'commits'; type: RepoType; id: string }
  | { kind: 'tree' | 'resolve' | 'paths'; type: RepoType; id: string; path: string }
  | { kind: 'branch' | 'tag'; type: RepoType; id: string; name: string }
  | { kind: 'settings'; type: RepoType; id: string }
  /** `num` 0: all of them. `action`: 'comment', 'status', 'merge', 'title'. */
  | { kind: 'discussions'; type: RepoType; id: string; num: number; action?: string }
  | { kind: 'delete' | 'move' }
  | { kind: 'other'; type?: RepoType; id?: string };

const typeOf = (plural: string): RepoType => plural.slice(0, -1) as RepoType;

export function routeOf(url: string): HubRoute {
  const { pathname, searchParams } = new URL(url);
  const parts = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts[0] === 'api') {
    if (parts[1] === 'whoami-v2') return { kind: 'whoami' };
    if (parts[1] === 'validate-yaml') return { kind: 'validate' };
    if (parts[1] === 'telemetry' || parts[1] === 'event') return { kind: 'telemetry' };
    if (parts[1] === 'repos' && /^(create|delete|move)$/.test(parts[2] ?? ''))
      return { kind: parts[2] as 'create' | 'delete' | 'move' };
    if (!/^(models|datasets|spaces)$/.test(parts[1] ?? '')) return { kind: 'other' };
    const type = typeOf(parts[1]);
    if (!parts[2])
      return {
        kind: 'list',
        type,
        author: searchParams.get('author'),
        search: searchParams.get('search') ?? ''
      };
    // Old repos have no owner in their name: /api/models/gpt2/tree/main
    const words =
      /^(revision|tree|refs|commits|paths-info|resolve|preupload|commit|settings|branch|tag|discussions)$/;
    const long = !!parts[3] && !words.test(parts[3]);
    const id = parts.slice(2, long ? 4 : 3).join('/');
    const [what, first, ...rest] = parts.slice(long ? 4 : 3);
    if (!what || what === 'revision') return { kind: 'info', type, id };
    if (what === 'refs' || what === 'commits') return { kind: what, type, id };
    if (what === 'tree') return { kind: 'tree', type, id, path: rest.join('/') };
    if (what === 'paths-info') return { kind: 'paths', type, id, path: '' };
    if (what === 'resolve') return { kind: 'resolve', type, id, path: rest.join('/') };
    if ((what === 'branch' || what === 'tag') && first)
      return { kind: what, type, id, name: [first, ...rest].join('/') };
    if (what === 'settings') return { kind: 'settings', type, id };
    if (what === 'discussions')
      return { kind: 'discussions', type, id, num: Number(first) || 0, action: rest[0] };
    return { kind: 'other', type, id };
  }
  const prefixed = /^(datasets|spaces)$/.test(parts[0] ?? '');
  const type = prefixed ? typeOf(parts[0]) : 'model';
  const rest = parts.slice(prefixed ? 1 : 0);
  const at = rest.findIndex((part, i) => i > 0 && i < 3 && /^(resolve|raw)$/.test(part));
  if (at < 0) return { kind: 'other' };
  return { kind: 'resolve', type, id: rest.slice(0, at).join('/'), path: rest.slice(at + 2).join('/') };
}

/** The commit, branch or pull request ('refs/pr/3') a request is about. */
export function revisionOf(url: string): string {
  const parts = new URL(url).pathname.split('/').filter(Boolean);
  const at = parts.findIndex(
    (part, i) => i > 0 && /^(revision|tree|resolve|raw|paths-info|commits)$/.test(part)
  );
  return decodeURIComponent((at > 0 && parts[at + 1]) || 'main');
}

const iso = (ms: number): string => new Date(ms).toISOString();

/** Stable stand-ins for the hashes git would have. */
export function digest(text: string, length: 40 | 64): string {
  let out = '';
  for (let round = 0; out.length < length; round++) {
    let hash = 0x811c9dc5 ^ round;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
    hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d) >>> 0;
    out += ((hash ^ (hash >>> 13)) >>> 0).toString(16).padStart(8, '0');
  }
  return out.slice(0, length);
}

export const commitOf = (repo: HubRepo): string =>
  repo.head ?? digest(`${repo.type}/${repo.id}@${repo.updatedAt}`, 40);
export const blobOf = (repo: HubRepo, file: HubFile): string =>
  digest(`${repo.type}/${repo.id}/${file.path}#${file.size}@${repo.updatedAt}`, file.lfs ? 64 : 40);

const BIG = 10 * 1024 * 1024;
export const isLfs = (file: HubFile): boolean => !!file.lfs || file.size > BIG;

const entry = (repo: HubRepo, file: HubFile): object => ({
  type: 'file',
  oid: blobOf(repo, { ...file, lfs: false }),
  size: file.size,
  ...(isLfs(file) && {
    lfs: { oid: blobOf(repo, { ...file, lfs: true }), size: file.size, pointerSize: 135 }
  }),
  path: file.path
});

/** One directory of a repo, or everything below it. */
export function treeOf(repo: HubRepo, dir: string, recursive: boolean): object[] | null {
  const base = dir ? `${dir.replace(/\/$/, '')}/` : '';
  const inside = repo.files.filter(({ path }) => path.startsWith(base));
  if (dir && !inside.length) return null;
  const folders = new Set<string>();
  const files: object[] = [];
  for (const file of inside) {
    const steps = file.path.slice(base.length).split('/');
    for (let i = 1; i < (recursive ? steps.length : Math.min(2, steps.length)); i++)
      folders.add(base + steps.slice(0, i).join('/'));
    if (recursive || steps.length === 1) files.push(entry(repo, file));
  }
  return [
    ...[...folders].map((path) => ({
      type: 'directory',
      oid: digest(`${repo.id}/${path}`, 40),
      size: 0,
      path
    })),
    ...files
  ];
}

export const pathsOf = (repo: HubRepo, paths: string[]): object[] =>
  paths.flatMap((path) => {
    const file = repo.files.find((f) => f.path === path.replace(/\/$/, ''));
    if (file) return [entry(repo, file)];
    return repo.files.some((f) => f.path.startsWith(`${path.replace(/\/$/, '')}/`))
      ? [{ type: 'directory', oid: digest(`${repo.id}/${path}`, 40), size: 0, path }]
      : [];
  });

export const infoOf = (repo: HubRepo): object => ({
  _id: digest(repo.id, 40).slice(0, 24),
  id: repo.id,
  ...(repo.type === 'model' && { modelId: repo.id }),
  author: repo.owner,
  sha: commitOf(repo),
  lastModified: iso(repo.updatedAt),
  createdAt: iso(repo.createdAt),
  private: repo.private,
  gated: repo.gated ? 'manual' : false,
  disabled: false,
  downloads: repo.downloads,
  likes: repo.likes,
  tags: repo.tags,
  ...(repo.pipeline && { pipeline_tag: repo.pipeline }),
  ...(repo.library && { library_name: repo.library }),
  cardData: repo.license ? { license: repo.license } : {},
  siblings: repo.files.map(({ path }) => ({ rfilename: path })),
  usedStorage: repo.files.reduce((sum, { size }) => sum + size, 0)
});

export const refsOf = (repo: HubRepo, refs?: HubRefs | null): object => ({
  tags: (refs?.tags ?? []).map(({ name, sha }) => ({ name, ref: `refs/tags/${name}`, targetCommit: sha })),
  branches: (refs?.branches ?? [{ name: 'main', sha: commitOf(repo) }]).map(({ name, sha }) => ({
    name,
    ref: `refs/heads/${name}`,
    targetCommit: sha
  })),
  pullRequests: (refs?.pulls ?? []).map(({ name, sha }) => ({ name, ref: name, targetCommit: sha })),
  converts: []
});

export const commitsOf = (repo: HubRepo, list: HubCommit[]): object[] =>
  (list.length
    ? list
    : [{ sha: commitOf(repo), title: 'initial commit', at: repo.updatedAt, author: repo.owner, body: '' }]
  ).map(({ sha, title, body = '', at, author }) => ({
    id: sha,
    title,
    message: body,
    date: iso(at),
    authors: [{ user: author }]
  }));

const headOf = ({
  num,
  title,
  author,
  status,
  isPullRequest,
  createdAt,
  type,
  repoId
}: HubDiscussion): object => ({
  num,
  title,
  author: { name: author },
  status,
  isPullRequest,
  createdAt: iso(createdAt),
  repo: { type, name: repoId }
});
export const discussionsOf = (list: HubDiscussion[]): object => ({
  discussions: list.map(headOf),
  start: 0,
  count: list.length,
  numClosedDiscussions: list.filter(({ status }) => status !== 'open').length
});
export const discussionOf = (one: HubDiscussion): object => ({
  ...headOf(one),
  events: one.comments.map(({ author, text, at }, i) => ({
    id: digest(`${one.repoId}#${one.num}/${i}`, 40).slice(0, 24),
    type: 'comment',
    author: { name: author },
    createdAt: iso(at),
    data: { edited: false, hidden: false, latest: { raw: text, html: '' } }
  })),
  filesWithConflicts: false,
  changes: { base: 'refs/heads/main' },
  diff: ''
});

import { cameOut } from '@/world/buzz';
import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { vfs } from '@/kernel/vfs';
import { mirror } from '@/mirror';
import { record } from '@/world/journal';
import { restrictionOf } from '@/world/accounts';
import { forgetStore, gitStore } from '../../git/store';
import { commitTree, inTurn, publishFiles, withChanges } from '../../git/write';
import { GITIGNORE, licenseText } from '../data/templates';
import { getApi } from '../data/client';
import { me, signature, SERVICE } from './account';
import { runs } from './actions/runs';
import { scanHistory } from './commits';
import { launch, newGrowth, stop, totalAt } from './growth';
import { forgetProtection } from './protection';
import { fullNameOf, findRepo, github, keyOf, patchRepo, threads } from './state';
import type { FileInput } from '../../git/write';
import type { Me } from './account';
import type { Label, Outcome, Person, RepoKey, RepoRecord, RepoRole } from './types';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** A repository of the player went public, or a public one changed. */
    'github.published': { key: RepoKey; first: boolean };
  }
}

export const DEFAULT_LABELS: Label[] = [
  { name: 'bug', color: 'd73a4a', description: "Something isn't working" },
  { name: 'documentation', color: '0075ca', description: 'Improvements or additions to documentation' },
  { name: 'duplicate', color: 'cfd3d7', description: 'This issue or pull request already exists' },
  { name: 'enhancement', color: 'a2eeef', description: 'New feature or request' },
  { name: 'good first issue', color: '7057ff', description: 'Good for newcomers' },
  { name: 'help wanted', color: '008672', description: 'Extra attention is needed' },
  { name: 'invalid', color: 'e4e669', description: "This doesn't seem right" },
  { name: 'question', color: 'd876e3', description: 'Further information is requested' },
  { name: 'wontfix', color: 'ffffff', description: 'This will not be worked on' }
];

/** GitHub turns everything else into dashes instead of refusing it. */
export const repoSlug = (name: string): string =>
  name
    .trim()
    .replace(/[^\w.-]+/g, '-')
    .slice(0, 100);

export function repoNameProblem(owner: string, name: string): string | null {
  const slug = repoSlug(name);
  if (!slug) return 'New repository name must not be blank';
  if (/^\.{1,2}$|\.git$|\.wiki$/.test(slug)) return `The repository name ${slug} is reserved.`;
  const known = github.get().repos[keyOf(`${owner}/${slug}`)];
  return known ? `The repository ${slug} already exists on this account.` : null;
}

export const canSee = (repo: RepoRecord, account = me()): boolean =>
  !repo.private || (!!account && repo.accountId === account.id);
export const isMine = (repo: RepoRecord | undefined, account = me()): boolean =>
  !!repo && !!account && repo.accountId === account.id;
/** What an account may do there, the player's or somebody else's. */
export function rightsIn(repo: RepoRecord, login: string): RepoRole | null {
  const who = login.toLowerCase();
  if (repo.owner.toLowerCase() === who) return 'admin';
  const member = repo.collaborators?.find((one) => one.login.toLowerCase() === who);
  return member?.role ?? (repo.private ? null : 'read');
}
export const myRepos = (account = me()): RepoRecord[] =>
  account
    ? Object.values(github.get().repos)
        .filter((repo) => repo.accountId === account.id)
        .sort((a, b) => b.pushedAt - a.pushedAt)
    : [];

const blank = (input: { owner: string; name: string; accountId?: string; at: number }): RepoRecord => ({
  key: keyOf(`${input.owner}/${input.name}`),
  owner: input.owner,
  name: input.name,
  volume: `gh_${input.owner}_${input.name}`,
  accountId: input.accountId,
  description: '',
  homepage: '',
  topics: [],
  private: false,
  archived: false,
  hasIssues: true,
  defaultBranch: 'main',
  pushes: {},
  createdAt: input.at,
  pushedAt: input.at,
  growth: newGrowth(`${input.owner}/${input.name}`),
  stargazers: [],
  forkedBy: [],
  labels: DEFAULT_LABELS,
  releases: [],
  nextNumber: 1,
  merges: { merge: true, squash: true, rebase: true, deleteBranch: false }
});

/** A name that was deleted and is used again starts from nothing. */
async function freshVolume(volume: string): Promise<void> {
  forgetStore(volume);
  if ((await vfs.list(volume, '/').catch(() => [])).length) await vfs.removeVolume(volume);
}

function writer(): Outcome<{ account: Me }> {
  const account = me();
  if (!account) return { ok: false, error: 'You need to be signed in.' };
  const limit = restrictionOf(SERVICE);
  return limit ? { ok: false, error: limit.reason } : { ok: true, account };
}

export async function createRepo(input: {
  name: string;
  description?: string;
  private?: boolean;
  readme?: boolean;
  gitignore?: string;
  license?: string;
  at?: number;
}): Promise<Outcome<{ repo: RepoRecord }>> {
  const who = writer();
  if (!who.ok) return who;
  const { account } = who;
  const name = repoSlug(input.name);
  const problem = repoNameProblem(account.username, name);
  if (problem) return { ok: false, error: problem };
  const at = input.at ?? clock.now();
  const repo: RepoRecord = {
    ...blank({ owner: account.username, name, accountId: account.id, at }),
    description: input.description?.trim() ?? '',
    private: !!input.private
  };
  await freshVolume(repo.volume);
  const files: FileInput[] = [];
  if (input.readme)
    files.push({ path: 'README.md', data: `# ${name}\n${repo.description ? `${repo.description}\n` : ''}` });
  if (input.gitignore) files.push({ path: '.gitignore', data: GITIGNORE[input.gitignore] ?? '' });
  if (input.license)
    files.push({
      path: 'LICENSE',
      data: await licenseText(input.license, account.displayName, new Date(at).getUTCFullYear())
    });
  github.set((s) => void (s.repos[repo.key] = repo));
  if (files.length)
    await inTurn(repo.volume, async () => {
      const store = gitStore(repo.volume);
      const sha = await commitTree(store, {
        files: await withChanges(store, new Map(), files),
        parents: [],
        author: signature(account, at),
        message: 'Initial commit'
      });
      await store.setRef('refs/heads/main', sha);
      await publishFiles(repo.volume, sha);
    });
  await vfs.write(repo.volume, '/.git/HEAD', 'ref: refs/heads/main\n');
  record({
    text: `Created the ${repo.private ? 'private' : 'public'} repository ${fullNameOf(repo)} on GitHub`,
    public: !repo.private,
    weight: 0.15,
    at,
    mine: true
  });
  if (!repo.private) startPublic(repo.key, files.length > 0);
  return { ok: true, repo: github.get().repos[repo.key] };
}

/** An empty public repository of somebody else in this world. Nobody sees it before `keepRepo`. */
export async function draftRepoOf(owner: string, name: string, description: string): Promise<RepoRecord> {
  const at = clock.now();
  const repo: RepoRecord = { ...blank({ owner, name, at }), description, publicSince: at };
  await freshVolume(repo.volume);
  await vfs.write(repo.volume, '/.git/HEAD', `ref: refs/heads/${repo.defaultBranch}\n`);
  return repo;
}
export const keepRepo = (repo: RepoRecord): void => github.set((s) => void (s.repos[repo.key] = repo));

/** A public repository of an organisation the player runs, put online by the people who work there. */
export async function openRepoOf(
  person: Person,
  input: { name: string; description: string; readme: string; license?: string }
): Promise<RepoRecord> {
  const at = clock.now();
  const repo = await draftRepoOf(person.login, input.name, input.description);
  const files: FileInput[] = [{ path: 'README.md', data: input.readme }];
  if (input.license)
    files.push({
      path: 'LICENSE',
      data: await licenseText(input.license, person.login, new Date(at).getUTCFullYear())
    });
  await inTurn(repo.volume, async () => {
    const store = gitStore(repo.volume);
    const sha = await commitTree(store, {
      files: await withChanges(store, new Map(), files),
      parents: [],
      author: {
        name: person.login,
        email: `${person.login}@users.noreply.github.com`,
        at: Math.floor(at / 1000),
        zone: '+0000'
      },
      message: 'Initial commit'
    });
    await store.setRef(`refs/heads/${repo.defaultBranch}`, sha);
    await publishFiles(repo.volume, sha);
  });
  keepRepo(repo);
  return repo;
}

const hasFiles = async ({ volume, defaultBranch }: RepoRecord): Promise<boolean> =>
  !!(await gitStore(volume).ref(`refs/heads/${defaultBranch}`));

/** Anybody can find it from now on. */
export function startPublic(key: RepoKey, full: boolean): void {
  const repo = github.get().repos[key];
  if (!repo || repo.private || !full || repo.publicSince) return;
  const now = clock.now();
  patchRepo(key, (r) => {
    r.publicSince = now;
    // Until somebody has judged it, only what crawls every new repository comes by.
    r.growth = launch(r.growth, { craft: 0, interest: 0, reputation: 1 }, now);
  });
  bus.emit('github.published', { key, first: true });
}

export function setVisibility(key: RepoKey, isPrivate: boolean): void {
  const repo = github.get().repos[key];
  if (!repo || repo.private === isPrivate) return;
  const now = clock.now();
  patchRepo(key, (r) => {
    r.private = isPrivate;
    if (isPrivate) {
      // Stars and watchers are lost for good, as GitHub warns.
      r.growth = { ...stop(r.growth, now), stars: { waves: [], tails: [] } };
      r.stargazers = [];
      delete r.publicSince;
    }
  });
  if (!isPrivate) {
    void hasFiles(repo).then((full) => startPublic(key, full));
    void scanHistory(key);
  }
}

export function setArchived(key: RepoKey, archived: boolean): void {
  patchRepo(key, (r) => {
    r.archived = archived;
    if (archived) r.growth = stop(r.growth, clock.now());
  });
}

export async function renameRepo(key: RepoKey, name: string): Promise<Outcome<{ repo: RepoRecord }>> {
  const repo = github.get().repos[key];
  if (!repo) return { ok: false, error: 'This repository does not exist.' };
  const slug = repoSlug(name);
  if (slug === repo.name) return { ok: true, repo };
  const problem = repoNameProblem(repo.owner, slug);
  if (problem && keyOf(`${repo.owner}/${slug}`) !== key) return { ok: false, error: problem };
  const next = keyOf(`${repo.owner}/${slug}`);
  github.set((s) => {
    const moved = { ...s.repos[key], name: slug, key: next };
    delete s.repos[key];
    s.repos[next] = moved;
    if (next !== key) {
      s.moved[key] = next;
      delete s.moved[next];
      for (const [from, to] of Object.entries(s.moved)) if (to === key) s.moved[from] = next;
    }
  });
  if (next !== key)
    threads.set((s) => {
      for (const thread of Object.values(s.byId))
        if (thread.repo === key) {
          delete s.byId[thread.id];
          s.byId[`${next}#${thread.num}`] = { ...thread, repo: next, id: `${next}#${thread.num}` };
        }
    });
  return { ok: true, repo: github.get().repos[next] };
}

export async function deleteRepo(key: RepoKey): Promise<void> {
  const repo = github.get().repos[key];
  if (!repo) return;
  github.set((s) => {
    delete s.repos[key];
    for (const [from, to] of Object.entries(s.moved)) if (to === key) delete s.moved[from];
    s.recent = s.recent.filter((name) => keyOf(name) !== key);
  });
  threads.set((s) => {
    for (const thread of Object.values(s.byId)) if (thread.repo === key) delete s.byId[thread.id];
  });
  runs.set((s) => void (s.list = s.list.filter((run) => run.repo !== key)));
  await inTurn(repo.volume, () => vfs.removeVolume(repo.volume));
  forgetStore(repo.volume);
  forgetProtection(repo.volume);
  record({ text: `Deleted the repository ${fullNameOf(repo)} from GitHub`, weight: 0.3, mine: true });
}

/** A copy under the player's name: of a repository of this world with its history, or of a real one as it is today. */
export async function forkRepo(
  fullName: string,
  input: { name?: string; description?: string } = {}
): Promise<Outcome<{ repo: RepoRecord }>> {
  const who = writer();
  if (!who.ok) return who;
  const { account } = who;
  const source = findRepo(fullName);
  if (source && isMine(source, account)) return { ok: false, error: 'You cannot fork your own repository.' };
  const name = repoSlug(input.name ?? fullName.split('/')[1]);
  const problem = repoNameProblem(account.username, name);
  if (problem) return { ok: false, error: problem };
  const at = clock.now();
  const repo: RepoRecord = {
    ...blank({ owner: account.username, name, accountId: account.id, at }),
    parent: source ? fullNameOf(source) : fullName,
    hasIssues: false,
    publicSince: at
  };
  await freshVolume(repo.volume);
  const store = gitStore(repo.volume);
  if (source) {
    for (const { path, type } of await vfs.tree(source.volume, '/'))
      if (type === 'file' && !path.startsWith('/.git/releases'))
        await vfs.write(repo.volume, path, await vfs.read(source.volume, path));
    Object.assign(repo, { description: source.description, defaultBranch: source.defaultBranch });
  } else {
    const [info, files] = await Promise.all([mirror.githubRepo(fullName), mirror.githubTree(fullName, 600)]);
    if (!files.length)
      return { ok: false, error: 'GitHub could not be reached, so there is nothing to copy yet. Try again.' };
    const latest = await getApi<
      { sha: string; commit: { message: string; author: { name: string; date: string } } }[]
    >(`/repos/${fullName}/commits?per_page=30`);
    const last = latest.data?.[0]?.commit;
    const owner = fullName.split('/')[0];
    const author = {
      name: last?.author.name ?? owner,
      email: `${owner}@users.noreply.github.com`,
      at: Math.floor((Date.parse(last?.author.date ?? '') || at) / 1000),
      zone: '+0000'
    };
    Object.assign(repo, {
      description: info?.description ?? '',
      defaultBranch: info?.defaultBranch ?? 'main',
      parent: info?.fullName ?? fullName
    });
    const sha = await commitTree(store, {
      files: await withChanges(
        store,
        new Map(),
        files.map(({ path, content }) => ({ path, data: content }))
      ),
      parents: [],
      author,
      message: last?.message ?? `Import of github.com/${fullName}`
    });
    await store.setRef(`refs/heads/${repo.defaultBranch}`, sha);
    await vfs.write(repo.volume, '/.git/HEAD', `ref: refs/heads/${repo.defaultBranch}\n`);
    await publishFiles(repo.volume, sha);
  }
  if (input.description !== undefined) repo.description = input.description.trim();
  github.set((s) => void (s.repos[repo.key] = repo));
  return { ok: true, repo: github.get().repos[repo.key] };
}

/* ------------------------------------------------------- stars ----------------------------------------------------- */

export const toggleStar = (fullName: string): void =>
  github.set((s) => {
    const known = Object.keys(s.stars).find((name) => keyOf(name) === keyOf(fullName));
    if (known) delete s.stars[known];
    else s.stars[fullName] = clock.now();
  });
export const hasStarred = (fullName: string, stars = github.get().stars): boolean =>
  Object.keys(stars).some((name) => keyOf(name) === keyOf(fullName));

/** Somebody with a face starred it; the total comes from the growth formula, which gets one more. */
export function receiveStar(key: RepoKey, person: Person, at = clock.now()): boolean {
  const repo = github.get().repos[key];
  if (!repo || repo.private || repo.stargazers.some((s) => s.person.login === person.login)) return false;
  patchRepo(key, (r) => {
    r.growth.stars.waves.push({ at: at - 1, amount: 1, tau: 1e-3 });
    r.stargazers = [{ person, at }, ...r.stargazers].slice(0, 200);
  });
  return true;
}

export const receiveFork = (key: RepoKey, person: Person, at = clock.now()): void =>
  patchRepo(key, (r) => {
    if (r.forkedBy.some((fork) => fork.person.login === person.login)) return;
    r.growth.forks.waves.push({ at: at - 1, amount: 1, tau: 1e-3 });
    r.forkedBy.unshift({ person, at });
  });

/** Some of those who star a project follow whoever makes it. */
export const followersNow = (repos: RepoRecord[], now = clock.now()): number =>
  Math.floor(repos.reduce((sum, { growth }) => sum + totalAt(growth, 'stars', now), 0) * 0.045);

/* ------------------------------------------------------ releases --------------------------------------------------- */

export async function saveRelease(
  key: RepoKey,
  input: {
    id?: string;
    tag: string;
    target: string;
    title: string;
    notes: string;
    prerelease: boolean;
    draft: boolean;
    assets: { name: string; data: Uint8Array }[];
  }
): Promise<Outcome<{ tag: string }>> {
  const repo = github.get().repos[key];
  if (!repo) return { ok: false, error: 'This repository does not exist.' };
  const tag = input.tag.trim();
  if (!tag || /[\s~^:?*[\\]|\.\.|^[-/.]|[/.]$/.test(tag))
    return { ok: false, error: 'tag name is not well-formed' };
  if (repo.releases.some((release) => release.tag === tag && release.id !== input.id))
    return { ok: false, error: `tag name has already been taken by another release` };
  const store = gitStore(repo.volume);
  const id = input.id ?? newId('rel');
  if (!input.draft && !(await store.ref(`refs/tags/${tag}`))) {
    const sha = await store.resolve(input.target);
    if (!sha) return { ok: false, error: 'Repository is empty.' };
    await store.setRef(`refs/tags/${tag}`, sha);
  }
  for (const { name, data } of input.assets)
    await vfs.write(repo.volume, `/.git/releases/${id}/${name}`, data);
  const known = repo.releases.find((release) => release.id === id);
  patchRepo(key, (r) => {
    const old = r.releases.find((release) => release.id === id);
    const added = input.assets.map(({ name, data }) => ({ name, size: data.length }));
    const release = {
      id,
      tag,
      target: input.target,
      title: input.title.trim() || tag,
      notes: input.notes,
      prerelease: input.prerelease,
      draft: input.draft,
      at: old && !old.draft ? old.at : clock.now(),
      assets: [
        ...(old?.assets.filter(({ name }) => !added.some((asset) => asset.name === name)) ?? []),
        ...added
      ],
      ...(old?.reactions && { reactions: old.reactions })
    };
    r.releases = [release, ...r.releases.filter((other) => other.id !== id)].sort((a, b) => b.at - a.at);
  });
  if (!input.draft && !repo.private) {
    bus.emit('github.published', { key, first: false });
    // A corrected word in the notes brings nobody back.
    if (!known || known.draft) cameOut('github.release', `${key}@${id}`);
  }
  return { ok: true, tag };
}

export async function deleteRelease(key: RepoKey, id: string): Promise<void> {
  const repo = github.get().repos[key];
  if (!repo) return;
  await vfs.rm(repo.volume, `/.git/releases/${id}`).catch(() => undefined);
  patchRepo(key, (r) => void (r.releases = r.releases.filter((release) => release.id !== id)));
}

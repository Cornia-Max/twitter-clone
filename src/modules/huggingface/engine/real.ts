import { bus } from '@/kernel/bus';
import { clock, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { basename, normalizePath, vfs } from '@/kernel/vfs';
import { layOver } from '@/mirror/layers';
import { record } from '@/world/journal';
import { findOrg, orgActor } from '@/world/orgs';
import { getHubText, getReal, peekReal } from '../data/client';
import { apiOf } from '../data/api';
import { LICENSES } from '../data/facets';
import { cardProblems, readCard } from './card';
import { changeAt, changed, changeIn, changeOf, fileOf, isTaken, lensFor, nameNow } from './changes';
import { isLfs, isText } from './inspect';
import { asPerson, domainOf, me, namespaces, owns } from './me';
import { filePathProblem, nounOf, repoNameProblem } from './names';
import { commits, hub, keyOf, pathOf, repos, tell, typeOf } from './state';
import { fingerprint } from './tokens';
import type { MirrorApi, RawResponse } from '@/contracts/mirror';
import type { HubRepo, RepoType } from '@/contracts/hub';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Change, Eyes, OrgChange } from './changes';
import type { RepoInfo, TreeEntry } from '../data/api';
import type { Commit, CommitChange, Person, RepoFile, RepoKey } from './types';
import type { CommitInput, Outcome } from './repos';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Hugging Face brings a deleted repository back for its owner. */
    'huggingface.bringback': { key: RepoKey };
  }
}

const no = (error: string): { ok: false; error: string } => ({ ok: false, error });
const LICENCES = LICENSES.map(({ id }) => id);

/** The real repository as it is, with the sizes of its files. */
export async function realOne(
  type: RepoType,
  id: string
): Promise<{ info: RepoInfo; files: RepoFile[] } | null> {
  const [info, tree] = await Promise.all([
    getReal<RepoInfo>(apiOf(type, id)),
    getReal<TreeEntry[]>(`${apiOf(type, id)}/tree/main?recursive=true`)
  ]);
  if (!info.data) return null;
  return {
    info: info.data,
    files: (tree.data ?? []).flatMap((entry) =>
      entry.type === 'file'
        ? [
            {
              path: entry.path,
              size: entry.lfs?.size ?? entry.size,
              sha: entry.oid ?? '',
              ...((entry.lfs ?? entry.xetHash) && { lfs: true })
            }
          ]
        : []
    )
  };
}

/** One of the real Hub, as opposed to one that was made in this world. */
export const isReal = (key: RepoKey): boolean => !repos.get().byKey[key];

/** Keys are in small letters, names are not: how each was written when somebody last looked at it. */
const written = new Map<RepoKey, string>();
const spelled = (key: RepoKey): string => written.get(key) ?? key.slice(key.indexOf(':') + 1);

/** Changes a real repository in this world. From then on everybody sees it like that. */
export function change(key: RepoKey, recipe: (change: Change) => void): void {
  const type = typeOf(key);
  const info = peekReal<RepoInfo>(apiOf(type, spelled(key)));
  const now = clock.now();
  changed.set((s) => {
    const entry = (s.repos[key] ??= {
      key,
      id: info?.id ?? spelled(key),
      at: now,
      volume: `repo_${newId('hf').slice(3)}`
    });
    if (info) {
      entry.id = info.id;
      entry.seen = {
        likes: info.likes ?? 0,
        downloads: info.downloads ?? 0,
        createdAt: info.createdAt,
        lastModified: info.lastModified,
        pipeline_tag: info.pipeline_tag
      };
    }
    entry.at = now;
    recipe(entry);
  });
}

/** The key of the real repo behind the name it has here now. */
export function realKey(type: RepoType, id: string): RepoKey {
  const known = changeOf(type, id);
  if (known) return known.key;
  const key = keyOf(type, id);
  if (id !== id.toLowerCase()) written.set(key, id);
  return key;
}
export const realName = (key: RepoKey): string => {
  const known = changeAt(key);
  return known ? nameNow(known) : (peekReal<RepoInfo>(apiOf(typeOf(key), spelled(key)))?.id ?? spelled(key));
};

/** Where an upload to a real repo goes, once it is known to be there. */
export async function realTarget(
  type: RepoType,
  id: string
): Promise<{ key: RepoKey; id: string; owner: string } | null> {
  const key = realKey(type, id);
  if (changeAt(key)?.deletedAt || !(await getReal(apiOf(type, changeAt(key)?.id ?? id))).data) return null;
  const name = realName(key);
  return { key, id: name, owner: name.split('/')[0] };
}

/** A commit to a real repo by an account that may write there. It is true in this world only. */
export async function pushReal(
  real: NonNullable<Awaited<ReturnType<typeof realTarget>>>,
  account: ReturnType<typeof me>,
  input: Omit<CommitInput, 'author'>
): Promise<{ ok: true; commit: string } | { ok: false; error: string }> {
  if (!owns(real.owner, account))
    return no(
      `403 Forbidden: Forbidden: pass \`create_pr=1\` as a query parameter to create a Pull Request.\nCannot access content at: https://huggingface.co${pathOf(typeOf(real.key), real.id)}/commit/main.\nMake sure your token has the correct permissions.`
    );
  const done = await commitReal(real.key, { ...input, author: asPerson(account) });
  return done.ok
    ? { ok: true, commit: `https://huggingface.co${pathOf(typeOf(real.key), real.id)}/commit/${done.sha}` }
    : done;
}
export async function uploadReal(
  real: NonNullable<Awaited<ReturnType<typeof realTarget>>>,
  account: ReturnType<typeof me>,
  input: { volume: string; dir: string; message: string; sizes?: Record<string, number>; artifactId?: Id }
): ReturnType<typeof pushReal> {
  const dir = normalizePath(input.dir);
  const stat = await vfs.stat(input.volume, dir);
  if (!stat) return no(`Provided path: '${input.dir}' is not a directory`);
  const found =
    stat.type === 'file' ? [stat] : (await vfs.tree(input.volume, dir)).filter(({ type }) => type === 'file');
  const add = found
    .map((file) => {
      const path =
        stat.type === 'file' ? basename(file.path) : file.path.slice(dir === '/' ? 1 : dir.length + 1);
      return { path, from: { volume: input.volume, path: file.path }, size: input.sizes?.[path] };
    })
    .filter(({ path }) => !/^(\.git|\.cache)\//.test(path));
  return pushReal(real, account, { title: input.message, add, artifactId: input.artifactId });
}

/** A text file of a real repo as it is here now. null: there is none. */
export const textNow = async (key: RepoKey, path: string): Promise<string | null> =>
  (
    await getHubText(
      `${pathOf(typeOf(key), realName(key))}/raw/main/${path.split('/').map(encodeURIComponent).join('/')}`
    )
  ).text;

/* ----------------------------------------------------- files ------------------------------------------------------ */

const chains = new Map<RepoKey, Promise<unknown>>();
const bytesOf = (text: string): number => new TextEncoder().encode(text).length;

/** One version of a text, at the address the history finds it under. The same place as for a repo of this world. */
async function keep(volume: string, text: string): Promise<string> {
  const address = fingerprint(`${text.length}:${text}`);
  if (!(await vfs.exists(`${volume}_history`, `/${address}`)))
    await vfs.write(`${volume}_history`, `/${address}`, text);
  return address;
}

/** The same as `commit` in repos.ts, for a repository whose files are on the real Hub. */
export function commitReal(
  key: RepoKey,
  input: CommitInput & { author: Person }
): Promise<Outcome<{ sha: string }>> {
  const next = (chains.get(key) ?? Promise.resolve()).catch(() => undefined).then(() => write(key, input));
  chains.set(key, next);
  return next;
}

async function write(
  key: RepoKey,
  input: CommitInput & { author: Person }
): Promise<Outcome<{ sha: string }>> {
  const type = typeOf(key);
  const real = await realOne(type, changeAt(key)?.id ?? spelled(key));
  if (!real) return no('The Hub cannot be reached right now. Nothing was changed.');
  if (changeAt(key)?.deletedAt) return no('404 Client Error: Repository Not Found');
  change(key, () => undefined);
  const now = changeAt(key)!;
  const files = new Map(real.files.map((file) => [file.path, file]));
  for (const [path, file] of Object.entries(now.files ?? {}))
    if (file) files.set(path, file);
    else files.delete(path);

  const sha =
    input.sha ??
    Array.from({ length: 5 }, () => chaos.int(0, 0xffffffff).toString(16).padStart(8, '0')).join('');
  const patch: Record<string, RepoFile | null> = {};
  const changes: CommitChange[] = [];
  let readme: string | null | undefined;
  for (const upload of input.add ?? []) {
    const problem = filePathProblem(upload.path);
    if (problem) return no(`${problem}: ${upload.path}`);
    const content = upload.content ?? (await vfs.raw(upload.from.volume, upload.from.path));
    const size = Math.max(typeof content === 'string' ? bytesOf(content) : content.length, upload.size ?? 0);
    const old = files.get(upload.path);
    const text =
      typeof content === 'string'
        ? content
        : isText(upload.path, size)
          ? new TextDecoder().decode(content)
          : undefined;
    if (upload.path === 'README.md' && text !== undefined) {
      const problems = cardProblems(text, type, LICENCES);
      if (problems.length) return no(`Invalid metadata in README.md.\n- ${problems.join('\n- ')}`);
      readme = text;
    }
    const before =
      old && text !== undefined && isText(upload.path, old.size) ? await textNow(key, upload.path) : null;
    if (before !== null && before === text) continue;
    await vfs.write(now.volume, `/${upload.path}`, content);
    patch[upload.path] = { path: upload.path, size, sha, ...(isLfs(upload.path, size) && { lfs: true }) };
    changes.push({
      path: upload.path,
      kind: old ? 'modified' : 'added',
      sizeBefore: old?.size ?? 0,
      sizeAfter: size,
      ...(before !== null && { before: await keep(now.volume, before) }),
      ...(text !== undefined && { after: await keep(now.volume, text) })
    });
  }
  for (const path of input.remove ?? [])
    for (const file of files.values()) {
      if (file.path !== path && !file.path.startsWith(`${path}/`)) continue;
      const before = isText(file.path, file.size) ? await textNow(key, file.path) : null;
      patch[file.path] = null;
      if (file.path === 'README.md') readme = null;
      changes.push({
        path: file.path,
        kind: 'deleted',
        sizeBefore: file.size,
        sizeAfter: 0,
        ...(before !== null && { before: await keep(now.volume, before) })
      });
    }
  if (input.rename) {
    const { from, to } = input.rename;
    const file = files.get(from);
    const problem = filePathProblem(to);
    if (!file) return no(`Entry not found: ${from}`);
    if (problem) return no(problem);
    if (files.has(to)) return no('A file with the same name already exists');
    const text = isText(from, file.size) ? await textNow(key, from) : null;
    if (text === null) return no('Only text files can be renamed here. Upload the file under its new name.');
    await vfs.write(now.volume, `/${to}`, text);
    patch[from] = null;
    patch[to] = { ...file, path: to, sha };
    changes.push({ path: to, from, kind: 'renamed', sizeBefore: file.size, sizeAfter: file.size });
  }
  if (!changes.length)
    return no('No files have been modified since last commit. Skipping to prevent empty commit.');
  const at = input.at ?? clock.now();
  const entry: Commit = {
    sha,
    at,
    title: input.title.trim().split('\n')[0].slice(0, 200) || 'Update files',
    body: input.body?.trim() || undefined,
    author: input.author,
    changes,
    pr: input.pr
  };
  commits.set((s) => void (s.byKey[key] ??= []).unshift(entry));
  change(key, (c) => {
    c.files = { ...c.files, ...patch };
    c.head = sha;
    c.updatedAt = at;
    if (typeof readme === 'string') c.readme = readme;
    else if (readme === null) c.readme = '';
  });
  // A text somebody of this world had laid over it is part of the file from here on.
  hub.set((s) => {
    for (const path of Object.keys(patch)) delete s.overlays[key]?.[path];
  });
  return { ok: true, sha };
}

/* ---------------------------------------------------- settings ---------------------------------------------------- */

export function hideReal(key: RepoKey, makePrivate: boolean): Outcome {
  change(key, (c) => {
    c.private = makePrivate;
    if (!makePrivate) delete c.private;
  });
  return { ok: true };
}
export const gateReal = (key: RepoKey, gated: false | 'auto' | 'manual'): void => {
  const was = peekReal<RepoInfo>(apiOf(typeOf(key), spelled(key)))?.gated || false;
  change(key, (c) => {
    if (was === gated) delete c.gated;
    else c.gated = gated;
  });
};
export const hushReal = (key: RepoKey, off: boolean): void =>
  change(key, (c) => {
    if (off) c.discussionsOff = true;
    else delete c.discussionsOff;
  });

/** Under a new name or another roof. Its old address leads there. */
export function moveReal(key: RepoKey, toId: string, allowed: string[] = namespaces()): Outcome {
  const type = typeOf(key);
  const [owner, name = ''] = toId.split('/');
  const problem = repoNameProblem(name);
  if (problem) return no(problem);
  if (!allowed.some((space) => space.toLowerCase() === owner.toLowerCase()))
    return no(`You don't have the rights to move a repo to "${owner}"`);
  if (changeOf(type, toId)?.key !== key && isTaken(type, toId))
    return no(`A ${nounOf(type)} with this name already exists`);
  change(key, (c) => {
    if (toId === c.id) delete c.name;
    else c.name = toId;
  });
  return { ok: true };
}

/** What the rest of the world is told about a real repo that something happened to. */
const asHubRepo = (key: RepoKey): HubRepo => {
  const type = typeOf(key);
  const { id, seen, name } = changeAt(key)!;
  return {
    id: name ?? id,
    type,
    owner: (name ?? id).split('/')[0],
    provenance: 'mirrored',
    private: false,
    gated: false,
    likes: seen?.likes ?? 0,
    downloads: seen?.downloads ?? 0,
    trendingScore: 0,
    tags: [],
    createdAt: 0,
    updatedAt: clock.now(),
    files: []
  };
};

export function deleteReal(key: RepoKey): void {
  change(key, (c) => void (c.deletedAt = clock.now()));
  bus.emit('hub.repo', { repo: asHubRepo(key), event: 'deleted' });
}

/** Only Hugging Face can do that, and it takes them a while. */
export function askBack(key: RepoKey): Outcome {
  const known = changeAt(key);
  if (!known?.deletedAt) return no('it is not deleted');
  if (known.askedBack) return no('Hugging Face has been asked already and has not answered yet');
  change(key, (c) => void (c.askedBack = clock.now()));
  schedule('huggingface.bringback', { key }, { in: chaos.int(12, 55) * MINUTE, key: `hf.back:${key}` });
  return { ok: true };
}
export function bringBack(key: RepoKey, at: Ms = clock.now()): void {
  const known = changeAt(key);
  if (!known?.deletedAt) return;
  change(key, (c) => {
    delete c.deletedAt;
    delete c.askedBack;
  });
  const id = nameNow(known);
  const url = `https://huggingface.co${pathOf(typeOf(key), id)}`;
  const org = findOrg(domainOf(id.split('/')[0]) ?? '');
  record({
    text: `Hugging Face restored ${id} at the request of its owner. ${url}`,
    who: org ? [orgActor(org).id] : [],
    public: true,
    weight: 0.3,
    at
  });
  tell({ title: 'Repository restored', text: id, path: pathOf(typeOf(key), id), at });
}

/** Everything is again as it is on the real Hub. */
export const undoAll = (key: RepoKey): void => changed.set((s) => void delete s.repos[key]);

export const changeOrg = (name: string, patch: OrgChange): void =>
  changed.set((s) => void (s.orgs[name.toLowerCase()] = { ...s.orgs[name.toLowerCase()], ...patch }));

/* ---------------------------------------------- for everybody who asks ---------------------------------------------- */

/** Whoever asks from outside the pages is a stranger. */
const stranger: Eyes = () => false;
const asJson = (status: number, value: unknown): RawResponse => ({
  status,
  contentType: 'application/json; charset=utf-8',
  body: JSON.stringify(value)
});
const HUB = /^https?:\/\/((www\.)?(huggingface|hf)\.co|datasets-server\.huggingface\.co)(\/|$)/;
const TYPE = { models: 'model', datasets: 'dataset', spaces: 'space' } as const;

const layer: { [K in keyof MirrorApi]?: (real: MirrorApi[K]) => MirrorApi[K] } = {
  raw: (real) => async (url, options) => {
    if (!HUB.test(url)) return real(url, options);
    const lens = lensFor(url, stranger);
    if (lens.here !== undefined) return asJson(200, lens.here);
    const own = fileOf(url);
    if (lens.ask === null) return asJson(404, { error: 'Repository not found' });
    if (own?.file === null) return { status: 404, contentType: 'text/plain', body: 'Entry not found' };
    const known = changeIn(url);
    if (known?.gated && /\/(raw|resolve)\//.test(url))
      return asJson(401, {
        error: `Access to ${typeOf(known.key)} ${nameNow(known)} is restricted. You must have access to it and be authenticated to access it. Please log in.`
      });
    if (own) {
      const bytes = await vfs.read(own.change.volume, `/${own.file.path}`);
      return options?.base64 && !isText(own.file.path, own.file.size)
        ? {
            status: 200,
            contentType: 'application/octet-stream',
            encoding: 'base64',
            body: btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
          }
        : { status: 200, contentType: 'text/plain; charset=utf-8', body: new TextDecoder().decode(bytes) };
    }
    const answer = await real(lens.ask, options);
    if (!answer || answer.status !== 200 || answer.encoding || !/json/.test(answer.contentType))
      return answer;
    try {
      const data = JSON.parse(answer.body) as unknown;
      const seen = lens.see(data);
      return seen === data ? answer : { ...answer, body: JSON.stringify(seen) };
    } catch {
      return answer;
    }
  },
  hfRepo: (real) => async (type, id) => {
    const known = changeOf(TYPE[type], id);
    if (!known) return real(type, id);
    if (known.deletedAt || known.private) return null;
    const found = await real(type, known.id);
    if (!found) return found;
    const meta = known.readme === undefined ? undefined : readCard(known.readme);
    return {
      ...found,
      id: nameNow(known),
      ...(known.gated !== undefined && { gated: !!known.gated }),
      ...(known.updatedAt && { updatedAt: known.updatedAt }),
      ...(meta && { license: meta.license }),
      siblings: [
        ...found.siblings.filter(({ path }) => known.files?.[path] === undefined),
        ...Object.values(known.files ?? {}).flatMap((file) =>
          file ? [{ path: file.path, size: file.size }] : []
        )
      ]
    };
  },
  hfReadme: (real) => async (type, id) => {
    const known = changeOf(TYPE[type], id);
    if (!known) return real(type, id);
    if (known.deletedAt || known.private) return null;
    return known.readme ?? real(type, known.id);
  },
  hfRows: (real) => async (id, limit) => {
    const known = changeOf('dataset', id);
    if (!known) return real(id, limit);
    return known.deletedAt || known.private ? null : real(known.id, limit);
  },
  hfList: (real) => async (type, params) =>
    (await real(type, params)).flatMap((item) => {
      const known = changeAt(keyOf(TYPE[type], item.id));
      if (!known) return [item];
      if (known.deletedAt || known.private) return [];
      return [
        {
          ...item,
          id: nameNow(known),
          ...(known.gated !== undefined && { gated: !!known.gated }),
          ...(known.updatedAt && { updatedAt: known.updatedAt })
        }
      ];
    }),
  hfOwner: (real) => async (name) => {
    const found = await real(name);
    const org = changed.get().orgs[name.toLowerCase()];
    return found && org
      ? {
          ...found,
          fullname: org.fullName ?? found.fullname,
          avatarUrl: org.avatarUrl ?? found.avatarUrl
        }
      : found;
  }
};

export const startReal = (): Unsubscribe[] => [
  layOver('huggingface', layer),
  onTask('huggingface.bringback', ({ key }, task) => bringBack(key, task.at))
];

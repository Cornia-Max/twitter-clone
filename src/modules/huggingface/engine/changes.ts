import { createSlice } from '@/kernel/slice';
import { parseYaml } from './yaml';
import { readCard, splitCard, tagsOf } from './card';
import { commits, findRepo, keyOf, threads, typeOf } from './state';
import type { Ms } from '@/contracts/common';
import type { RepoType } from '@/contracts/hub';
import type { ApiCommit, ApiDiscussionPage, Collection, Overview, RepoInfo, TreeEntry } from '../data/api';
import type { OrgRole, RepoFile, RepoKey, RepoRecord } from './types';

/*
 * What whoever runs a company changes at its real repositories. The real ones stay as they are: this lies over them, and
 * every page, list, search, program and person of this world sees them through it.
 */

export interface Change {
  /** The real one: 'dataset:anthropic/hh-rlhf'. Stays when it is renamed. */
  key: RepoKey;
  /** As it is written on the real Hub. */
  id: string;
  at: Ms;
  deletedAt?: Ms;
  /** Hugging Face was asked to bring it back. */
  askedBack?: Ms;
  private?: boolean;
  gated?: false | 'auto' | 'manual';
  /** Its name in this world. */
  name?: string;
  discussionsOff?: boolean;
  readme?: string;
  /** By path. null: taken out. */
  files?: Record<string, RepoFile | null>;
  /** Where the files are that are different here. */
  volume: string;
  head?: string;
  updatedAt?: Ms;
  /** The line of a list it was last seen as, for lists the real Hub leaves it out of. */
  seen?: {
    likes: number;
    downloads: number;
    createdAt?: string;
    lastModified?: string;
    pipeline_tag?: string;
  };
}

export interface Article {
  slug: string;
  owner: string;
  title: string;
  text: string;
  at: Ms;
  updatedAt?: Ms;
  imageUrl?: string;
}

export interface OrgChange {
  fullName?: string;
  bio?: string;
  avatarUrl?: string;
  website?: string;
  x?: string;
  github?: string;
  linkedin?: string;
  /** Repos on top of its page, by key. */
  pinned?: RepoKey[];
  /** Usernames. */
  joined?: { name: string; role: OrgRole; avatarUrl?: string }[];
  left?: string[];
  roles?: Record<string, OrgRole>;
}

export const changed = createSlice('huggingface_changed', () => ({
  repos: {} as Record<RepoKey, Change>,
  orgs: {} as Record<string, OrgChange>,
  /** By slug. null: a real one that was taken down. */
  collections: {} as Record<string, Collection | null>,
  /** Newest first. */
  articles: [] as Article[]
}));

/** Finds it under its real name and under the one it has here. */
export function changeOf(type: RepoType, id: string): Change | undefined {
  const { repos } = changed.get();
  const wanted = id.toLowerCase();
  return (
    Object.values(repos).find(
      ({ key, name }) => name !== undefined && typeOf(key) === type && name.toLowerCase() === wanted
    ) ?? repos[keyOf(type, id)]
  );
}
export const changeAt = (key: RepoKey): Change | undefined => changed.get().repos[key];
export const nameNow = (change: Change): string => change.name ?? change.id;
const ownerOf = (id: string): string => id.split('/')[0];

/** Whether something is different from the original, apart from having been looked at. */
export const differs = (change: Change | undefined): boolean =>
  !!change &&
  (change.deletedAt !== undefined ||
    change.private !== undefined ||
    change.gated !== undefined ||
    change.name !== undefined ||
    change.discussionsOff !== undefined ||
    change.files !== undefined);

/** The history pages, the diff and the disk know a record: this is one, as far as they look at it. */
export const asRecord = ({ key, volume }: Pick<Change, 'key' | 'volume'>): RepoRecord =>
  ({ key, volume }) as RepoRecord;

/* ------------------------------------------------ how the world sees it -------------------------------------------- */

/** May this visitor see what is private there? */
export type Eyes = (owner: string) => boolean;

/** What becomes of a question to the real Hub: asked under another name, not at all, or answered here. */
export interface Lens {
  /** null: there is no such thing in this world. */
  ask: string | null;
  see: <T>(data: T) => T;
  /** Exists only here. */
  here?: unknown;
}

const HOSTS = /^https?:\/\/(?:www\.)?(?:huggingface|hf)\.co(?=\/|$)/;
const VIEWER = 'https://datasets-server.huggingface.co/';
const asIs = <T>(data: T): T => data;

const hidden = (change: Change, eyes: Eyes): boolean =>
  change.deletedAt !== undefined || (!!change.private && !eyes(ownerOf(nameNow(change))));

const iso = (at: Ms): string => new Date(at).toISOString();
const inherent = (readme: string | undefined, type: RepoType): Set<string> => {
  const tags = new Set(tagsOf(type, readCard(readme), [], {}));
  tags.delete('region:us');
  return tags;
};

/** What a line of a list, a card in a collection and the page itself have in common. */
function patchLine<T extends object>(item: T, change: Change): T {
  const type = typeOf(change.key);
  const meta = change.readme === undefined ? undefined : readCard(change.readme);
  return {
    ...item,
    id: nameNow(change),
    ...(change.name && 'modelId' in item && { modelId: change.name }),
    ...(change.name && 'author' in item && { author: ownerOf(change.name) }),
    ...(change.private !== undefined && { private: change.private }),
    ...(change.gated !== undefined && { gated: change.gated }),
    ...(change.updatedAt && { lastModified: iso(change.updatedAt) }),
    ...(meta?.pipeline && type === 'model' && { pipeline_tag: meta.pipeline }),
    ...(meta &&
      type === 'space' && {
        ...(meta.title && { title: meta.title }),
        ...(meta.emoji && { emoji: meta.emoji }),
        ...(meta.colorFrom && { colorFrom: meta.colorFrom }),
        ...(meta.colorTo && { colorTo: meta.colorTo }),
        ...(meta.short && { shortDescription: meta.short })
      })
  };
}

function patchInfo(info: RepoInfo, change: Change): RepoInfo {
  const type = typeOf(change.key);
  const next = patchLine(info, change);
  if (change.head) next.sha = change.head;
  if (change.files && info.siblings) {
    const gone = new Set(Object.keys(change.files));
    next.siblings = [
      ...info.siblings.filter(({ rfilename }) => !gone.has(rfilename) || change.files![rfilename]),
      ...Object.values(change.files).flatMap((file) =>
        file && !info.siblings!.some(({ rfilename }) => rfilename === file.path)
          ? [{ rfilename: file.path, size: file.size }]
          : []
      )
    ];
  }
  if (change.readme !== undefined) {
    const { yaml } = splitCard(change.readme);
    const before = (info.cardData ?? {}) as Record<string, unknown>;
    const was = new Set(
      [
        before.license && `license:${String(before.license)}`,
        ...[before.tags, before.language].flat().map((tag) => tag && String(tag)),
        ...[before.datasets].flat().map((id) => id && `dataset:${String(id)}`),
        ...(info.tags ?? []).filter((tag) =>
          /^(license|base_model|task_categories|size_categories):/.test(tag)
        )
      ].filter((tag): tag is string => !!tag)
    );
    next.cardData = yaml === null ? {} : (parseYaml(yaml) as Record<string, unknown>);
    next.tags = [
      ...new Set([...(info.tags ?? []).filter((tag) => !was.has(tag)), ...inherent(change.readme, type)])
    ];
    const { library } = readCard(change.readme);
    if (library) next.library_name = library;
  }
  return next;
}

function patchTree(entries: TreeEntry[], change: Change, dir: string, deep: boolean): TreeEntry[] {
  if (!change.files) return entries;
  const prefix = dir ? `${dir}/` : '';
  const last = new Map(
    (commits.get().byKey[change.key] ?? []).map(({ sha, title, at }) => [
      sha,
      { id: sha, title, date: iso(at) }
    ])
  );
  const list = entries.filter(({ path }) => change.files![path] === undefined);
  for (const file of Object.values(change.files)) {
    if (!file?.path.startsWith(prefix)) continue;
    const rest = file.path.slice(prefix.length);
    const cut = rest.indexOf('/');
    if (cut < 0 || deep)
      list.push({
        type: 'file',
        path: file.path,
        size: file.size,
        oid: file.sha,
        ...(file.lfs && { lfs: { oid: file.sha, size: file.size } }),
        lastCommit: last.get(file.sha)
      });
    if (cut < 0) continue;
    const folder = prefix + rest.slice(0, cut);
    const known = list.findIndex(({ type, path }) => type === 'directory' && path === folder);
    const entry = { type: 'directory' as const, path: folder, size: 0, lastCommit: last.get(file.sha) };
    if (known < 0) list.push(entry);
    else list[known] = { ...list[known], lastCommit: entry.lastCommit ?? list[known].lastCommit };
  }
  return list.sort(
    (a, b) => Number(b.type === 'directory') - Number(a.type === 'directory') || a.path.localeCompare(b.path)
  );
}

const ownCommits = (change: Change): ApiCommit[] =>
  (commits.get().byKey[change.key] ?? []).map(({ sha, title, body, at, author }) => ({
    id: sha,
    title,
    message: body,
    date: iso(at),
    authors: [{ user: author.name, avatar: author.avatarUrl }]
  }));

/** Threads somebody of the house took in hand live on here, so the real list leaves them out. */
function patchThreads(page: ApiDiscussionPage, change: Change): ApiDiscussionPage {
  if (change.discussionsOff) return { ...page, discussions: [], count: 0, numClosedDiscussions: 0 };
  const own = new Set(
    Object.values(threads.get().byId)
      .filter(({ key, real }) => real && key === change.key)
      .map(({ num }) => num)
  );
  if (!own.size) return page;
  const taken = page.discussions.filter(({ num }) => own.has(num));
  const open = taken.filter(({ status }) => status === 'open').length;
  return {
    ...page,
    discussions: page.discussions.filter(({ num }) => !own.has(num)),
    ...(page.count !== undefined && { count: Math.max(0, page.count - open) }),
    ...(page.numClosedDiscussions !== undefined && {
      numClosedDiscussions: Math.max(0, page.numClosedDiscussions - (taken.length - open))
    })
  };
}

const KINDS: Record<string, RepoType> = { models: 'model', datasets: 'dataset', spaces: 'space' };
const isType = (value: unknown): value is RepoType =>
  value === 'model' || value === 'dataset' || value === 'space';

/** Any answer that names repositories: lists, trends, search, collections. */
function walk(data: unknown, eyes: Eyes, hint: RepoType | undefined, depth = 0): unknown {
  if (depth > 5 || !data || typeof data !== 'object') return data;
  if (Array.isArray(data)) {
    let same = true;
    const next = data.flatMap((item: unknown) => {
      const seen = lineIn(item, eyes, hint, depth);
      if (seen !== item) same = false;
      return seen === undefined ? [] : [seen];
    });
    return same ? data : next;
  }
  let next: Record<string, unknown> | undefined;
  for (const [name, value] of Object.entries(data)) {
    if (!value || typeof value !== 'object') continue;
    const seen = walk(value, eyes, KINDS[name] ?? hint, depth + 1);
    if (seen !== value) (next ??= { ...data })[name] = seen;
  }
  return next ?? data;
}
function lineIn(item: unknown, eyes: Eyes, hint: RepoType | undefined, depth: number): unknown {
  if (!item || typeof item !== 'object') return item;
  const { id, type, repoType, repoData } = item as Record<string, unknown>;
  if (repoData && typeof repoData === 'object') {
    const seen = lineIn(repoData, eyes, isType(repoType) ? repoType : hint, depth + 1);
    return seen === undefined ? undefined : seen === repoData ? item : { ...item, repoData: seen };
  }
  const kind = isType(type) ? type : isType(repoType) ? repoType : hint;
  if (typeof id === 'string' && id.includes('/') && kind) {
    const change = changeAt(keyOf(kind, id));
    if (!change) return item;
    return hidden(change, eyes) ? undefined : patchLine(item, change);
  }
  return walk(item, eyes, hint, depth + 1);
}

const ofOwner = (owner: string, type: RepoType): Change[] =>
  Object.values(changed.get().repos).filter(
    (change) => typeOf(change.key) === type && ownerOf(change.id).toLowerCase() === owner.toLowerCase()
  );

/** A list, and what it would not show under the name it has here. */
function patchList(data: unknown, type: RepoType, query: URLSearchParams, eyes: Eyes): unknown {
  const field = `${type}s`;
  const page = data as Record<string, unknown>;
  const list = walk(Array.isArray(data) ? data : page?.[field], eyes, type) as { id: string }[] | undefined;
  if (!Array.isArray(list)) return data;
  const author = query.get('author');
  const search = query.get('search')?.toLowerCase();
  const first = !Number(query.get('p'));
  const missing =
    first && search
      ? Object.values(changed.get().repos).filter((change) => {
          const { name } = change;
          return (
            name &&
            typeOf(change.key) === type &&
            !hidden(change, eyes) &&
            name.toLowerCase().includes(search) &&
            (!author || ownerOf(name).toLowerCase() === author.toLowerCase()) &&
            !list.some(({ id }) => id === name)
          );
        })
      : [];
  const all = [
    ...missing.map((change) => patchLine({ id: change.id, ...change.seen }, change)),
    // Under the old name it is not found any more.
    ...list.filter(({ id }) => {
      const change = search && changeOf(type, id);
      return !change || !change.name || change.name.toLowerCase().includes(search ?? '');
    })
  ];
  if (Array.isArray(data)) return all;
  const gone = author ? ofOwner(author, type).filter((change) => hidden(change, eyes)).length : 0;
  return {
    ...page,
    [field]: all,
    ...(typeof page.numTotalItems === 'number' &&
      !search && { numTotalItems: Math.max(0, page.numTotalItems - gone) })
  };
}

function patchOverview(data: Overview, owner: string, eyes: Eyes): Overview {
  const org = changed.get().orgs[owner.toLowerCase()];
  const less = (type: RepoType): number =>
    ofOwner(owner, type).filter((change) => hidden(change, eyes)).length;
  const count = (now: number | undefined, type: RepoType): number | undefined =>
    now === undefined ? undefined : Math.max(0, now - less(type));
  return {
    ...data,
    numModels: count(data.numModels, 'model'),
    numDatasets: count(data.numDatasets, 'dataset'),
    numSpaces: count(data.numSpaces, 'space'),
    ...(data.numUsers !== undefined && {
      numUsers: data.numUsers + (org?.joined?.length ?? 0) - (org?.left?.length ?? 0)
    }),
    ...(org?.fullName && { fullname: org.fullName }),
    ...(org?.bio !== undefined && { details: org.bio }),
    ...(org?.avatarUrl && { avatarUrl: org.avatarUrl })
  };
}

/** `path` as `getHub` takes it: below huggingface.co, or a full address. */
export function lensFor(path: string, eyes: Eyes): Lens {
  const state = changed.get();
  const through: Lens = { ask: path, see: asIs };
  const any = (record: object): boolean => Object.keys(record).length > 0;
  if (!any(state.repos) && !any(state.orgs) && !any(state.collections)) return through;

  if (path.startsWith(VIEWER)) {
    const url = new URL(path);
    const change = changeOf('dataset', url.searchParams.get('dataset') ?? '');
    if (!change) return through;
    if (hidden(change, eyes)) return { ask: null, see: asIs };
    url.searchParams.set('dataset', change.id);
    return { ask: change.name ? url.href : path, see: asIs };
  }
  const local = path.replace(HOSTS, '') || '/';
  if (!local.startsWith('/')) return through;
  const [pathname, search = ''] = local.split('?');
  const query = new URLSearchParams(search);
  const parts = pathname.split('/').filter(Boolean).map(decode);
  const front = local === path ? '' : path.slice(0, path.length - local.length);
  const see =
    (patch: (data: never) => unknown): Lens['see'] =>
    <T>(data: T) =>
      patch(data as never) as T;

  if (/^(models|datasets|spaces)-json$/.test(parts[0] ?? ''))
    return {
      ask: path,
      see: see((data) => patchList(data, KINDS[parts[0].slice(0, -5)], query, eyes))
    };
  if (parts[0] === 'api') {
    const [, what, one, two, action, , ...rest] = parts;
    if (KINDS[what]) {
      const type = KINDS[what];
      if (!one) return { ask: path, see: see((data) => patchList(data, type, query, eyes)) };
      const change = two ? changeOf(type, `${one}/${two}`) : undefined;
      if (!change) return through;
      if (hidden(change, eyes)) return { ask: null, see: asIs };
      const [owner, name] = change.id.split('/');
      const ask = `${front}/${['api', what, owner, name, ...parts.slice(4)].map(encodeURIComponent).join('/')}${search ? `?${search}` : ''}`;
      const patch =
        !action || action === 'revision'
          ? (data: RepoInfo) => patchInfo(data, change)
          : action === 'tree'
            ? (data: TreeEntry[]) =>
                Array.isArray(data)
                  ? patchTree(data, change, rest.join('/'), /^true$/i.test(query.get('recursive') ?? ''))
                  : data
            : action === 'commits'
              ? (data: ApiCommit[]) => (Array.isArray(data) ? [...ownCommits(change), ...data] : data)
              : action === 'discussions' && !parts[5]
                ? (data: ApiDiscussionPage) => (data?.discussions ? patchThreads(data, change) : data)
                : asIs;
      return { ask: change.name ? ask : path, see: see(patch as (data: never) => unknown) };
    }
    if ((what === 'organizations' || what === 'users') && one) {
      const org = state.orgs[one.toLowerCase()];
      if (two === 'overview')
        return { ask: path, see: see((data) => patchOverview(data as Overview, one, eyes)) };
      if (two === 'members' && org)
        return {
          ask: path,
          see: see((data) => {
            const list = data as { user: string }[];
            const out = new Set(org.left?.map((name) => name.toLowerCase()));
            return Array.isArray(list)
              ? [
                  ...(org.joined ?? []).map(({ name, avatarUrl }) => ({ user: name, avatarUrl })),
                  ...list.filter(({ user }) => !out.has(user.toLowerCase()))
                ]
              : list;
          })
        };
      return through;
    }
    if (what === 'collections') {
      if (one && two) {
        const own = state.collections[`${one}/${two}`];
        if (own === null) return { ask: null, see: asIs };
        if (own) return { ask: path, see: asIs, here: walk(own, eyes, undefined) };
      }
      const owner = query.get('owner')?.toLowerCase();
      return {
        ask: path,
        see: see((data) => {
          const seen = walk(data, eyes, undefined);
          if (!owner || !Array.isArray(seen)) return seen;
          return [
            ...Object.entries(state.collections)
              .filter(([slug, own]) => own && ownerOf(slug).toLowerCase() === owner)
              .map(([, own]) => walk(own, eyes, undefined)),
            ...(seen as Collection[]).filter(({ slug }) => state.collections[slug] === undefined)
          ];
        })
      };
    }
    return { ask: path, see: see((data) => walk(data, eyes, undefined)) };
  }

  // The pages themselves and their files.
  const prefixed = parts[0] === 'datasets' || parts[0] === 'spaces';
  const type = prefixed ? KINDS[parts[0]] : 'model';
  const [owner, name, ...tail] = parts.slice(prefixed ? 1 : 0);
  const change = name ? changeOf(type, `${owner}/${name}`) : undefined;
  if (!change) return through;
  if (hidden(change, eyes)) return { ask: null, see: asIs };
  if (!change.name) return through;
  const at = [...(prefixed ? [parts[0]] : []), ...change.id.split('/'), ...tail];
  return {
    ask: `${front}/${at.map(encodeURIComponent).join('/')}${search ? `?${search}` : ''}`,
    see: asIs
  };
}

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/** A file somebody asks for by its address, when it is not the one of the real repo any more. */
export function fileOf(path: string): { change: Change; file: RepoFile | null } | null {
  const parts = path.replace(HOSTS, '').split('?')[0].split('/').filter(Boolean).map(decode);
  const prefixed = parts[0] === 'datasets' || parts[0] === 'spaces';
  const [owner, name, how, rev, ...file] = parts.slice(prefixed ? 1 : 0);
  if (!/^(raw|resolve|blob)$/.test(how ?? '') || !/^(main|HEAD)$/.test(rev ?? '')) return null;
  const change = changeOf(prefixed ? KINDS[parts[0]] : 'model', `${owner}/${name}`);
  const found = change?.files?.[file.join('/')];
  return change && found !== undefined ? { change, file: found } : null;
}
/** The repository an address leads to: '/datasets/Anthropic/hh-rlhf/resolve/main/x.json'. */
export function changeIn(path: string): Change | undefined {
  const parts = path.replace(HOSTS, '').split('?')[0].split('/').filter(Boolean).map(decode);
  const prefixed = parts[0] === 'datasets' || parts[0] === 'spaces';
  const [owner, name] = parts.slice(prefixed ? 1 : 0);
  return name ? changeOf(prefixed ? KINDS[parts[0]] : 'model', `${owner}/${name}`) : undefined;
}

/** Nothing of this name here, neither made in this world nor left over from the real Hub. */
export const isTaken = (type: RepoType, id: string): boolean =>
  !!findRepo(type, id) ||
  Object.values(changed.get().repos).some(
    (c) => typeOf(c.key) === type && !c.deletedAt && nameNow(c).toLowerCase() === id.toLowerCase()
  );

import { mirror } from '@/mirror';
import { witnessed } from '@/world/hands';
import { getHub, peekReal } from '../data/client';
import { apiOf, time } from '../data/api';
import { canWrite, verify } from './tokens';
import { accountNamed, asPerson, LOCKED, lockOf, me, myOrgs, namespaces, owns } from './me';
import {
  createBranch,
  createTag,
  deleteBranch,
  deleteTag,
  historyOf,
  MAIN,
  onBranch,
  resolveRevision
} from './branches';
import { hashOf } from './pulls';
import { notYours, send, uploadFolder } from './push';
import {
  canSee,
  createRepo,
  deleteRepo,
  moveRepo,
  oldText,
  readFile,
  setGated,
  settled,
  setVisibility,
  toHubRepo
} from './repos';
import { adopt } from './adopt';
import { gradio } from './running';
import { lookUpAs } from './endpoints/kinds';
import { providersFor } from './endpoints/router';
import { serve } from './endpoints/runner';
import { serveBench } from './loading/work';
import { changeOf, differs } from './changes';
import { pushReal, realKey, realName, realTarget, uploadReal } from './real';
import { findRepo, hub, keyOf, liveRepos } from './state';
import { awaitAnswer, merge } from './community';
import { addEvent, asDiscussion, openThread, setStatus } from './threads';
import { threadsOf } from './dossier';
import type { HubDone, HubFile, HubRepo, HubRevision, HubService, RepoType } from '@/contracts/hub';
import type { RepoKey, RepoRecord, Thread } from './types';
import type { ApiDiscussionPage, RepoInfo, TreeEntry } from '../data/api';
import type { Eyes } from './changes';

/** A real repo in our words, file sizes included. */
async function realRepo(id: string, type: RepoType, account = me()): Promise<HubRepo | null> {
  const eyes: Eyes = (owner) => owns(owner, account);
  if (!/^[\w.-]+(\/[\w.-]+)?$/.test(id)) return null;
  const [info, tree] = await Promise.all([
    getHub<RepoInfo>(apiOf(type, id), false, eyes),
    getHub<TreeEntry[]>(`${apiOf(type, id)}/tree/main?recursive=true`, false, eyes)
  ]);
  const { data } = info;
  if (!data) {
    if (info.status !== 0) return null;
    // Unreachable: what the mirror still remembers.
    const known = await mirror.hfRepo(`${type}s`, id);
    if (!known) return null;
    return {
      ...known,
      type,
      owner: known.author,
      provenance: 'mirrored',
      license: known.tags.find((tag) => tag.startsWith('license:'))?.slice(8),
      files: known.siblings.map(({ path, size }) => ({ path, size: size ?? 0 }))
    };
  }
  const sizes = new Map(
    tree.data?.filter((entry) => entry.type === 'file').map((entry) => [entry.path, entry]) ?? []
  );
  const paths = new Set([...(data.siblings ?? []).map(({ rfilename }) => rfilename), ...sizes.keys()]);
  return {
    id: data.id,
    type,
    owner: data.author ?? data.id.split('/')[0],
    provenance: 'mirrored',
    private: !!changeOf(type, id)?.private,
    gated: !!data.gated,
    likes: (data.likes ?? 0) + (hub.get().likes[keyOf(type, data.id)] ? 1 : 0),
    downloads: data.downloads ?? 0,
    trendingScore: data.trendingScore ?? 0,
    tags: data.tags ?? [],
    pipeline: data.pipeline_tag,
    library: data.library_name,
    license: data.tags?.find((tag) => tag.startsWith('license:'))?.slice(8),
    createdAt: time(data.createdAt),
    updatedAt: time(data.lastModified),
    params: data.safetensors?.total ?? data.gguf?.total,
    files: [...paths].map((path) => ({
      path,
      size: sizes.get(path)?.size ?? 0,
      lfs: !!sizes.get(path)?.lfs
    })),
    likedByPlayer: !!hub.get().likes[keyOf(type, data.id)]
  };
}

/** Asked for access? The player's own repos never need it. */
export function accessOf(
  id: string,
  type: RepoType,
  gated: boolean,
  account = me()
): ReturnType<HubService['access']> {
  const repo = findRepo(type, id);
  if (repo ? !repo.gated || owns(repo.owner, account) : !gated || owns(id.split('/')[0], account))
    return 'granted';
  const asked = hub.get().gates.find(({ key, actorId }) => key === realKey(type, id) && !actorId);
  if (!asked || !account) return 'required';
  return asked.status === 'accepted' ? 'granted' : asked.status;
}

/** The repo at a branch, a tag or a commit, worked out backwards from what stands there today. */
export async function revisionOf(
  repo: RepoRecord,
  revision: string
): Promise<
  (Omit<HubRevision, 'files'> & { sizes: HubFile[]; volume: string; touched: Map<string, string> }) | null
> {
  const found = resolveRevision(repo, revision);
  const line = found && onBranch(repo, found.branch);
  const past = found ? historyOf(repo.key, found.branch) : [];
  const until = past.findIndex(({ sha }) => sha === found?.sha);
  if (!line || until < 0) return null;
  const files = new Map<string, HubFile>(
    line.files.map(({ path, size, lfs }) => [path, { path, size, lfs }])
  );
  const texts: Record<string, string> = {};
  for (const { changes } of past.slice(0, until))
    for (const { path, kind, from, before, sizeBefore } of [...changes].reverse()) {
      const now = files.get(path);
      if (kind === 'added' || kind === 'renamed') files.delete(path);
      if (kind === 'renamed' && from && now) {
        files.set(from, { ...now, path: from });
        texts[from] = texts[path] ?? (await readFile(line, path).catch(() => ''));
      }
      if (kind !== 'modified' && kind !== 'deleted') continue;
      if (before === undefined) files.set(path, { path, size: sizeBefore, lfs: now?.lfs, lost: true });
      else {
        texts[path] = await oldText(repo, before);
        files.set(path, { path, size: new TextEncoder().encode(texts[path]).length });
      }
    }
  const touched = new Map<string, string>();
  for (const { sha, changes } of past.slice(until).reverse())
    for (const { path } of changes) touched.set(path, sha);
  const { sha, title, author, at } = past[until];
  return {
    sha,
    title,
    author: author.name,
    at,
    sizes: [...files.values()],
    texts,
    touched,
    volume: line.volume
  };
}

/** Also under a name the repo had before. */
const threadsAt = (id: string, type: RepoType): Thread[] =>
  threadsOf(findRepo(type, id)?.key ?? realKey(type, id));
const NO_THREAD = { ok: false as const, error: '404 No discussion with this number exists in this world.' };

/** A repo this account may change, one of this world or a real one of a company the player runs. */
function ownKey(
  id: string,
  type: RepoType,
  account: ReturnType<typeof me>
): { key: RepoKey; repo?: RepoRecord } | { ok: false; error: string } {
  const repo = findRepo(type, id);
  if (repo && canSee(repo, account))
    return owns(repo.owner, account)
      ? { key: repo.key, repo }
      : { ok: false, error: `403 You don't have write access to ${repo.id}.` };
  const change = changeOf(type, id);
  if (!repo && id.includes('/') && !change?.deletedAt && owns(id.split('/')[0], account))
    return { key: realKey(type, id) };
  return { ok: false, error: '404 Repository not found' };
}
/** Branches and tags: only a repo of this world has a history of its own to hang them on. */
function ownRepo(id: string, type: RepoType, account: ReturnType<typeof me>): RepoRecord | HubNo {
  const mine = ownKey(id, type, account);
  if ('error' in mine) return mine;
  return (
    mine.repo ?? {
      ok: false,
      error: `400 ${realName(mine.key)} comes from the real Hugging Face: its branches and tags stay as they are there. A commit to main works.`
    }
  );
}
/** A thread by its number. One of the real Hub goes on here once whoever runs the place touches it. */
async function threadAt(
  id: string,
  type: RepoType,
  num: number,
  account: ReturnType<typeof me>
): Promise<Thread | null> {
  const known = threadsAt(id, type).find((entry) => entry.num === num);
  if (known) return known;
  const mine = ownKey(id, type, account);
  return 'error' in mine || mine.repo ? null : adopt(mine.key, num);
}
type HubNo = { ok: false; error: string };

function proposed(repo: RepoRecord, thread: Thread): HubRevision {
  const texts = Object.fromEntries((thread.patch ?? []).map(({ path, after }) => [path, after]));
  const files = new Map<string, HubFile>(
    repo.files.map(({ path, size, lfs }) => [path, { path, size, lfs }])
  );
  for (const [path, text] of Object.entries(texts))
    files.set(path, { path, size: new TextEncoder().encode(text).length });
  return {
    sha: hashOf(thread),
    title: thread.title,
    author: thread.author.name,
    at: thread.createdAt,
    files: [...files.values()],
    texts
  };
}

/** The Hub as one account sees it. `who` is asked at every call: signing out counts from that moment. */
const hubFor = (who: () => ReturnType<typeof me>): HubService => ({
  whoami: () => {
    const account = who();
    return (
      account && {
        username: account.username,
        orgs: [...new Set([...myOrgs(account).map(({ name }) => name), ...namespaces(account).slice(1)])]
      }
    );
  },
  verifyToken: (token) => {
    const found = verify(token);
    return found && { username: found.owner, role: found.role, name: found.name };
  },
  repo: async (id, type) => {
    const own = findRepo(type, id);
    if (own) {
      if (!canSee(own, who()) || own.disabled) return null;
      await settled(own.key);
      return toHubRepo(findRepo(type, id) ?? own);
    }
    return realRepo(id, type, who());
  },
  changed: (id, type) => {
    const change = changeOf(type, id);
    if (!differs(change) || !change) return null;
    return {
      gone:
        !!change.deletedAt ||
        (!!change.private && !owns(realName(change.key).split('/')[0], who())) ||
        undefined,
      original: change.id,
      volume: change.volume,
      own: Object.keys(change.files ?? {}),
      sha: change.head,
      closed: !!peekReal<RepoInfo>(apiOf(type, change.id))?.gated
    };
  },
  ask: async (path) => {
    const { data, status } = await getHub<unknown>(path, false, (owner) => owns(owner, who()));
    return { data, status };
  },
  repos: ({ owner, type, mine } = {}) =>
    liveRepos()
      .filter(
        (repo) =>
          canSee(repo, who()) &&
          (!owner || repo.owner.toLowerCase() === owner.toLowerCase()) &&
          (!type || repo.type === type) &&
          (!mine || owns(repo.owner, who()))
      )
      .map(toHubRepo),
  access: (id, type) => {
    const own = findRepo(type, id);
    // For real repos only the player's own requests are known here; the page itself knows whether a form is needed.
    return own || changeOf(type, id)?.gated || hub.get().gates.some(({ key }) => key === realKey(type, id))
      ? accessOf(id, type, true, who())
      : 'granted';
  },
  discussions: (id, type) => {
    const repo = findRepo(type, id);
    return repo && !canSee(repo, who()) ? [] : threadsAt(id, type).map(asDiscussion);
  },
  exposures: () => hub.get().exposures,
  createRepo: ({ id, type, private: isPrivate, license, sdk = 'gradio' }) => {
    const made = createRepo({
      id,
      type,
      private: isPrivate,
      license,
      as: who(),
      ...(type === 'space' && {
        space: { sdk, emoji: '🚀', colorFrom: 'blue', colorTo: 'indigo' }
      })
    });
    return made.ok ? { ok: true, repo: toHubRepo(made.repo) } : made;
  },
  uploadFolder: async (input) => {
    if (input.createPr && lockOf(who())) return { ok: false, error: LOCKED };
    const real =
      input.createPr || findRepo(input.type, input.repoId)
        ? null
        : await realTarget(input.type, input.repoId);
    return real ? uploadReal(real, who(), input) : uploadFolder({ ...input, as: who() });
  },
  commits: (id, type, revision) => {
    const repo = findRepo(type, id);
    return repo && canSee(repo, who())
      ? historyOf(repo.key, revision).map(({ sha, title, body, author, at, changes }) => ({
          sha,
          title,
          body,
          author: author.name,
          at,
          changes: changes.map(({ path, kind, from, sizeBefore, before }) => ({
            path,
            kind,
            from,
            sizeBefore,
            ...(before !== undefined && { before: () => oldText(repo, before) })
          }))
        }))
      : [];
  },
  at: async (id, type, revision) => {
    const repo = findRepo(type, id);
    if (!repo || !canSee(repo, who())) return null;
    const [, num] = /^refs\/pr\/(\d+)$/.exec(revision) ?? [];
    const thread = num && threadsOf(repo.key).find((entry) => entry.pull && entry.num === Number(num));
    // Merged or closed long ago: only the words are left of it.
    if (thread && !onBranch(repo, revision)) return proposed(repo, thread);
    const then = await revisionOf(repo, revision);
    if (!then) return null;
    const { sizes, sha, title, author, at, texts, volume } = then;
    return { sha, title, author, at, files: sizes, texts, volume };
  },
  commit: async (input) => {
    const { repoId, type, createPr } = input;
    if (createPr && lockOf(who())) return { ok: false, error: LOCKED };
    const repo = findRepo(type, repoId);
    // A real repo of a company the player runs takes commits too; they are true in this world only.
    const real = repo || createPr ? null : await realTarget(type, repoId);
    if (real) return pushReal(real, who(), input);
    if (repo ? !canSee(repo, who()) : !createPr) return { ok: false, error: '404 Repository not found' };
    if (repo && !createPr && !owns(repo.owner, who()))
      return { ok: false, error: `403 You don't have write access to ${repo.id}.` };
    return send({ ...input, author: asPerson(who()) });
  },
  refs: (id, type) => {
    const repo = findRepo(type, id);
    if (!repo || !canSee(repo, who())) return null;
    const lines = Object.entries(repo.branches ?? {}).map(([name, { head, updatedAt }]) => ({
      name,
      sha: head,
      at: updatedAt
    }));
    return {
      branches: [
        { name: MAIN, sha: repo.head, at: repo.updatedAt },
        ...lines.filter(({ name }) => !name.startsWith('refs/'))
      ],
      tags: Object.entries(repo.tags ?? {}).map(([name, tag]) => ({ name, ...tag })),
      pulls: lines.filter(({ name }) => name.startsWith('refs/pr/'))
    };
  },
  createBranch: async ({ repoId, type, name, from }) => {
    const mine = ownRepo(repoId, type, who());
    return 'error' in mine ? mine : createBranch(mine.key, name, from);
  },
  deleteBranch: async ({ repoId, type, name }) => {
    const mine = ownRepo(repoId, type, who());
    return 'error' in mine ? mine : deleteBranch(mine.key, name);
  },
  createTag: ({ repoId, type, name, revision, message }) => {
    const mine = ownRepo(repoId, type, who());
    return 'error' in mine ? mine : createTag(mine.key, name, { revision, message });
  },
  deleteTag: ({ repoId, type, name }) => {
    const mine = ownRepo(repoId, type, who());
    return 'error' in mine ? mine : deleteTag(mine.key, name);
  },
  updateRepo: ({ repoId, type, private: hidden, gated }) => {
    const mine = ownKey(repoId, type, who());
    if ('error' in mine) return mine;
    if (gated !== undefined) setGated(mine.key, gated);
    const now = mine.repo ? mine.repo.private : !!changeOf(type, repoId)?.private;
    return hidden === undefined || hidden === now ? { ok: true } : setVisibility(mine.key, hidden);
  },
  moveRepo: ({ from, to, type }) => {
    const mine = ownKey(from, type, who());
    if ('error' in mine) return mine;
    const moved = moveRepo(mine.key, to, who());
    return moved.ok ? { ok: true } : moved;
  },
  deleteRepo: ({ repoId, type }) => {
    const mine = ownKey(repoId, type, who());
    if ('error' in mine) return mine;
    deleteRepo(mine.key);
    return { ok: true };
  },
  openDiscussion: async ({ repoId, type, title, text }) => {
    const repo = findRepo(type, repoId);
    if (repo && !canSee(repo, who())) return { ok: false, error: '404 Repository not found' };
    if (lockOf(who())) return { ok: false, error: LOCKED };
    if (repo?.discussionsOff)
      return { ok: false, error: '403 Discussions are disabled for this repository.' };
    const taken = repo ? null : await getHub<ApiDiscussionPage>(`${apiOf(type, repoId)}/discussions`);
    const thread = openThread({
      key: repo?.key ?? keyOf(type, repoId),
      title,
      text,
      author: asPerson(who()),
      after: taken?.data?.discussions[0]?.num
    });
    awaitAnswer(thread.id);
    return { ok: true, num: thread.num };
  },
  comment: async ({ repoId, type, num, text }) => {
    const thread = await threadAt(repoId, type, num, who());
    if (!thread) return NO_THREAD;
    if (thread.locked) return { ok: false, error: '403 This discussion is locked.' };
    if (lockOf(who())) return { ok: false, error: LOCKED };
    addEvent(thread.id, { kind: 'comment', author: asPerson(who()), text });
    awaitAnswer(thread.id);
    return { ok: true };
  },
  settle: async ({ repoId, type, num, to, text }) => {
    const thread = await threadAt(repoId, type, num, who());
    if (!thread) return NO_THREAD;
    const by = asPerson(who());
    if (!owns(repoId.split('/')[0], who()) && (to === 'merged' || thread.author.name !== by.name))
      return { ok: false, error: `403 You don't have write access to ${repoId}.` };
    if (text?.trim()) addEvent(thread.id, { kind: 'comment', author: by, text: text.trim() });
    if (to !== 'merged') setStatus(thread.id, to, by);
    const problem = to === 'merged' ? await merge(thread.id, by) : null;
    return problem ? { ok: false, error: `409 ${problem}` } : { ok: true };
  }
});

const changedFiles = (paths: string[]): string =>
  paths.length > 4 ? `${paths.slice(0, 3).join(', ')} and ${paths.length - 3} more files` : paths.join(', ');

/** What a token opens. Everything goes on record at the disk it was done from: people are held to what really happened. */
function hubWith(token: string | null, volume?: string): HubService {
  const record = token ? verify(token) : null;
  const service = hubFor(() => (record && !verify(token!) ? null : record && accountNamed(record.owner)));
  const tell = (line: string): void => {
    if (volume !== undefined) witnessed(volume, line);
  };
  const refused = (): string | null =>
    !token || !verify(token)
      ? '401 Client Error: Unauthorized. Invalid username or password.'
      : canWrite(record!)
        ? null
        : '403 Forbidden: Forbidden: you must use a write token to upload to a repository..\nMake sure your token has the correct permissions.';
  const tellCommit = (
    { repoId, type, branch }: { repoId: string; type: RepoType; branch?: string },
    { commit: url, pull }: { commit: string; pull?: string }
  ): void => {
    const repo = findRepo(type, repoId);
    const where = `the ${repo?.private ? 'private' : 'public'} ${type} ${repo?.id ?? repoId} on Hugging Face as ${record?.owner}`;
    if (pull) return tell(`opened a pull request on ${where}: ${pull}`);
    const last = repo && historyOf(repo.key, branch)[0];
    const files = last?.changes.map(({ path, kind }) => (kind === 'deleted' ? `${path} (deleted)` : path));
    tell(
      `committed to ${branch && branch !== MAIN ? `the branch ${branch} of ` : ''}${where}: ${changedFiles(files ?? [])} (commit ${url.split('/').at(-1)?.slice(0, 7)}, "${last?.title ?? ''}")`
    );
  };
  function guarded<T>(work: () => T): T | { ok: false; error: string } {
    const no = refused();
    return no ? { ok: false, error: no } : work();
  }
  const allowed = (done: HubDone, what: string, at: { repoId: string; type: RepoType }): HubDone => {
    if (done.ok) tell(`${what} the ${at.type} ${at.repoId} on Hugging Face as ${record?.owner}`);
    return done;
  };
  return {
    ...service,
    createRepo: (input) => {
      const no = refused();
      if (no) return { ok: false, error: no };
      const made = service.createRepo(input);
      if (made.ok)
        tell(
          `created the ${input.private ? 'private' : 'public'} ${input.type} ${made.repo.id} on Hugging Face`
        );
      return made;
    },
    mayUpload: ({ repoId, type, createPr }) => {
      const repo = findRepo(type, repoId);
      return (
        refused() ??
        (createPr || !repo || owns(repo.owner, accountNamed(record!.owner)) ? null : notYours(repo.id, type))
      );
    },
    uploadFolder: async (input) => {
      const no = refused();
      if (no) return { ok: false, error: no };
      const done = await service.uploadFolder(input);
      if (done.ok) tellCommit(input, done);
      return done;
    },
    commit: async (input) => {
      const no = refused();
      if (no) return { ok: false, error: no };
      const done = await service.commit!(input);
      if (done.ok) tellCommit(input, done);
      return done;
    },
    createBranch: async (input) =>
      allowed(
        await guarded(() => service.createBranch!(input)),
        `created the branch ${input.name} of`,
        input
      ),
    deleteBranch: async (input) =>
      allowed(
        await guarded(() => service.deleteBranch!(input)),
        `deleted the branch ${input.name} of`,
        input
      ),
    createTag: (input) =>
      allowed(
        guarded(() => service.createTag!(input)),
        `created the tag ${input.name} of`,
        input
      ),
    deleteTag: (input) =>
      allowed(
        guarded(() => service.deleteTag!(input)),
        `deleted the tag ${input.name} of`,
        input
      ),
    updateRepo: (input) =>
      allowed(
        guarded(() => service.updateRepo!(input)),
        input.private === undefined
          ? 'changed the settings of'
          : `made ${input.private ? 'private' : 'public'}`,
        input
      ),
    moveRepo: (input) =>
      allowed(
        guarded(() => service.moveRepo!(input)),
        `renamed to ${input.to}`,
        {
          repoId: input.from,
          type: input.type
        }
      ),
    deleteRepo: (input) =>
      allowed(
        guarded(() => service.deleteRepo!(input)),
        'deleted',
        input
      ),
    openDiscussion: async (input) => {
      const opened = await guarded(() => service.openDiscussion!(input));
      if (opened.ok)
        tell(
          `opened discussion #${opened.num} "${input.title}" on the ${input.type} ${input.repoId} on Hugging Face as ${record?.owner}`
        );
      return opened;
    },
    comment: async (input) =>
      allowed(await guarded(() => service.comment!(input)), `wrote in discussion #${input.num} of`, input),
    settle: async (input) =>
      allowed(
        await guarded(() => service.settle!(input)),
        `${{ open: 'reopened', closed: 'closed', merged: 'merged' }[input.to]} #${input.num} of`,
        input
      )
  };
}

export const hubService: HubService = {
  ...hubFor(() => me()),
  gradio,
  serve: (name, payload, from) => serveBench(name, payload, from) ?? serve(name, payload, from),
  providers: async (id, username) => {
    const found = await lookUpAs(id, username);
    return found.ok && found.model.kind !== 'empty' ? providersFor(found.model) : null;
  },
  as: (token, from) => hubWith(token, from?.volume)
};

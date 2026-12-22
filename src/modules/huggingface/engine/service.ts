import { hash } from '@/kernel/rng';
import { mirror } from '@/mirror';
import { witnessed } from '@/world/hands';
import { getHub } from '../data/client';
import { apiOf, time } from '../data/api';
import { canWrite, verify } from './tokens';
import { accountNamed, asPerson, me, myOrgs, owns } from './me';
import { canSee, commit, createRepo, oldText, readFile, settled, toHubRepo, uploadFolder } from './repos';
import { gradio } from './running';
import { commits, findRepo, hub, keyOf, liveRepos, pathOf } from './state';
import { asDiscussion } from './threads';
import { threadsOf } from './dossier';
import type { HubRepo, HubService, RepoType } from '@/contracts/hub';
import type { RepoInfo, TreeEntry } from '../data/api';

/** A real repo in our words, file sizes included. */
async function realRepo(id: string, type: RepoType): Promise<HubRepo | null> {
  if (!/^[\w.-]+(\/[\w.-]+)?$/.test(id)) return null;
  const [info, tree] = await Promise.all([
    getHub<RepoInfo>(apiOf(type, id)),
    getHub<TreeEntry[]>(`${apiOf(type, id)}/tree/main?recursive=true`)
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
    private: false,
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
  if (repo ? !repo.gated || owns(repo.owner, account) : !gated) return 'granted';
  const asked = hub.get().gates.find(({ key, actorId }) => key === keyOf(type, id) && !actorId);
  if (!asked || !account) return 'required';
  return asked.status === 'accepted' ? 'granted' : asked.status;
}

/** The Hub as one account sees it. `who` is asked at every call: signing out counts from that moment. */
const hubFor = (who: () => ReturnType<typeof me>): HubService => ({
  whoami: () => {
    const account = who();
    return account && { username: account.username, orgs: myOrgs(account).map(({ name }) => name) };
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
    return realRepo(id, type);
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
    return own || hub.get().gates.some(({ key }) => key === keyOf(type, id))
      ? accessOf(id, type, true, who())
      : 'granted';
  },
  discussions: (id, type) => threadsOf(keyOf(type, id)).map(asDiscussion),
  exposures: () => hub.get().exposures,
  createRepo: ({ id, type, private: isPrivate, license }) => {
    const made = createRepo({
      id,
      type,
      private: isPrivate,
      license,
      as: who(),
      ...(type === 'space' && {
        space: { sdk: 'gradio' as const, emoji: '🚀', colorFrom: 'blue', colorTo: 'indigo' }
      })
    });
    return made.ok ? { ok: true, repo: toHubRepo(made.repo) } : made;
  },
  uploadFolder: (input) => uploadFolder({ ...input, as: who() }),
  commits: (id, type) => {
    const repo = findRepo(type, id);
    return repo && canSee(repo, who())
      ? (commits.get().byKey[repo.key] ?? []).map(({ sha, title, body, author, at, changes }) => ({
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
    const files = new Map(toHubRepo(repo).files.map((file) => [file.path, file]));
    const texts: Record<string, string> = {};
    const put = (path: string, text: string): void => {
      texts[path] = text;
      files.set(path, { path, size: new TextEncoder().encode(text).length });
    };
    const past = commits.get().byKey[repo.key] ?? [];
    const [, num] = /^refs\/pr\/(\d+)$/.exec(revision) ?? [];
    if (num) {
      const thread = threadsOf(repo.key).find((entry) => entry.pull && entry.num === Number(num));
      if (!thread?.patch) return null;
      for (const { path, after } of thread.patch) put(path, after);
      return {
        // The number has to be the same each time somebody asks.
        sha: Array.from({ length: 5 }, (_, i) =>
          hash(`${i}/${thread.id}/${thread.patch?.map(({ after }) => after).join()}`)
            .toString(16)
            .padStart(8, '0')
        ).join(''),
        title: thread.title,
        author: thread.author.name,
        at: thread.createdAt,
        files: [...files.values()],
        texts
      };
    }
    const until = /^[0-9a-f]{7,40}$/.test(revision)
      ? past.findIndex(({ sha }) => sha.startsWith(revision))
      : -1;
    if (until < 0) return null;
    // Backwards from today, one commit after the other.
    for (const { changes } of past.slice(0, until))
      for (const { path, kind, from, before, sizeBefore } of [...changes].reverse()) {
        const now = files.get(path);
        if (kind === 'added' || kind === 'renamed') files.delete(path);
        if (kind === 'renamed' && from && now) {
          files.set(from, { ...now, path: from });
          texts[from] = texts[path] ?? (await readFile(repo, path).catch(() => ''));
        }
        if (kind !== 'modified' && kind !== 'deleted') continue;
        if (before === undefined) files.set(path, { path, size: sizeBefore, lfs: now?.lfs });
        else put(path, await oldText(repo, before));
      }
    const { sha, title, author, at } = past[until];
    return { sha, title, author: author.name, at, files: [...files.values()], texts };
  },
  commit: async ({ repoId, type, title, body, add, remove, sha }) => {
    const repo = findRepo(type, repoId);
    if (!repo || !canSee(repo, who())) return { ok: false, error: '404 Repository not found' };
    if (!owns(repo.owner, who()))
      return { ok: false, error: `403 You don't have write access to ${repo.id}.` };
    const done = await commit(repo.key, { title, body, add, remove, sha, author: asPerson(who()) });
    return done.ok
      ? { ok: true, commit: `https://huggingface.co${pathOf(type, repo.id)}/commit/${done.sha}` }
      : done;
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
  const tellCommit = (repoId: string, type: RepoType, url: string): void => {
    const repo = findRepo(type, repoId);
    const last = repo && commits.get().byKey[repo.key]?.[0];
    const files = last?.changes.map(({ path, kind }) => (kind === 'deleted' ? `${path} (deleted)` : path));
    tell(
      `committed to the ${repo?.private ? 'private' : 'public'} ${type} ${repo?.id ?? repoId} on Hugging Face as ${record?.owner}: ${changedFiles(files ?? [])} (commit ${url.split('/').at(-1)?.slice(0, 7)}, "${last?.title ?? ''}")`
    );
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
    uploadFolder: async (input) => {
      const no = refused();
      if (no) return { ok: false, error: no };
      const done = await service.uploadFolder(input);
      if (done.ok) tellCommit(input.repoId, input.type, done.commit);
      return done;
    },
    commit: async (input) => {
      const no = refused();
      if (no) return { ok: false, error: no };
      const done = await service.commit!(input);
      if (done.ok) tellCommit(input.repoId, input.type, done.commit);
      return done;
    }
  };
}

export const hubService: HubService = {
  ...hubFor(() => me()),
  gradio,
  as: (token, from) => hubWith(token, from?.volume)
};

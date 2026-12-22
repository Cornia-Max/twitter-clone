import { mirror } from '@/mirror';
import { getHub } from '../data/client';
import { apiOf, time } from '../data/api';
import { verify } from './tokens';
import { me, myOrgs, owns } from './me';
import { canSee, createRepo, settled, toHubRepo, uploadFolder } from './repos';
import { findRepo, hub, keyOf, liveRepos } from './state';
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
export function accessOf(id: string, type: RepoType, gated: boolean): ReturnType<HubService['access']> {
  const repo = findRepo(type, id);
  if (repo ? !repo.gated || owns(repo.owner) : !gated) return 'granted';
  const asked = hub.get().gates.find(({ key, actorId }) => key === keyOf(type, id) && !actorId);
  if (!asked) return 'required';
  return asked.status === 'accepted' ? 'granted' : asked.status;
}

export const hubService: HubService = {
  whoami: () => {
    const account = me();
    return account && { username: account.username, orgs: myOrgs(account).map(({ name }) => name) };
  },
  verifyToken: (token) => {
    const found = verify(token);
    return found && { username: found.owner, role: found.role };
  },
  repo: async (id, type) => {
    const own = findRepo(type, id);
    if (own) {
      if (!canSee(own) || own.disabled) return null;
      await settled(own.key);
      return toHubRepo(findRepo(type, id) ?? own);
    }
    return realRepo(id, type);
  },
  repos: ({ owner, type, mine } = {}) =>
    liveRepos()
      .filter(
        (repo) =>
          canSee(repo) &&
          (!owner || repo.owner.toLowerCase() === owner.toLowerCase()) &&
          (!type || repo.type === type) &&
          (!mine || owns(repo.owner))
      )
      .map(toHubRepo),
  access: (id, type) => {
    const own = findRepo(type, id);
    // For real repos only the player's own requests are known here; the page itself knows whether a form is needed.
    return own || hub.get().gates.some(({ key }) => key === keyOf(type, id))
      ? accessOf(id, type, true)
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
      ...(type === 'space' && {
        space: { sdk: 'gradio' as const, emoji: '🚀', colorFrom: 'blue', colorTo: 'indigo' }
      })
    });
    return made.ok ? { ok: true, repo: toHubRepo(made.repo) } : made;
  },
  uploadFolder
};

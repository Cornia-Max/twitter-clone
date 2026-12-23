import { createSlice } from '@/kernel/slice';
import { WEEK, clock } from '@/kernel/clock';
import type { Id, Ms } from '@/contracts/common';
import type { HubExposure, RepoType } from '@/contracts/hub';
import type { AccessToken, Commit, HubOrg, RepoKey, RepoRecord, Thread } from './types';

/** Everything on the Hub that exists only in this world. */
export const repos = createSlice('huggingface_repos', () => ({
  byKey: {} as Record<RepoKey, RepoRecord>,
  /** Old address -> new one, after a rename. */
  moved: {} as Record<RepoKey, RepoKey>
}));

/** Kept apart: only the history pages read it. Newest first. */
export const commits = createSlice(
  'huggingface_commits',
  () => ({ byKey: {} as Record<RepoKey, Commit[]> }),
  {
    compact: (s) => ({
      byKey: Object.fromEntries(Object.entries(s.byKey).map(([key, list]) => [key, list.slice(0, 500)]))
    })
  }
);

export const threads = createSlice('huggingface_threads', () => ({ byId: {} as Record<Id, Thread> }));

export type ActivityKind = 'like' | 'follow' | 'create' | 'comment' | 'upvote';

export interface GateRequest {
  key: RepoKey;
  /** Who asks: the player for somebody else's repo, a stranger for the player's. */
  who: string;
  actorId?: Id;
  avatarUrl?: string;
  email?: string;
  reason?: string;
  at: Ms;
  status: 'pending' | 'accepted' | 'rejected';
  /** They came back to the page after the answer. */
  returned?: boolean;
}

/** What the player does on the Hub. */
export const hub = createSlice('huggingface', () => ({
  tokens: [] as AccessToken[],
  orgs: {} as Record<string, HubOrg>,
  /** By repo key (real repos too). */
  likes: {} as Record<RepoKey, Ms>,
  follows: {} as Record<string, Ms>,
  /** Paper id -> when. */
  upvotes: {} as Record<string, Ms>,
  gates: [] as GateRequest[],
  exposures: [] as HubExposure[],
  profile: {} as Record<string, { bio?: string; website?: string; github?: string; x?: string }>,
  unread: [] as { id: Id; at: Ms; title: string; text: string; path: string; read: boolean }[],
  recentSearches: [] as string[],
  watchMails: true,
  proSince: null as Ms | null,
  /** Canceled: PRO ends then. */
  proUntil: null as Ms | null,
  proId: null as Id | null,
  /** Changes a repo's owner accepted in this world, laid over the real file. */
  overlays: {} as Record<RepoKey, Record<string, { text: string; at: Ms; num: number }>>,
  storageGrantGb: 0,
  gpuGrants: {} as Record<RepoKey, { hardware: string; until: Ms }>
}));

/** Hardware the Hub's team lends a Space for nothing, as long as it lasts. */
export function grantOf(key: RepoKey): { hardware: string; until: Ms } | undefined {
  const grant = hub.get().gpuGrants[key];
  return grant && grant.until > clock.now() ? grant : undefined;
}

export const keyOf = (type: RepoType, id: string): RepoKey => `${type}:${id.toLowerCase()}`;
export const pathOf = (type: RepoType, id: string): string =>
  type === 'model' ? `/${id}` : `/${type}s/${id}`;
export const typeOf = (key: RepoKey): RepoType => key.slice(0, key.indexOf(':')) as RepoType;

export function findRepo(type: RepoType, id: string): RepoRecord | undefined {
  const { byKey, moved } = repos.get();
  let key = keyOf(type, id);
  for (let hops = 0; moved[key] && hops < 8; hops++) key = moved[key];
  const found = byKey[key];
  return found?.deletedAt ? undefined : found;
}

export const liveRepos = (state = repos.get()): RepoRecord[] =>
  Object.values(state.byKey)
    .filter((repo) => !repo.deletedAt)
    .sort((a, b) => b.updatedAt - a.updatedAt);

export function useRepo(type: RepoType, id: string): RepoRecord | undefined {
  repos.use((s) => s);
  return findRepo(type, id);
}

export const useRepos = (): RepoRecord[] => liveRepos(repos.use());

/** Notices under the bell. */
export function tell(notice: { title: string; text: string; path: string; at?: Ms }): void {
  hub.set((s) => {
    s.unread.unshift({ id: `${clock.now()}-${s.unread.length}`, read: false, at: clock.now(), ...notice });
    s.unread = s.unread.filter(({ at }, i) => i < 300 && clock.now() - at < 12 * WEEK);
  });
}

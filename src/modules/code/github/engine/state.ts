import { createSlice } from '@/kernel/slice';
import { newId } from '@/kernel/ids';
import { clock, DAY } from '@/kernel/clock';
import { notify } from '@/world/comms';
import { isInstalled } from '@/os/api';
import type { Id, Ms } from '@/contracts/common';
import type { AccessToken, InboxItem, RepoKey, RepoRecord, Thread } from './types';

/** Everything about GitHub that is not a file: files, commits and branches live in the volume of each repository. */
export const github = createSlice('github', () => ({
  repos: {} as Record<RepoKey, RepoRecord>,
  tokens: [] as AccessToken[],
  /** Fingerprints of tokens that were taken back: whoever still has one gets a 401, and it is no key from outside. */
  spent: [] as string[],
  /** Repositories the player starred, by full name. */
  stars: {} as Record<string, Ms>,
  watching: {} as Record<string, true>,
  following: {} as Record<string, Ms>,
  /** Old address to new one, after a rename. */
  moved: {} as Record<RepoKey, RepoKey>,
  appearance: 'device' as 'device' | 'light' | 'dark',
  /** Recently opened, newest first. */
  recent: [] as string[],
  /** Products the player let into the account, by their name here. */
  grants: {} as Record<string, Ms>,
  /** Where signing in or signing up leads back to. */
  comeBack: null as { to: string; until: Ms } | null
}));

export const threads = createSlice('github_threads', () => ({ byId: {} as Record<string, Thread> }));

export const inbox = createSlice('github_inbox', () => ({ items: [] as InboxItem[] }), {
  compact: (s) => ({
    items: s.items.filter(({ at, done }) => !done || clock.now() - at < 30 * DAY).slice(0, 300)
  })
});

export const keyOf = (fullName: string): RepoKey => fullName.toLowerCase();
export const fullNameOf = ({ owner, name }: Pick<RepoRecord, 'owner' | 'name'>): string => `${owner}/${name}`;
/** Follows renames, so old links and old git remotes keep working. */
export function findRepo(fullName: string): RepoRecord | undefined {
  const { repos, moved } = github.get();
  const key = keyOf(fullName);
  return repos[key] ?? repos[moved[key] ?? ''];
}
export const allRepos = (): RepoRecord[] => Object.values(github.get().repos);
export const patchRepo = (key: RepoKey, change: (repo: RepoRecord) => void): void =>
  github.set((s) => {
    if (s.repos[key]) change(s.repos[key]);
  });

export const threadsOf = (key: RepoKey): Thread[] =>
  Object.values(threads.get().byId)
    .filter(({ repo }) => repo === key)
    .sort((a, b) => b.num - a.num);
export const patchThread = (id: string, change: (thread: Thread) => void): void =>
  threads.set((s) => {
    if (s.byId[id]) change(s.byId[id]);
  });

/** GitHub's own inbox, and the phone's notification shade when the app is installed. */
export function tell(item: Omit<InboxItem, 'id' | 'at' | 'unread'> & { at?: Ms; body?: string }): Id {
  const { body, at = clock.now(), ...rest } = item;
  const id = newId('ghn');
  inbox.set((s) => {
    // One line per thread, as on the real page: the newest event moves it up.
    s.items = s.items.filter(({ path, repo }) => !(rest.num && path === rest.path && repo === rest.repo));
    s.items.unshift({ ...rest, id, at, unread: true });
  });
  if (isInstalled('github'))
    notify({
      appId: 'github',
      title: rest.num ? `${rest.repo} #${rest.num}` : rest.repo,
      body: body ?? rest.title,
      path: rest.path,
      at
    });
  return id;
}

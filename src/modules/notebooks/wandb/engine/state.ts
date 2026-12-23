import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import {
  accountsOf,
  createAccount,
  currentAccount,
  switchAccount,
  updateAccount,
  useAccount
} from '@/world/accounts';
import { NO_VIEW } from './series';
import type { Id, Ms } from '@/contracts/common';
import type { SimAccount } from '@/contracts/identity';
import type { WorkspaceView } from './series';

export const SERVICE = 'wandb';

export interface Project {
  name: string;
  description: string;
  visibility: 'private' | 'public';
  createdAt: Ms;
}
/** What the player writes on a run. The run itself belongs to the service that tracks it. */
export interface RunNote {
  name?: string;
  notes?: string;
  tags?: string[];
  color?: string;
}
export interface ApiKey {
  id: Id;
  name: string;
  key: string;
  createdAt: Ms;
  /** Whose key it is; before there could be two accounts it was not said. */
  accountId?: Id;
}

export const wandb = createSlice(
  'notebooks_wandb',
  () => ({
    theme: 'light' as 'light' | 'dark' | 'system',
    projects: [] as Project[],
    runs: {} as Record<Id, RunNote>,
    views: {} as Record<string, WorkspaceView>
  }),
  { compact: (state) => ({ ...state, projects: state.projects.slice(0, 200) }) }
);
/** Never part of an exported world. */
export const wandbKeys = createSlice('notebooks_wandb_keys', () => ({ items: [] as ApiKey[] }), {
  secret: true
});

export const useMe = (): SimAccount | null => useAccount(SERVICE);
export const entityOf = (account: SimAccount): string => account.username ?? 'me';

const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'player';

/** Signs in the person the provider vouches for; the first time that makes the account. */
export async function enter(person: {
  name: string;
  email: string;
  avatarUrl?: string;
  via: SimAccount['via'];
}): Promise<void> {
  const known = accountsOf(SERVICE).find(
    (account) => account.email?.toLowerCase() === person.email.toLowerCase()
  );
  if (known) return switchAccount(known.id);
  await createAccount({
    service: SERVICE,
    displayName: person.name,
    username: slug(person.name),
    email: person.email,
    avatarUrl: person.avatarUrl,
    via: person.via
  });
}
export const rename = (account: SimAccount, displayName: string): void =>
  updateAccount(account.id, { displayName });

/* ----------------------------------------------------- API keys ---------------------------------------------------- */

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

export function createKey(name: string): ApiKey {
  // 248 is the largest multiple of 62 in a byte: what lies above would make some letters more likely.
  let secret = '';
  while (secret.length < 77)
    for (const byte of crypto.getRandomValues(new Uint8Array(96)))
      if (byte < 248 && secret.length < 77) secret += LETTERS[byte % 62];
  const key: ApiKey = {
    id: newId('key'),
    name: name.trim() || 'API key',
    key: `wandb_v1_${secret}`,
    createdAt: clock.now(),
    accountId: currentAccount(SERVICE)?.id
  };
  wandbKeys.set((s) => void s.items.unshift(key));
  return key;
}
export const deleteKey = (id: Id): void =>
  wandbKeys.set((s) => {
    s.items = s.items.filter((item) => item.id !== id);
  });

/* ----------------------------------------------------- projects ---------------------------------------------------- */

export const PROJECT = /^[\w.-]{1,128}$/;

export function createProject(input: Omit<Project, 'createdAt'>, known: string[]): string | null {
  if (!PROJECT.test(input.name)) return 'Use letters, digits, dashes, underscores and dots.';
  if (known.includes(input.name)) return 'You already have a project with this name.';
  wandb.set((s) => void s.projects.push({ ...input, createdAt: clock.now() }));
  return null;
}
export function editProject(name: string, patch: Partial<Pick<Project, 'description' | 'visibility'>>): void {
  wandb.set((s) => {
    const project = s.projects.find((item) => item.name === name);
    if (project) Object.assign(project, patch);
    // A project that a script created has no entry of its own until somebody writes on it.
    else s.projects.push({ name, description: '', visibility: 'private', createdAt: clock.now(), ...patch });
  });
}

export const noteRun = (id: Id, patch: Partial<RunNote>): void =>
  wandb.set((s) => {
    s.runs[id] = { ...s.runs[id], ...patch };
  });

export const viewOf = (project: string): WorkspaceView => ({ ...NO_VIEW, ...wandb.get().views[project] });
export const useView = (project: string): WorkspaceView => ({
  ...NO_VIEW,
  ...wandb.use((s) => s.views[project])
});
export const setView = (project: string, patch: Partial<WorkspaceView>): void =>
  wandb.set((s) => {
    s.views[project] = { ...NO_VIEW, ...s.views[project], ...patch };
  });

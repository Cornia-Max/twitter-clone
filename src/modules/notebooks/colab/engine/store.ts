import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';
import type { Ledger } from './limits';

export interface ColabSettings {
  theme: 'adaptive' | 'light' | 'dark';
  fontSize: number;
  indent: 2 | 4;
  lineNumbers: boolean;
  autoComplete: boolean;
  corgi: boolean;
  kitty: boolean;
}

/** A runtime that is up. What it costs and when it ends is the lease with the same id in the ledger. */
export interface Runtime {
  id: Id;
  /** The notebook it was started for. */
  doc: string;
  title: string;
  machineId: Id;
  volume: string;
  /** A machine of the player from another provider. Nothing is metered and disconnecting leaves it running. */
  custom?: boolean;
  /** Where Drive is mounted: '/content/drive'. */
  mountedAt?: string;
  startedAt: Ms;
}

export interface NotebookComment {
  id: Id;
  cellId: string;
  author: string;
  text: string;
  at: Ms;
  resolved?: boolean;
}

export type Loss = 'idle' | 'longest' | 'units' | 'usage' | 'machine';

interface ColabState {
  settings: ColabSettings;
  ledger: Ledger;
  subscriptionId?: Id;
  runtimes: Record<Id, Runtime>;
  /** Runtimes that ended while nobody looked: shown when their notebook opens again. */
  lost: Record<string, { reason: Loss; at: Ms }>;
  recents: { key: string; title: string; at: Ms }[];
  comments: Record<string, NotebookComment[]>;
  /** Which secrets a notebook may read. */
  access: Record<string, string[]>;
}

export const DEFAULT_SETTINGS: ColabSettings = {
  theme: 'adaptive',
  fontSize: 14,
  indent: 2,
  lineNumbers: false,
  autoComplete: true,
  corgi: false,
  kitty: false
};

export const colab = createSlice(
  'notebooks_colab',
  (): ColabState => ({
    settings: DEFAULT_SETTINGS,
    ledger: { tier: 'free', leases: [], grants: [], freeUse: [], settledAt: 0 },
    runtimes: {},
    lost: {},
    recents: [],
    comments: {},
    access: {}
  }),
  {
    compact: (state) => ({
      ...state,
      recents: state.recents.slice(0, 60),
      ledger: { ...state.ledger, grants: state.ledger.grants.filter((grant) => grant.left > 0) }
    })
  }
);

export interface Secret {
  name: string;
  value: string;
}
/** Kept apart, because a world that is exported must not carry anybody's keys. */
export const secrets = createSlice('notebooks_secrets', () => ({ items: [] as Secret[] }), { secret: true });

/* --------------------------------------------- names of open notebooks -------------------------------------------- */

export const DRIVE = 'drive';
export const HOME = '/Colab Notebooks';
/** 'drive:/Colab Notebooks/a.ipynb', 'shared:<volume>/a.ipynb', 'gallery:welcome', 'github:owner/repo/main/dir/a.ipynb'. */
export const driveKey = (path: string): string => `drive:${path}`;
export const drivePath = (key: string): string | null => (key.startsWith('drive:') ? key.slice(6) : null);

export function routeOf(key: string): string {
  const [kind, rest] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  if (kind === 'drive') return `/notebook${encodeURI(rest)}`;
  if (kind === 'shared') return `/shared/${encodeURI(rest)}`;
  if (kind === 'gallery') return rest === 'welcome' ? '/' : `/notebooks/${rest}.ipynb`;
  if (kind === 'hf') return `/#fileId=${encodeURIComponent(`https://huggingface.co/${rest}.ipynb`)}`;
  const [owner, repo, ref, ...path] = rest.split('/');
  return `/github/${owner}/${repo}/blob/${ref}/${encodeURI(path.join('/'))}`;
}
export const linkOf = (key: string): string => `https://colab.research.google.com${routeOf(key)}`;

export function touchRecent(key: string, title: string, at: Ms): void {
  colab.set((s) => {
    s.recents = [{ key, title, at }, ...s.recents.filter((item) => item.key !== key)].slice(0, 60);
  });
}
/** A notebook that got another name or place keeps what belongs to it. */
export function moveKey(from: string, to: string): void {
  colab.set((s) => {
    s.recents = s.recents.map((item) => (item.key === from ? { ...item, key: to } : item));
    for (const map of [s.comments, s.access, s.lost] as Record<string, unknown>[])
      if (from in map) {
        map[to] = map[from];
        delete map[from];
      }
    for (const runtime of Object.values(s.runtimes)) if (runtime.doc === from) runtime.doc = to;
  });
}

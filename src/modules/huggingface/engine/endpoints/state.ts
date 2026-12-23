import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { Compute } from './hardware';
import type { Kind } from './kinds';

/** Millionths of a dollar: a minute of the smallest machine costs 550 of them. */
export type Micro = number;

export type Stage = 'pending' | 'initializing' | 'running' | 'paused' | 'scaledToZero' | 'failed';
/** `protected`: only the account it belongs to. `authenticated`: anybody with a Hugging Face token. */
export type Access = 'protected' | 'authenticated' | 'public';

export interface Setup {
  repository: string;
  compute: Compute;
  access: Access;
  /** Minutes without a call until it sleeps. Null: never. */
  scaleToZero: number | null;
  task: string;
  image: 'default' | 'vllm' | 'tgi' | 'llamacpp' | 'custom';
  imageUrl?: string;
  args: string;
  env: Record<string, string>;
  /** Kept on this device, never shown again and never put into a log. */
  secrets: Record<string, string>;
}
export interface Endpoint extends Setup {
  id: Id;
  /** The namespace it belongs to. */
  owner: string;
  name: string;
  /** Whose credits and card pay for it. */
  payer: string;
  by: string;
  host: string;
  kind: Exclude<Kind, 'empty'>;
  bytes: number;
  /** The commit it was deployed from. */
  head: string;
  createdAt: Ms;
  updatedAt: Ms;
  stage: Stage;
  since: Ms;
  /** Why it failed or stopped, for people. */
  message?: string;
  /** Pending and initializing: when the next step is due. Models that compute say themselves when they are ready. */
  dueAt?: Ms;
  /** The stretch that is being paid for. */
  from?: Ms;
  minutes: number;
  /** All it has cost so far. */
  micro: Micro;
  lastCallAt?: Ms;
  calls: number;
}

export interface LogLine {
  at: Ms;
  text: string;
  /** Who said it: the platform or the container. */
  by: 'endpoint' | 'container';
}
/** One request that somebody really made. There are no others. */
export interface Call {
  id: Id;
  at: Ms;
  method: string;
  path: string;
  status: number;
  ms: number;
  /** 'curl', 'python', 'a website'... */
  from: string;
  who: string | null;
  tokensIn?: number;
  tokensOut?: number;
}

export interface Usage {
  /** 'endpoint:<id>' or 'model:<repo>' */
  ref: string;
  label: string;
  micro: Micro;
  /** Minutes of a machine, or requests. */
  units: number;
}
export interface Wallet {
  /** Bought and not used yet. */
  credits: Micro;
  source: PaySource | null;
  /** Used and not charged to the card yet. */
  owed: Micro;
  /** Of the credits that come with PRO, this month. */
  included: { month: string; used: Micro };
  /** The card was refused: nothing runs until it is paid. */
  refused?: string;
  /** By month: '2026-12'. */
  usage: Record<string, Usage[]>;
  payments: { id: Id; at: Ms; label: string; cents: number }[];
}

export const newWallet = (): Wallet => ({
  credits: 0,
  source: null,
  owed: 0,
  included: { month: '', used: 0 },
  usage: {},
  payments: []
});

const LOGS = 400;
const CALLS = 300;

export const endpoints = createSlice(
  'huggingface_endpoints',
  () => ({
    byId: {} as Record<Id, Endpoint>,
    logs: {} as Record<Id, LogLine[]>,
    /** Newest first. */
    calls: {} as Record<Id, Call[]>,
    /** By username. */
    wallets: {} as Record<string, Wallet>,
    /** Debts that an earlier version ran up are gone (`forgive`). */
    fair: false
  }),
  {
    compact: (s) => ({
      ...s,
      logs: Object.fromEntries(Object.entries(s.logs).map(([id, lines]) => [id, lines.slice(-LOGS)])),
      calls: Object.fromEntries(Object.entries(s.calls).map(([id, list]) => [id, list.slice(0, CALLS)])),
      wallets: Object.fromEntries(
        Object.entries(s.wallets).map(([name, wallet]) => [
          name,
          {
            ...wallet,
            payments: wallet.payments.slice(0, 200),
            usage: Object.fromEntries(
              Object.entries(wallet.usage)
                .sort(([a], [b]) => b.localeCompare(a))
                .slice(0, 13)
            )
          }
        ])
      )
    })
  }
);

export const walletOf = (username: string, state = endpoints.get()): Wallet =>
  state.wallets[username.toLowerCase()] ?? newWallet();

export const findEndpoint = (owner: string, name: string, state = endpoints.get()): Endpoint | undefined =>
  Object.values(state.byId).find(
    (one) => one.owner.toLowerCase() === owner.toLowerCase() && one.name.toLowerCase() === name.toLowerCase()
  );

export function write(id: Id, text: string, at: Ms, by: LogLine['by'] = 'endpoint'): void {
  const lines = text
    .replace(/\x1b\[[\d;?]*[A-Za-z]/g, '')
    .split('\n')
    // A bar that moves rewrites its line.
    .map((line) => line.replace(/\r+$/, '').split('\r').at(-1)?.trimEnd() ?? '')
    // Seconds that are counted are for a terminal, where each covers the last.
    .filter((line) => line && !/^\[mirrorworld\] .*, \d+ s$/.test(line));
  if (!lines.length) return;
  endpoints.set((s) => {
    if (!s.byId[id]) return;
    const log = (s.logs[id] ??= []);
    log.push(...lines.map((line) => ({ at, text: line.slice(0, 1200), by })));
    if (log.length > LOGS * 1.5) s.logs[id] = log.slice(-LOGS);
  });
}

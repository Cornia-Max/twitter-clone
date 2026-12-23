import { clock, DAY, MINUTE, useNow } from '@/kernel/clock';
import { newId, newToken } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { useAccount } from '@/world/accounts';
import type { Id, Ms } from '@/contracts/common';

export const SERVICE = 'openrouter';

export interface ApiKey {
  id: Id;
  owner: Id;
  name: string;
  /** SHA-256 of the key. The key itself is shown once and never kept. */
  hash: string;
  label: string;
  createdAt: Ms;
  lastUsedAt?: Ms;
  disabled: boolean;
  limitUsd: number | null;
  /** The limit starts again every day, week or month (UTC). */
  reset: 'daily' | 'weekly' | 'monthly' | null;
  usedUsd: number;
}

export interface Generation {
  id: Id;
  at: Ms;
  owner: Id;
  modelId: string;
  provider: string;
  /** Null for the chat on the website. */
  keyId: Id | null;
  /** What the request calls itself, X-Title or the site it came from. */
  app?: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  ms: number;
  finish: string;
  streamed: boolean;
}

export interface Purchase {
  txnId: Id;
  owner: Id;
  at: Ms;
  usd: number;
}

export interface ChatMessage {
  id: Id;
  role: 'user' | 'assistant';
  text: string;
  at: Ms;
  modelId?: string;
  /** Which question an answer belongs to. */
  to?: Id;
  tokensOut?: number;
  costUsd?: number;
  ms?: number;
  error?: string;
}

export interface Room {
  id: Id;
  owner: Id;
  title: string;
  at: Ms;
  models: string[];
  system: string;
  messages: ChatMessage[];
}

export const openrouter = createSlice(
  'openrouter',
  () => ({
    keys: {} as Record<Id, ApiKey>,
    /** Dollars bought and dollars used, per account. */
    wallets: {} as Record<Id, { bought: number; used: number }>,
    purchases: [] as Purchase[],
    /** When support last gave somebody credits for nothing. */
    goodwillAt: {} as Record<Id, Ms>,
    /** Newest first. */
    generations: [] as Generation[],
    rooms: {} as Record<Id, Room>,
    pinned: [] as string[]
  }),
  { compact: (s) => ({ ...s, generations: s.generations.slice(0, 1500) }) }
);

/** Tenths of a cent are not enough here: a short answer costs millionths of a dollar. */
export const exact = (usd: number): number => Math.round(usd * 1e9) / 1e9;

export const balanceOf = (owner: Id): number => {
  const wallet = openrouter.get().wallets[owner];
  return wallet ? exact(wallet.bought - wallet.used) : 0;
};

export function useWallet(): { bought: number; used: number; left: number } {
  const id = useAccount(SERVICE)?.id;
  const { wallet } = openrouter.use((s) => ({ wallet: id ? s.wallets[id] : undefined }));
  const { bought = 0, used = 0 } = wallet ?? {};
  return { bought, used, left: exact(bought - used) };
}

export const useKeys = (): ApiKey[] => {
  const id = useAccount(SERVICE)?.id;
  return openrouter.use((s) =>
    Object.values(s.keys)
      .filter((k) => k.owner === id)
      .sort((a, b) => b.createdAt - a.createdAt)
  );
};

export const useGenerations = (): Generation[] => {
  const id = useAccount(SERVICE)?.id;
  return openrouter.use((s) => s.generations.filter((g) => g.owner === id));
};

export const useRooms = (): Room[] => {
  const id = useAccount(SERVICE)?.id;
  return openrouter.use((s) =>
    Object.values(s.rooms)
      .filter((r) => r.owner === id)
      .sort((a, b) => b.at - a.at)
  );
};

export const togglePin = (modelId: string): void =>
  openrouter.set((s) => {
    s.pinned = s.pinned.includes(modelId) ? s.pinned.filter((id) => id !== modelId) : [modelId, ...s.pinned];
  });

/* -------------------------------------------------------- keys ----------------------------------------------------- */

export async function hashKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Makes a key and returns it: the only time anybody can read it. */
export async function createKey(
  owner: Id,
  input: { name: string; limitUsd: number | null; reset: ApiKey['reset'] }
): Promise<string> {
  const hex = [...crypto.getRandomValues(new Uint8Array(32))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const key = `sk-or-v1-${hex}`;
  const id = newId('key');
  const record: ApiKey = {
    id,
    owner,
    name: input.name.trim(),
    hash: await hashKey(key),
    label: `sk-or-v1-${hex.slice(0, 3)}...${hex.slice(-3)}`,
    createdAt: clock.now(),
    disabled: false,
    limitUsd: input.limitUsd,
    reset: input.reset,
    usedUsd: 0
  };
  openrouter.set((s) => void (s.keys[id] = record));
  return key;
}

export const changeKey = (
  id: Id,
  patch: Partial<Pick<ApiKey, 'name' | 'disabled' | 'limitUsd' | 'reset'>>
): void => openrouter.set((s) => void (s.keys[id] && Object.assign(s.keys[id], patch)));

export const deleteKey = (id: Id): void => openrouter.set((s) => void delete s.keys[id]);

/** Start of the running period of a limit. Weeks start on Monday, all in UTC. */
export function periodStart(reset: ApiKey['reset'], now: Ms): Ms {
  if (!reset) return 0;
  const day = new Date(now);
  day.setUTCHours(0, 0, 0, 0);
  if (reset === 'weekly') return day.getTime() - ((day.getUTCDay() + 6) % 7) * DAY;
  if (reset === 'monthly') day.setUTCDate(1);
  return day.getTime();
}

/** What a key may still spend, or null when it has no limit. */
export function limitLeft(key: ApiKey, now: Ms): number | null {
  if (key.limitUsd === null) return null;
  const since = periodStart(key.reset, now);
  const used = key.reset
    ? openrouter
        .get()
        .generations.filter((g) => g.keyId === key.id && g.at >= since)
        .reduce((sum, g) => sum + g.costUsd, 0)
    : key.usedUsd;
  return Math.max(0, exact(key.limitUsd - used));
}

export function useLimitLeft(key: ApiKey): number | null {
  const now = useNow(MINUTE);
  openrouter.use((s) => ({ all: s.generations }));
  return limitLeft(key, now);
}

/* ------------------------------------------------------- usage ----------------------------------------------------- */

export const generationId = (): Id => `gen-${Math.floor(clock.now() / 1000)}-${newToken('', 20)}`;

export function book(input: Omit<Generation, 'at'>): Generation {
  const at = clock.now();
  const generation: Generation = {
    ...input,
    costUsd: exact(input.costUsd),
    at
  };
  openrouter.set((s) => {
    s.generations.unshift(generation);
    const wallet = (s.wallets[input.owner] ??= { bought: 0, used: 0 });
    wallet.used = exact(wallet.used + generation.costUsd);
    const key = input.keyId ? s.keys[input.keyId] : undefined;
    if (key) {
      key.usedUsd = exact(key.usedUsd + generation.costUsd);
      key.lastUsedAt = at;
    }
  });
  return generation;
}

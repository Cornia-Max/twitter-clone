import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';

export interface ApiKey {
  id: Id;
  name: string;
  /** SHA-256 of the key: the key itself is shown once and never kept. */
  hash: string;
  /** 'sai_pk_3f9a' */
  start: string;
  end: string;
  createdAt: Ms;
  expiresAt?: Ms;
  lastUsedAt?: Ms;
  revokedAt?: Ms;
}

export const apiKeys = createSlice('spheron_api_keys', () => ({ items: [] as ApiKey[] }));
export const MAX_KEYS = 25;

export const isActive = (key: ApiKey, now = clock.now()): boolean =>
  !key.revokedAt && (key.expiresAt ?? Infinity) > now;

const hex = (bytes: Uint8Array): string => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
const digest = async (text: string): Promise<string> =>
  hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));

type Problem = 'invalid_name' | 'invalid_expiry' | 'api_key_limit_reached';
/** `days` null: never expires. */
export async function createApiKey(
  name: string,
  days: number | null
): Promise<{ ok: true; key: ApiKey; secret: string } | { ok: false; code: Problem; message: string }> {
  const label = name.trim();
  if (!label || label.length > 64)
    return { ok: false, code: 'invalid_name', message: 'Give the key a name of at most 64 characters.' };
  if (days !== null && !(Number.isInteger(days) && days >= 1 && days <= 365))
    return {
      ok: false,
      code: 'invalid_expiry',
      message: 'Expiry must be a whole number of days from 1 to 365.'
    };
  if (apiKeys.get().items.filter((key) => isActive(key)).length >= MAX_KEYS)
    return {
      ok: false,
      code: 'api_key_limit_reached',
      message: `You already have ${MAX_KEYS} active API keys. Revoke one you no longer use.`
    };
  const secret = `sai_pk_${hex(crypto.getRandomValues(new Uint8Array(32)))}`;
  const now = clock.now();
  const key: ApiKey = {
    id: newId('apikey'),
    name: label,
    hash: await digest(secret),
    start: secret.slice(0, 11),
    end: secret.slice(-4),
    createdAt: now,
    expiresAt: days === null ? undefined : now + days * DAY
  };
  apiKeys.set((s) => void s.items.unshift(key));
  return { ok: true, key, secret };
}

export const revokeApiKey = (id: Id): void =>
  apiKeys.set((s) => {
    const key = s.items.find((k) => k.id === id);
    if (key) key.revokedAt = clock.now();
  });

export async function activeKey(secret: string): Promise<ApiKey | null> {
  const hash = await digest(secret);
  const key = apiKeys.get().items.find((k) => k.hash === hash);
  return key && isActive(key) ? key : null;
}

/** The active key behind an `Authorization` header. */
export async function keyOf(header: string | undefined): Promise<ApiKey | null> {
  const secret = /^Bearer\s+(\S+)$/i.exec(header ?? '')?.[1];
  const key = secret ? await activeKey(secret) : null;
  if (!key) return null;
  apiKeys.set((s) => {
    const used = s.items.find((k) => k.id === key.id);
    if (used) used.lastUsedAt = clock.now();
  });
  return key;
}

/** As ssh-keygen -l prints it. */
export async function fingerprint(publicKey: string): Promise<string> {
  const body = publicKey.trim().split(/\s+/)[1] ?? '';
  try {
    const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
    const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return `SHA256:${btoa(String.fromCharCode(...sum)).replace(/=+$/, '')}`;
  } catch {
    return '';
  }
}

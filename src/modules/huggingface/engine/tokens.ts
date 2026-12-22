import { clock } from '@/kernel/clock';
import { newId, newToken } from '@/kernel/ids';
import { hub } from './state';
import type { AccessToken } from './types';
import type { Id } from '@/contracts/common';

const TOKEN = /\bhf_[A-Za-z]{34}\b/;
export const looksLikeToken = (text: string): boolean => new RegExp(`^${TOKEN.source}$`).test(text.trim());

/**
 * Reading a token must be possible without waiting (`verifyToken`), so tokens are compared by a plain fingerprint. It is
 * simulated, random and 200 bits long: nothing can be guessed from it.
 */
export function fingerprint(token: string): string {
  let out = '';
  for (let round = 0; round < 6; round++) {
    let h = 0x811c9dc5 ^ (round * 0x9e3779b9);
    for (let i = 0; i < token.length; i++) h = Math.imul(h ^ token.charCodeAt(i), 0x01000193 + round * 2);
    out += (h >>> 0).toString(16).padStart(8, '0');
  }
  return out;
}

/** The only moment the token itself exists. */
export function createToken(input: {
  owner: string;
  name: string;
  role: AccessToken['role'];
  scopes?: string[];
}): { token: string; record: AccessToken } {
  const token = `hf_${newToken('', 80).replace(/\d/g, '').slice(0, 34).padEnd(34, 'x')}`;
  const record: AccessToken = {
    id: newId('hft'),
    name: input.name.trim(),
    role: input.role,
    owner: input.owner,
    scopes: input.scopes,
    hash: fingerprint(token),
    tail: token.slice(-4),
    createdAt: clock.now()
  };
  hub.set((s) => void s.tokens.unshift(record));
  return { token, record };
}

export const tokensOf = (owner: string): AccessToken[] =>
  hub.get().tokens.filter((token) => token.owner === owner && token.revoked !== 'player');

export function findToken(token: string): AccessToken | undefined {
  const wanted = fingerprint(token.trim());
  return hub.get().tokens.find(({ hash }) => hash === wanted);
}

/** Null for unknown, deleted and invalidated tokens. Counts as a use. */
export function verify(token: string): AccessToken | null {
  const found = findToken(token);
  if (!found || found.revoked) return null;
  if (clock.now() - (found.lastUsedAt ?? 0) > 60_000)
    hub.set((s) => {
      const record = s.tokens.find(({ id }) => id === found.id);
      if (record) record.lastUsedAt = clock.now();
    });
  return found;
}

export function revokeToken(id: Id, why: 'player' | 'leaked'): void {
  hub.set((s) => {
    const token = s.tokens.find((entry) => entry.id === id);
    if (token) token.revoked = why;
  });
}

/** A new secret under the same name and rights: the old one stops working. */
export function refreshToken(id: Id): string | null {
  const old = hub.get().tokens.find((entry) => entry.id === id);
  if (!old) return null;
  revokeToken(id, 'player');
  return createToken(old).token;
}

export const canWrite = (token: AccessToken): boolean =>
  token.role === 'write' || (token.role === 'fine-grained' && !!token.scopes?.includes('repo.write'));

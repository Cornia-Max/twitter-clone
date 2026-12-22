import { clock, MINUTE } from '@/kernel/clock';
import { newId, newToken } from '@/kernel/ids';
import { github } from './state';
import type { AccessToken, TokenScope } from './types';
import type { Id, Ms } from '@/contracts/common';

/**
 * `verifyToken` has to answer at once, so tokens are compared by a plain fingerprint. They are simulated, random and
 * over 200 bits long: nothing can be guessed from it.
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
  note: string;
  scopes: TokenScope[];
  expiresAt?: Ms;
}): string {
  const token = `ghp_${newToken('', 36)}`;
  const record: AccessToken = {
    ...input,
    note: input.note.trim(),
    id: newId('ght'),
    hash: fingerprint(token),
    createdAt: clock.now()
  };
  github.set((s) => void s.tokens.unshift(record));
  return token;
}

export const isExpired = ({ expiresAt }: AccessToken, now = clock.now()): boolean =>
  expiresAt !== undefined && expiresAt <= now;

export function findToken(token: string): AccessToken | undefined {
  const wanted = fingerprint(token.trim());
  return github.get().tokens.find((known) => known.hash === wanted);
}

/** Null for unknown, deleted, expired and revoked tokens, and for those that may not touch repositories. */
export function verifyToken(token: string): { login: string } | null {
  const found = findToken(token);
  if (!found || found.revoked || isExpired(found) || !found.scopes.includes('repo')) return null;
  const now = clock.now();
  if (now - (found.lastUsedAt ?? 0) > MINUTE)
    github.set((s) => {
      const record = s.tokens.find(({ id }) => id === found.id);
      if (record) record.lastUsedAt = now;
    });
  return { login: found.owner };
}

export const deleteToken = (id: Id): void =>
  github.set((s) => {
    const gone = s.tokens.find((token) => token.id === id);
    if (gone) s.spent = [...s.spent, gone.hash].slice(-100);
    s.tokens = s.tokens.filter((token) => token.id !== id);
  });
export const wasDeleted = (token: string): boolean => github.get().spent.includes(fingerprint(token.trim()));

export function regenerateToken(id: Id): string | null {
  const old = github.get().tokens.find((token) => token.id === id);
  if (!old) return null;
  deleteToken(id);
  const life = old.expiresAt && old.expiresAt - old.createdAt;
  return createToken({
    owner: old.owner,
    note: old.note,
    scopes: old.scopes,
    expiresAt: life && clock.now() + life
  });
}

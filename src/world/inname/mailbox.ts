import { hash } from '@/kernel/rng';
import type { SimAccount } from '@/contracts/identity';
import type { Id } from '@/contracts/common';

/** The Google account an organisation gave whoever runs it. It is the organisation's, not the player's. */
export const mailboxIdOf = (companyId: Id): Id => `gco:${companyId}`;

/** Whose account this is, when it is not the player's own. */
export const companyIdOf = (account: SimAccount | null | undefined): Id | undefined =>
  typeof account?.data?.companyId === 'string' ? account.data.companyId : undefined;

/** 'Alex Rivera' as the part before the @ at work. */
export const mailName = (name: string): string =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z\s-]/g, '')
    .trim()
    .replace(/[\s-]+/g, '.') || `staff${hash(name) % 1000}`;

/** Whether an invented name is that of a real person: every word of theirs is in it. */
export function isTooClose(name: string, real: string[]): boolean {
  const words = (text: string): string[] =>
    text
      .normalize('NFKD')
      .toLowerCase()
      .match(/[\p{L}]{2,}/gu) ?? [];
  const mine = words(name);
  return real.some((other) => {
    const theirs = words(other);
    return theirs.length > 1 && theirs.every((word) => mine.includes(word));
  });
}

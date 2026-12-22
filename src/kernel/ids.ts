import type { Id } from '@/contracts/common';

let counter = 0;

/** Short, unique, roughly time-ordered: 'post_mf3k2a1x07b'. */
export function newId(prefix: string): Id {
  counter = (counter + 1) % 1296;
  const random = Math.floor(Math.random() * 46656)
    .toString(36)
    .padStart(3, '0');
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36).padStart(2, '0')}${random}`;
}

/** Random token such as an API key or webhook secret. */
export function newToken(prefix: string, length = 32): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return prefix + Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

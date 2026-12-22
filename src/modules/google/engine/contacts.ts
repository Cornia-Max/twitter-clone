import { actors } from '@/world/actors';
import { mail } from '@/world/comms';
import { isUnattended } from './addresses';
import { DAEMON } from './bounce';
import { allMyAddresses } from './state';
import type { EmailAddress } from '@/contracts/comms';

/** People from earlier mail (most used first), then everyone else the player has met with a known address. */
export function suggestContacts(query: string, taken: string[] = [], limit = 6): EmailAddress[] {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return [];
  const own = new Set(allMyAddresses());
  const skip = new Set(taken.map((a) => a.toLowerCase()));
  const found = new Map<string, EmailAddress & { score: number }>();
  const add = ({ name, email }: EmailAddress, score: number): void => {
    const key = email.toLowerCase();
    if (skip.has(key) || key === DAEMON.email || isUnattended(key)) return;
    const known = found.get(key);
    if (known) {
      known.score += score;
      if (!known.name) known.name = name;
    } else found.set(key, { name, email: key, score });
  };
  for (const item of mail.get().items) {
    if (item.folder === 'spam' || item.folder === 'trash' || item.folder === 'drafts') continue;
    if (item.provenance === 'player') [...item.to, ...(item.cc ?? [])].forEach((a) => add(a, 5));
    else add(item.from, own.has(item.from.email.toLowerCase()) ? 0 : 1);
  }
  for (const { name, handles } of Object.values(actors.get().byId))
    if (handles.email) add({ name, email: handles.email }, 0.5);
  return [...found.values()]
    .filter(
      ({ name, email }) =>
        email.startsWith(wanted) ||
        email.split('@')[1]?.startsWith(wanted) ||
        name
          .toLowerCase()
          .split(/\s+/)
          .some((word, i, words) => words.slice(i).join(' ').startsWith(wanted))
    )
    .sort((a, b) => b.score - a.score || a.email.localeCompare(b.email))
    .slice(0, limit)
    .map(({ name, email }) => ({ name, email }));
}

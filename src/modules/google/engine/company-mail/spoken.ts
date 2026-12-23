import { oneLine } from '@/brain/quote';
import { tryService } from '@/kernel/services';
import { roleOf } from '@/world/inname';
import { record } from '@/world/journal';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { forTheBoard } from '@/world/seats';
import { accountsState } from '@/world/accounts-state';
import { splitText } from '../quote';
import type { Cents } from '@/contracts/common';
import type { Email } from '@/contracts/comms';

/* A mail written there is a mail of the company: the people inside hear of it, and the board of what is too big. */

const MULTIPLE: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  mn: 1e6,
  million: 1e6,
  b: 1e9,
  bn: 1e9,
  billion: 1e9
};

/** The largest sum of money somebody wrote down: '$1.2 billion', '350,000 dollars', '$40m'. */
export function largestSum(text: string): Cents {
  const sums = [
    ...text.matchAll(
      /(\$|\bUSD\s?)?\s?(\d[\d,]*(?:\.\d+)?)\s?(k|thousand|mn?|million|bn?|billion)?\b(\s?(?:dollars|USD))?/gi
    )
  ].flatMap(([, sign, digits, size, unit]) =>
    sign || unit ? Number(digits.replace(/,/g, '')) * (MULTIPLE[size?.toLowerCase() ?? ''] ?? 1) * 100 : []
  );
  return Math.max(0, ...sums.filter(Number.isFinite));
}

/** Words that bind whoever says them, as opposed to asking what something costs. */
const BINDS =
  /\b(we(?:'ll| will| agree| accept| commit| promise| guarantee| confirm)|i(?:'ll| will| agree| accept| commit| promise| guarantee| confirm)|agreed|deal|you have (?:my|our) word|count us in|go ahead)\b/i;

export function heard(item: Email): void {
  const account = item.accountId ? accountsState.get().accounts[item.accountId] : undefined;
  const role = roleOf(account);
  if (!role) return;
  const [, domain] = account!.email!.split('@');
  const outside = [...item.to, ...(item.cc ?? [])].filter(
    ({ email }) => !email.toLowerCase().endsWith(`@${domain}`)
  );
  if (!outside.length) return;
  const text = oneLine(splitText(item.text).body);
  const to = outside
    .slice(0, 2)
    .map(({ name, email }) => name || email)
    .join(' and ');
  const staff = tryService('hq')?.staff(role.companyId) ?? [];
  const near = staff.filter(
    ({ title, lead }) => lead || /assistant|legal|counsel|financ|chief of staff/i.test(title)
  );
  const sum = BINDS.test(text) ? largestSum(text) : 0;
  record({
    text: `${playerName()} wrote to ${to} for ${role.name}: "${text.slice(0, 230)}"`,
    who: [role.companyId, ...near.slice(0, 4).map(({ actorId }) => actorId)],
    weight: sum > role.aloneCents ? 0.6 : 0.25,
    at: item.at,
    key: `gco:${item.id}`
  });
  if (role.seated && sum > role.aloneCents)
    forTheBoard(
      role.companyId,
      item.at,
      `${playerName()} wrote to ${to} in the name of ${role.name} and named ${usd(sum, { compact: true })}, more than they may promise without the board (${usd(role.aloneCents, { compact: true })}): "${text.slice(0, 200)}"`,
      0.7
    );
}

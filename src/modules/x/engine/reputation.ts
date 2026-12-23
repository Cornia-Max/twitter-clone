import { clock, DAY, HOUR } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { finalMetrics } from './metrics';
import { accountById, playerAccounts } from './accounts';
import { postsBy } from './posts';
import { life, moderation, myId } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { Standing } from './impact';
import type { StoredAccount } from './types';

/** Attention fades within a day or two; what people think of you lingers for weeks. */
const ATTENTION_SPAN = 1.2 * DAY;
const OPINION_SPAN = 12 * DAY;

export interface Pulse {
  at: Ms;
  /** 0 nobody noticed .. 1 all over the platform. */
  weight: number;
  /** -1 furious .. 1 delighted. */
  mood: number;
}

export const buzzOf = (pulses: Pulse[], now: Ms): number =>
  1 -
  Math.exp(
    -2 *
      pulses.reduce(
        (sum, { at, weight }) => sum + (at <= now ? weight * Math.exp(-(now - at) / ATTENTION_SPAN) : 0),
        0
      )
  );

export function sentimentOf(pulses: Pulse[], now: Ms): number {
  let total = 0;
  let mass = 0.12; // An unknown is neither liked nor hated.
  for (const { at, weight, mood } of pulses) {
    if (at > now) continue;
    const w = weight * Math.exp(-(now - at) / OPINION_SPAN);
    total += w * mood;
    mass += w;
  }
  return clamp(total / mass, -1, 1);
}

/** Views on a log scale: 100 views are nothing, a million is the talk of the day. */
export const pulseWeight = (views: number): number => clamp((Math.log10(views + 1) - 2) / 4.5, 0, 1) ** 1.6;

export function addPulse(pulse: Pulse): void {
  if (pulse.weight > 0.001) life.set((s) => void s.pulses.push(pulse));
}

export const buzz = (): number => buzzOf(life.get().pulses, clock.now());
export const sentiment = (): number => sentimentOf(life.get().pulses, clock.now());

/** How much further X carries what subscribers write. */
const REACH = { basic: 1.2, premium: 1.6, plus: 2.2, org: 1.9 } as const;

/** Of those who follow a place so many come across what its head says on their own account. */
const LISTEN = 0.25;
function onlookersOf(account: StoredAccount | undefined): number {
  if (!account?.isPlayer || account.companyId || account.protected) return 0;
  const led = playerAccounts().map(({ companyId, followers }) => (companyId ? followers : 0));
  return Math.round(Math.max(0, ...led) * LISTEN);
}

export function standingOf(accountId: Id): Standing {
  const account = accountById(accountId);
  return {
    followers: account?.followers ?? 0,
    office: onlookersOf(account),
    verified: !!account && account.verified !== 'none',
    boost: account?.plan && REACH[account.plan],
    closed: account?.protected,
    buzz: buzz()
  };
}

const moodWord = (value: number): string =>
  value < -0.5
    ? 'hostile'
    : value < -0.15
      ? 'rather negative'
      : value < 0.15
        ? 'indifferent'
        : value < 0.5
          ? 'friendly'
          : 'very positive';

/** What everybody in the world can know about the player's X presence. */
export function xBrief(): string[] {
  const account = accountById(myId());
  if (!account) return [];
  const now = clock.now();
  const recent = postsBy(account.id, now).filter((p) => !p.repostOfId && now - p.createdAt < 7 * DAY);
  const best = [...recent].sort((a, b) => finalMetrics(b).views - finalMetrics(a).views)[0];
  const lines = [
    `Player on X: @${account.handle}, ${account.followers.toLocaleString('en-US')} followers${account.verified === 'none' ? '' : ', verified'}, ${recent.length} posts in the last week; public mood towards them: ${moodWord(sentiment())}.`
  ];
  if (best) {
    const { views, likes } = finalMetrics(best);
    lines.push(
      `Their most seen recent post (${Math.max(1, Math.round((now - best.createdAt) / HOUR))}h ago, ${views.toLocaleString('en-US')} views, ${likes} likes): "${best.text.replace(/\s+/g, ' ').slice(0, 200)}"`
    );
  }
  if (account.suspended) lines.push(`Their X account is suspended: ${account.suspended.reason}`);
  else if (account.locked) lines.push(`Their X account is temporarily locked: ${account.locked.reason}`);
  else if ((moderation.get().strikes[account.id] ?? []).some(({ at }) => now - at < 30 * DAY))
    lines.push('X recently removed one of their posts for breaking the rules.');
  return lines;
}

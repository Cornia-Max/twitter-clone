import { brainAvailable } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { chaos, clamp } from '@/kernel/rng';
import { onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { oneLine } from '@/brain/quote';
import { getPlayer, playerName } from '@/world/player';
import { castCrews, suited, TRADE_OF } from './crews';
import { look } from './look';
import { program } from './bounty';
import { allIncidents, openings, threats } from './state';
import type { Ms, Unsubscribe } from '@/contracts/common';
import type { Opening } from '@/contracts/security';
import type { Crew } from './state';

/* Now and then somebody looks around. How often depends on what there is to find and how many know of the player. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'threats.prowl': Record<string, never>;
  }
}

/** What is searched for by machines, whoever it belongs to. */
const MACHINES: Opening['kind'][] = ['leaked_key', 'open_ssh', 'open_notebook'];

/** Visits per day. An empty life with nothing open sees one in a month, a careless one several a day. */
export function pull(open: Opening[], followers: number, earned: number): number {
  const loot = open
    .filter(({ kind }) => kind !== 'public_address')
    .reduce((sum, { worth }) => sum + worth, 0);
  const seen = clamp(Math.log10(followers + 1) / 6, 0, 1);
  // Machines search the whole internet for keys and open ports, whoever they belong to: every new commit within minutes,
  // the addresses of all computers within days.
  const has = (...kinds: Opening['kind'][]): boolean => open.some(({ kind }) => kinds.includes(kind));
  const machines = has('leaked_key') ? 4 : has(...MACHINES) ? 0.5 : 0;
  return machines + clamp(0.03 + loot * (0.04 + seen * 0.2) + Math.min(0.3, earned / 1_000_000), 0.03, 1);
}

const rate = (): number => {
  const { crews } = threats.get();
  const paid = Object.values(crews).reduce(
    (sum, { role, earnedCents }) => (role === 'finder' ? sum : sum + earnedCents),
    0
  );
  return pull(openings(), tryService('social')?.me()?.followers ?? 0, paid);
};

function next(from: Ms): void {
  // Exponential distances: no rhythm to get used to.
  const days = -Math.log(1 - chaos.next()) / rate();
  schedule('threats.prowl', {}, { at: from + clamp(days, 0.02, 45) * DAY, key: 'threats.prowl' });
}

/** Something new to find makes the next visit come sooner. */
export function hurry(): void {
  const [waiting] = pendingTasks('threats.prowl');
  if (!waiting) return next(clock.now());
  const days = -Math.log(1 - chaos.next()) / rate();
  const at = clock.now() + clamp(days, 0.02, 45) * DAY;
  if (at < waiting.at) schedule('threats.prowl', {}, { at, key: 'threats.prowl' });
}

/** What a visitor sees, for their own decision. */
export function sight(crew: Crew, open: Opening[]): string {
  const honest = crew.role === 'finder' || crew.role === 'beggar';
  const fits = open.filter(({ kind }) => honest || crew.trades.includes(TRADE_OF[kind]));
  const past = allIncidents().filter(({ actorId }) => actorId === crew.actorId);
  return [
    `You came across ${playerName()} while looking around online. You are after: ${oneLine(crew.motive)}`,
    fits.length
      ? `What you see is open: ${fits
          .slice(0, 5)
          .map(({ what }) => oneLine(what))
          .join('; ')}.`
      : 'Nothing of theirs is open.',
    past.length > 0 &&
      `You have been here before: ${oneLine(past[0].end ?? `${past[0].kind.replace('_', ' ')}, still going`)}`,
    crew.earnedCents > 0 && 'They have paid you before.',
    honest && program()?.open && 'They have a bounty program on HackerOne.',
    'Try something, or leave it: your choice.'
  ]
    .filter(Boolean)
    .join(' ');
}

const LATE = 12 * HOUR;

export function startProwl(): Unsubscribe[] {
  if (!pendingTasks('threats.prowl').length) next(clock.now());
  return [
    onTask('threats.prowl', async (_, task) => {
      const now = clock.now();
      const agency = tryService('agency');
      if (!getPlayer() || !agency || !brainAvailable('ambient')) return { retryIn: 3 * HOUR };
      const open = await look(true);
      const kinds = open.map(({ kind }) => kind);
      const honest = (crew: Crew): boolean => crew.role === 'finder' || crew.role === 'beggar';
      let around = suited(kinds, task.at);
      // New faces when nobody fits, and sometimes anyway.
      if (kinds.length && (around.length < 2 || chaos.chance(0.12)))
        around = [...around, ...(await castCrews(kinds, task.at - 5 * DAY))];
      const fitting = around.filter(
        (crew) => honest(crew) || crew.trades.some((t) => kinds.some((kind) => TRADE_OF[kind] === t))
      );
      if (fitting.length) {
        // Those who once were paid come back first.
        // A key or an open port is found by those who search for nothing else.
        const machines = (crew: Crew): boolean =>
          !honest(crew) &&
          MACHINES.some((kind) => kinds.includes(kind) && crew.trades.includes(TRADE_OF[kind]));
        const crew = chaos.weighted(
          fitting.map((item) => ({
            item,
            weight:
              1 +
              Math.min(4, item.earnedCents / 50_000) +
              (honest(item) && program()?.open ? 1 : 0) +
              (machines(item) ? 5 : 0)
          }))
        );
        threats.set((s) => void (s.crews[crew.actorId] && (s.crews[crew.actorId].lastAt = now)));
        agency.stir({
          actorIds: [crew.actorId],
          about: sight(crew, open),
          within: chaos.int(5, 240) * MINUTE
        });
      }
      // After weeks away not everybody comes at once.
      next(now - task.at > LATE ? now : task.at);
    })
  ];
}

import { brainAvailable } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { chaos, clamp } from '@/kernel/rng';
import { onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { oneLine } from '@/brain/quote';
import { getPlayer, playerName } from '@/world/player';
import { castCrews, suited, TRADE_OF } from './crews';
import { caught, inUse } from './deeds';
import { look } from './look';
import { program, reportable } from './bounty';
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

const has = (open: Opening[], ...kinds: Opening['kind'][]): boolean =>
  open.some(({ kind }) => kinds.includes(kind));

/** How often a day a machine comes by: it reads every new commit within minutes, the addresses of all computers within days. */
function scans(open: Opening[]): number {
  const left = open.filter(({ id }) => !inUse(id));
  return has(left, 'leaked_key') ? 4 : has(left, ...MACHINES) ? 0.5 : 0;
}

/** Visits per day. An empty life with nothing open sees one in a month, a careless one several a day. */
export function pull(open: Opening[], followers: number, earned: number): number {
  const worth = open
    .filter(({ kind }) => kind !== 'public_address')
    .reduce((sum, { worth }) => sum + worth, 0);
  const seen = clamp(Math.log10(followers + 1) / 6, 0, 1);
  return scans(open) + clamp(0.03 + worth * (0.04 + seen * 0.2) + Math.min(0.3, earned / 1_000_000), 0.03, 1);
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
  // Whether somebody's login has a second step shows only to those who try it.
  const fits = honest(crew) ? reportable() : open.filter(({ kind }) => crew.trades.includes(TRADE_OF[kind]));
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
    honest(crew) && program()?.open && 'They have a bounty program on HackerOne.',
    'Try something, or leave it: your choice.'
  ]
    .filter(Boolean)
    .join(' ');
}

const honest = (crew: Crew): boolean => crew.role === 'finder' || crew.role === 'beggar';

const seenNow = (crew: Crew): void =>
  threats.set((s) => void (s.crews[crew.actorId] && (s.crews[crew.actorId].lastAt = clock.now())));

/** New faces, not oftener than every other day. */
async function newcomers(open: Opening[], at: Ms): Promise<Crew[]> {
  if (clock.now() - threats.get().castAt < 2 * DAY) return [];
  threats.set((s) => void (s.castAt = clock.now()));
  return castCrews(
    open.map(({ kind }) => kind),
    at - 5 * DAY
  );
}

/** One of the programs that search for nothing but keys and open ports comes by. Nobody looks at it unless it catches something. */
async function scan(open: Opening[], at: Ms): Promise<void> {
  const loose = (crew: Crew): Opening[] =>
    open.filter(({ kind }) => MACHINES.includes(kind) && crew.trades.includes(TRADE_OF[kind]));
  const owners = (from: Crew[]): Crew[] => from.filter((crew) => !honest(crew) && loose(crew).length);
  const known = owners(Object.values(threats.get().crews));
  const around = known.length
    ? known
    : owners(
        await newcomers(
          open.filter(({ kind }) => MACHINES.includes(kind)),
          at
        )
      );
  if (!around.length) return;
  const crew = chaos.pick(around);
  const got = await caught(loose(crew), crew.actorId, at);
  if (!got) return;
  seenNow(crew);
  tryService('agency')?.stir({
    actorIds: [crew.actorId],
    about: `Your program, which searches the net day and night, has caught something at ${playerName()}: ${oneLine(got.trace[0]?.text ?? `${got.target}.`)} What becomes of it is up to you.`,
    within: chaos.int(5, 240) * MINUTE,
    pressing: true
  });
}

/** Somebody looks in themselves. */
async function visit(open: Opening[], at: Ms): Promise<void> {
  const kinds = open.map(({ kind }) => kind);
  let around = suited(kinds, at);
  // New faces when nobody fits, and sometimes anyway.
  if (kinds.length && (around.length < 2 || chaos.chance(0.12)))
    around = [...around, ...(await newcomers(open, at))];
  const fitting = around.filter(
    (crew) => honest(crew) || crew.trades.some((t) => kinds.some((kind) => TRADE_OF[kind] === t))
  );
  if (!fitting.length) return;
  // Those who once were paid come back first.
  const crew = chaos.weighted(
    fitting.map((item) => ({
      item,
      weight: 1 + Math.min(4, item.earnedCents / 50_000) + (honest(item) && program()?.open ? 1 : 0)
    }))
  );
  seenNow(crew);
  tryService('agency')?.stir({
    actorIds: [crew.actorId],
    about: sight(crew, open),
    within: chaos.int(5, 240) * MINUTE
  });
}

const LATE = 12 * HOUR;

export function startProwl(): Unsubscribe[] {
  if (!pendingTasks('threats.prowl').length) next(clock.now());
  return [
    onTask('threats.prowl', async (_, task) => {
      const now = clock.now();
      if (!getPlayer() || !tryService('agency') || !brainAvailable('ambient')) return { retryIn: 3 * HOUR };
      const open = await look(true);
      if (chaos.chance(scans(open) / rate())) await scan(open, task.at);
      else await visit(open, task.at);
      // After weeks away not everybody comes at once.
      next(now - task.at > LATE ? now : task.at);
    })
  ];
}

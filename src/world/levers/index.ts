import { BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { onTask, waitedFor } from '@/kernel/scheduler';
import { gripOf } from './grips';
import { around } from './around';
import { comesOut, describe, lift, untilWhen } from './hold';
import { rule, tell } from './law';
import { turn } from './mind';
import { placeOf } from './places';
import { startLooks } from './open';
import { startLeverPowers } from './powers';
import { startRules } from './rules';
import { startSuppliers } from './suppliers';
import { domainOf, isMine } from './reach';
import { productsOf } from './ties';
import { holdById, levers } from './state';
import type { ProductOutage } from '@/contracts/status';
import type { Ms, Unsubscribe } from '@/contracts/common';

export { heldUp, holdsAt, levers, useHeld } from './state';
export { APP_STORE, downAt, failingWith, linesAt, placeOf } from './places';
export { givenBack } from './suppliers';
export { accountKey } from './reach';
export type { Fight, Hold } from './types';

const STATUS_PAGES: Record<string, string> = {
  'anthropic.com': 'https://status.claude.com/',
  'openai.com': 'https://status.openai.com/',
  'x.ai': 'https://status.x.ai/'
};

/** What people run into themselves. A delivery that comes later is no trouble at anybody's screen. */
const FELT = new Set([
  'sign_in',
  'apple_sign_in',
  'store_app',
  'ios_app',
  'safe_browsing',
  'model',
  'site',
  'server',
  'repo',
  'x_account',
  'domain',
  'cloud',
  'machine',
  'video',
  'workspace'
]);

/** For those who play the people in the middle, see src/modules/watch. */
export function heldOutages(since: Ms, now: Ms = clock.now()): ProductOutage[] {
  return levers.get().holds.flatMap((hold): ProductOutage[] => {
    const end = hold.around?.at ?? hold.endedAt ?? (hold.until <= now ? hold.until : undefined);
    if (!FELT.has(hold.grip) || hold.rule || hold.from > now || (end !== undefined && end < since)) return [];
    const domain = domainOf(hold.on);
    if (!domain) return [];
    const product = productsOf(domain)[0];
    const statusUrl = STATUS_PAGES[domain];
    return [
      {
        id: `held:${hold.id}`,
        domain,
        name: product?.name ?? hold.onName,
        // The page of the reports shows what stands before "Affected".
        what: `${describe(hold)}. ${hold.byName} decided it and says: "${hold.said}". Affected: only this. It is no failure.${hold.grip === 'sign_in' ? ` Whoever tries sees Google’s page "${hold.mode === 'off' ? 'Access blocked: Authorization Error' : 'Sign in with Google temporarily disabled for this app'}"; email and other ways in still work.` : ` Where it shows: ${placeOf(hold).text}`}`,
        from: hold.from,
        ...(end !== undefined && { endedAt: end }),
        ...(statusUrl && { statusUrl }),
        said: [
          { at: hold.at, text: `${hold.byName}: ${hold.said}` },
          ...(hold.answer ? [{ at: hold.answer.at, text: hold.answer.text }] : [])
        ]
      }
    ];
  });
}

/** No key, no money, no network: somebody decides later, and not for ever. */
const later = (error: unknown, waited: Ms): { retryIn: Ms } | undefined => {
  if (error instanceof BrainError && error.problem !== 'refused' && waited < 3 * DAY)
    return { retryIn: 15 * MINUTE };
  if (error instanceof BrainError) return undefined;
  throw error;
};

export function startLevers(): Unsubscribe[] {
  return [
    startLeverPowers(),
    ...startRules(),
    ...startSuppliers(),
    startLooks(),
    // Whoever runs a company hears of it from their own people, whether the other side has written or not.
    bus.on('levers.changed', ({ hold, on, at }) => {
      if (!on || hold.rule || !isMine(hold.on) || isMine(hold.by)) return;
      tell(
        hold.on,
        `${hold.byName} holds up ${hold.thing}`,
        `${describe(hold)}.\n\n${hold.byName} says: "${hold.said}"\n\nIt lasts ${untilWhen(hold)}${hold.open ? '' : ', unless they do so earlier'}.${hold.notice && hold.notice !== hold.said ? `\n\nThe letter that came with it:\n"${hold.notice}"` : ''}\n\nWhere it shows: ${placeOf(hold).text}\n\nIn the console under Leverage you can write to them, take an offer, use something of ours, let our engineers look for a way round it, or take it to a court or an authority.`,
        at
      );
    }),
    onTask('levers.begin', ({ holdId }, { at }) => {
      const hold = holdById(holdId);
      if (hold && !hold.endedAt) bus.emit('levers.changed', { hold, on: true, at });
    }),
    onTask('levers.end', ({ holdId }, { at }) => {
      const hold = holdById(holdId);
      if (hold) lift(holdId, `The time ${hold.byName} had set for it was over.`, at);
    }),
    onTask('levers.leak', ({ holdId }, { at }) => comesOut(holdId, at)),
    onTask('levers.around', ({ fightId, by }, { at }) => around(fightId, by, at)),
    onTask('levers.turn', async ({ fightId, by }, task) => {
      try {
        await turn(fightId, by, task.at);
      } catch (error) {
        return later(error, waitedFor(task));
      }
    }),
    onTask('levers.rule', async ({ fightId, by, where, about, caseId }, task) => {
      try {
        await rule(fightId, by, where, about, task.at, caseId);
      } catch (error) {
        return later(error, waitedFor(task));
      }
    })
  ];
}

export { gripOf };

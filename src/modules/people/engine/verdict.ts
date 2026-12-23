import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { onTask, pendingTasks, schedule, waitedFor } from '@/kernel/scheduler';
import { actorCard, getActor, noteAbout } from '@/world/actors';
import { inHomeTime, worldBrief } from '@/world/brief';
import { record } from '@/world/journal';
import { playerName } from '@/world/player';
import { seesBooks } from './facts';
import { investable, openDeal, pass, putOffer, readRound, readSafe } from './investors';
import { situationOf } from './situation';
import { memberOf, members, threads } from './state';
import { receive, transcriptOf } from './threads';
import type { Id, Unsubscribe } from '@/contracts/common';

/* Talks with somebody who has money do not go on for ever: once the questions are asked there is a day on which they decide. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'people.verdict': { investorId: Id };
  }
}

const ENOUGH = 4;
const AGAIN = 45 * DAY;

const VERDICT = `You are one investor on the day the decision about a company is made: an angel at the kitchen table, a fund in the Monday meeting where the partners ask what they are waiting for. The questions are over. What the founder answered is answered, what is still unclear is a risk that has its price, and small open matters go into the contract as a condition. "Later" and "when I have seen one more thing" are not on the table today.
Most companies are passed on, for a reason that has to do with the business, the founder or the price. Some are not, because the numbers are better than nearly everything else this person has seen this quarter, and somebody else will otherwise get the place. Weigh it as this person would: what they put money into, what they have at stake, what the founder is like to deal with, what the numbers are worth.
in: true or false.
For yes, terms that suit them, not the founder: people with money start low. instrument "safe" with a cap, or "priced" with a valuation before the money (only funds do that). conditions: what has to be in the paper, empty when nothing.
message: what they write to the founder on LinkedIn today, in their own voice, short. Yes: what they offer, and that the paper comes by DocuSign. No: the real reason, without comfort and without asking for anything.`;

const written = (id: Id): number =>
  (threads.get().byId[id]?.messages ?? []).filter(({ from }) => from === 'actor').length;

function plan(id: Id): void {
  const investor = memberOf(id)?.investor;
  if (!investor || investor.status === 'invested' || openDeal(id) || investable()) return;
  if (written(id) < ENOUGH || !seesBooks(id)) return;
  if (investor.decidedAt && clock.now() - investor.decidedAt < AGAIN) return;
  const key = `verdict:${id}`;
  if (pendingTasks('people.verdict').some((task) => task.key === key)) return;
  schedule('people.verdict', { investorId: id }, { in: rng(`${key}:${written(id)}`).float(1, 4) * DAY, key });
}

export const startVerdicts = (): Unsubscribe[] => [
  bus.on('linkedin.sent', ({ actorId }) => plan(actorId)),
  onTask('people.verdict', async ({ investorId }, task) => {
    const actor = getActor(investorId);
    const investor = memberOf(investorId)?.investor;
    if (!actor || !investor || investor.status === 'invested' || openDeal(investorId) || investable()) return;
    if (!brainAvailable('react')) return waitedFor(task) > 7 * DAY ? undefined : { retryIn: 3 * HOUR };
    try {
      const { minCents, maxCents } = investor;
      const verdict = await brain.json({
        task: 'people.verdict',
        lane: 'react',
        effort: 'medium',
        system: VERDICT,
        maxTokens: 1500,
        prompt: [
          worldBrief({ news: 0 }),
          `<investor>\n${actorCard(actor)}\n${situationOf(actor)}\n</investor>`,
          `<conversation>\n${transcriptOf(investorId)
            .map(
              ({ from, at, text }) =>
                `[${inHomeTime(at, { month: 'short', day: 'numeric' })}] ${from === 'player' ? playerName() : actor.name}: ${oneLine(text).slice(0, 700)}`
            )
            .join('\n')}\n</conversation>`,
          `Today is the day. Their checks: $${minCents / 100} to $${maxCents / 100}.`
        ].join('\n'),
        schema: z.object({
          because: z.string().describe('what tips it for them, for themselves, one or two sentences'),
          in: z.boolean(),
          terms: z
            .object({
              instrument: z.enum(['safe', 'priced']),
              amount_usd: z.number(),
              cap_or_pre_money_usd: z.number(),
              discount_percent: z.number().describe('SAFE only, 0 for none'),
              pool_percent: z.number().describe('priced round only, 0 for none'),
              board_seat: z.boolean().describe('priced round only'),
              conditions: z.string()
            })
            .nullable(),
          message: z.string()
        })
      });
      const { terms } = verdict;
      const priced =
        terms?.instrument === 'priced' &&
        (investor.kind === 'venture capital' || investor.kind === 'seed fund');
      const amount = terms ? Math.round(clamp(terms.amount_usd, minCents / 100, maxCents / 100)) : 0;
      const value = terms ? Math.round(terms.cap_or_pre_money_usd) : 0;
      const conditions = terms?.conditions.trim();
      const text = [
        priced ? `pre-money $${value}` : `cap $${value}`,
        !priced && terms && terms.discount_percent > 0 && `discount ${terms.discount_percent}%`,
        priced && terms.pool_percent > 0 && `pool ${terms.pool_percent}%`,
        priced && terms.board_seat && 'board seat'
      ]
        .filter(Boolean)
        .join(', ')
        .concat(conditions ? `. Conditions: ${conditions}` : '.');
      if (verdict.in && typeof (priced ? readRound : readSafe)(amount, text) === 'string')
        return { retryIn: HOUR };
      members.set((s) => {
        const own = s.byId[investorId]?.investor;
        if (own) own.decidedAt = task.at;
      });
      const why = verdict.because.trim();
      const done = verdict.in
        ? putOffer(investorId, priced ? 'priced' : 'safe', amount, text, task.at)
        : pass(investorId, why);
      noteAbout(investorId, verdict.in ? `${done} ${why}` : done, 0);
      record({ text: done, who: [investorId], weight: 0.4, at: task.at });
      receive(investorId, verdict.message, task.at);
    } catch (error) {
      if (error instanceof BrainError && waitedFor(task) < 7 * DAY) return { retryIn: HOUR };
      throw error;
    }
  })
];

import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { onTask, pendingTasks, schedule, waitedFor } from '@/kernel/scheduler';
import { actorCard, getActor, noteAbout } from '@/world/actors';
import { endAgreement } from '@/world/agreements';
import { inHomeTime, worldBrief } from '@/world/brief';
import { mail } from '@/world/comms';
import { record } from '@/world/journal';
import { playerName } from '@/world/player';
import { seesBooks } from './facts';
import { editDeal, investable, openDeal, pass, putOffer, readRound, readSafe, stepsOf } from './investors';
import { situationOf } from './situation';
import { funding, investors, memberOf, members, threads } from './state';
import { receive, transcriptOf } from './threads';
import type { Actor } from '@/contracts/actors';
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

const WIRE = `The contract is signed and today the money would go out. You are the investor and look whether what you asked for in the conditions is there.
decision: "send" when it is there or near enough, or when it was promised for later and later has not come; people do not lose a deal they want over a piece of paper that does not exist. "hold" when something that matters and that the founder can really bring is missing. "drop" when what came shows that something is wrong, or the founder plays games.
A condition is not new: nothing is added today that is not in the contract.
because: one short sentence for the closing list, as a fact ("the bank's confirmation of the payment to J. Ortiz is missing").
message: what they write to the founder on LinkedIn about it, in their own voice, short; null when they have said the same already.`;
const HOLDS = 3;

const written = (id: Id): number =>
  (threads.get().byId[id]?.messages ?? []).filter(({ from }) => from === 'actor').length;

/** What went between them by mail; papers usually come that way. */
function mailsWith(actor: Actor): string {
  const address = actor.handles.email?.toLowerCase();
  if (!address) return '';
  return mail
    .get()
    .items.filter(
      ({ from, to }) =>
        from.email.toLowerCase() === address || to.some(({ email }) => email.toLowerCase() === address)
    )
    .sort((a, b) => a.at - b.at)
    .slice(-5)
    .map(
      ({ from, subject, text, attachments, at }) =>
        `[${inHomeTime(at, { month: 'short', day: 'numeric' })}] ${from.name}: ${oneLine(subject)}. ${oneLine(text ?? '').slice(0, 900)}${attachments?.length ? ` [attached: ${attachments.map(({ name }) => name).join(', ')}]` : ''}`
    )
    .join('\n');
}
const talkOf = (actor: Actor): string => {
  const mails = mailsWith(actor);
  return [
    `<conversation>\n${transcriptOf(actor.id)
      .map(
        ({ from, at, text }) =>
          `[${inHomeTime(at, { month: 'short', day: 'numeric' })}] ${from === 'player' ? playerName() : actor.name}: ${oneLine(text).slice(0, 700)}`
      )
      .join('\n')}\n</conversation>`,
    mails && `<mails>\n${mails}\n</mails>`
  ]
    .filter(Boolean)
    .join('\n');
};

function plan(id: Id): void {
  const held = openDeal(id);
  // What they were waiting for may be in the message.
  if (held?.held)
    schedule(
      'people.wire',
      { dealId: held.id },
      { in: rng(`${held.id}:${clock.now()}`).float(2, 20) * HOUR, key: `wire:${held.id}` }
    );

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
  bus.on('mail.sent', ({ to }) => {
    const addresses = new Set(to.map(({ email }) => email.toLowerCase()));
    for (const { actor } of investors())
      if (addresses.has(actor.handles.email?.toLowerCase() ?? '')) plan(actor.id);
  }),
  onTask('people.wire', async ({ dealId }, task) => {
    const deal = funding.get().deals.find(({ id }) => id === dealId);
    const actor = deal && getActor(deal.investorId);
    if (!actor || deal.status !== 'signed') return;
    if (!brainAvailable('react')) return waitedFor(task) > 7 * DAY ? undefined : { retryIn: 3 * HOUR };
    const times = (deal.held?.times ?? 0) + 1;
    try {
      const { decision, because, message } = await brain.json({
        task: 'people.wire',
        lane: 'react',
        system: WIRE,
        maxTokens: 700,
        prompt: [
          worldBrief({ news: 0 }),
          `<investor>\n${actorCard(actor)}\n${situationOf(actor)}\n</investor>`,
          `<conditions>\n${oneLine(deal.conditions ?? '')}\n</conditions>`,
          talkOf(actor),
          deal.held
            ? `They have held the money since ${inHomeTime(deal.held.at, { month: 'long', day: 'numeric' })}: ${deal.held.because}${times > HOLDS ? ' It has waited long enough: today it goes out or they are out.' : ''}`
            : ''
        ].join('\n'),
        schema: z.object({
          because: z.string(),
          decision: z.enum<('send' | 'hold' | 'drop')[]>(
            times > HOLDS ? ['send', 'drop'] : ['send', 'hold', 'drop']
          ),
          message: z.string().nullable()
        })
      });
      if (decision === 'hold') {
        editDeal(
          dealId,
          (d) => void (d.held = { at: d.held?.at ?? task.at, because: because.trim(), times })
        );
        schedule('people.wire', { dealId }, { at: task.at + 3 * DAY, key: `wire:${dealId}` });
      } else if (decision === 'send') {
        editDeal(dealId, (d) => void (d.released = true));
        schedule(
          'people.closing',
          { dealId, step: stepsOf(deal).length - 1 },
          { at: task.at, key: `closing:${dealId}` }
        );
      } else {
        editDeal(dealId, (d) => void (d.status = 'dead'));
        endAgreement(
          deal.agreementId,
          'terminated',
          `${actor.name} did not send the money: ${because.trim()}`,
          task.at
        );
        const done = pass(actor.id, because.trim());
        noteAbout(actor.id, done, -8);
        record({ text: done, who: [actor.id], weight: 0.5, at: task.at });
      }
      if (message?.trim()) receive(actor.id, message.trim(), task.at);
    } catch (error) {
      if (error instanceof BrainError && waitedFor(task) < 7 * DAY) return { retryIn: HOUR };
      throw error;
    }
  }),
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
          talkOf(actor),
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

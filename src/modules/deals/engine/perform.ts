import { brain, brainAvailable, BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { cancelTask, onTask, pendingTasks, schedule, waitedFor } from '@/kernel/scheduler';
import { actorCard, getActor, noteAbout, strikesOf } from '@/world/actors';
import { agreements, getAgreement, isStanding } from '@/world/agreements';
import { worldBrief } from '@/world/brief';
import { deliverEmail } from '@/world/comms';
import { enact } from '@/world/deeds';
import { recall, record } from '@/world/journal';
import { hurried } from '@/world/pace';
import { z } from 'zod';
import { fulfil, say } from './deliver';
import { DEALS, stateOf, writesFrom } from './parties';
import type { Actor } from '@/contracts/actors';
import type { Agreement, Obligation } from '@/contracts/agreements';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Task } from '@/kernel/scheduler';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The other side thinks about something it owes. `round` counts how often it had to be asked. */
    'deals.decide': { id: Id; obligationId: Id; dueAt: Ms; round: number };
    /** The moment they really do it. */
    'deals.do': { id: Id; obligationId: Id; attempt: number };
  }
}

const decideKey = (id: Id, obligationId: Id): string => `decide:${id}:${obligationId}`;
const doKey = (id: Id, obligationId: Id): string => `do:${id}:${obligationId}`;
/** After an absence nobody writes letters about last month; what happened then is settled by the dice. */
const PAST: Ms = 3 * DAY;

/** Duties that somebody has to sit down for, in time before they are due. */
function lead({ check, dueAt = 0, everyMs }: Obligation, now: Ms): Ms {
  const usual = check?.kind === 'hardware' ? 3 * DAY : check?.kind === 'website' ? 2 * DAY : 30 * HOUR;
  return Math.min(usual, (everyMs ?? Infinity) / 2, Math.max(0, dueAt - now) / 2);
}

/** Paid GPUs and credits: nobody at a cloud sits down for that, an order goes through as soon as the money is there. */
const isOrder = ({ obligations }: Agreement, { check, after }: Obligation): boolean =>
  (check?.kind === 'compute' || check?.kind === 'credits') &&
  obligations.some((o) => o.id === after?.id && o.by === 'player' && o.check?.kind === 'payment');

/** "On the partner row after three months of live use" is a condition both signed, and no date to be early for. */
const NOT_BEFORE =
  /\b(after|not before|no earlier than|once|following)\b[^.;]{0,30}\b(days?|weeks?|months?|quarters?|years?)\b/i;

/** Whoever has asked others not to keep them waiting does not wait for the last day of a contract to see its page. */
const soon = ({ check, everyMs, text }: Obligation): boolean =>
  hurried() &&
  !everyMs &&
  !NOT_BEFORE.test(text) &&
  (!check || ['website', 'x_post', 'introduction', 'credits'].includes(check.kind));

/** Plans what the other side has to do next. Called whenever a contract changes; safe to call again. */
export function planPerformance(agreement: Agreement, at: Ms = clock.now()): void {
  if (agreement.owner !== DEALS) return;
  const { id, status, obligations } = agreement;
  for (const duty of obligations) {
    if (duty.by !== 'counterparty' || isStanding(duty)) continue;
    const active = status === 'signed' && (duty.status === 'open' || duty.status === 'missed');
    if (!active) {
      cancelTask(decideKey(id, duty.id));
      cancelTask(doKey(id, duty.id));
      continue;
    }
    if (duty.status !== 'open' || !duty.dueAt) continue;
    const { dueAt } = duty;
    if (pendingTasks('deals.do').some(({ key }) => key === doKey(id, duty.id))) continue;
    schedule(
      'deals.decide',
      { id, obligationId: duty.id, dueAt, round: 0 },
      {
        at: isOrder(agreement, duty) || soon(duty) ? at : Math.max(at, dueAt - lead(duty, at)),
        key: decideKey(id, duty.id)
      }
    );
  }
}

/** The player asked for it, formally or not: they have to make up their mind again. */
export function askAgain(id: Id, obligationId: Id, within: Ms = 2 * DAY, at: Ms = clock.now()): void {
  if (pendingTasks('deals.do').some(({ key }) => key === doKey(id, obligationId))) return;
  const known = pendingTasks('deals.decide').find(({ key }) => key === decideKey(id, obligationId));
  schedule(
    'deals.decide',
    { id, obligationId, dueAt: at + within, round: (known?.payload.round ?? 0) + 1 },
    { at: at + Math.min(HOUR, within / 4), key: decideKey(id, obligationId) }
  );
}

/** How likely they simply do what they signed, 0.35..0.95. */
export function reliability(actor: Actor): number {
  const { sentiment } = actor.relation;
  const institution = actor.kind === 'persona' ? 0 : 0.06;
  return clamp(0.76 + institution + sentiment / 400 - strikesOf(actor) * 0.05, 0.35, 0.95);
}

const theirDefault = (agreement: Agreement): Obligation[] =>
  agreement.obligations.filter(({ by, status }) => by === 'player' && status === 'missed');

const MIND = `Somebody signed a contract and one of their duties is due. You decide, as them, whether they really do it. "luck" is how smoothly things go on their side right now, 0 (everything goes wrong) to 100: with a low number something of their own gets in the way that fits who they are: cash, priorities, a reorganisation, somebody on holiday, a changed mind, cold feet, a better offer, a grudge. Below 25 they usually do not do it unless pressed. If the player is in default themselves, most people hold back until that is put right and say so.
does: "on_time", "late" (daysLate says by how much, 1 to 30) or "not".
why: the true reason, one sentence, for them only.
mail: what they write to the player about it, plain text with greeting and sign-off, or null when they say nothing. When things go well there is nothing to write. When they are late, some warn, some make excuses, some stay silent until asked. They never promise what they do not intend.
instead: something else they decide to do about this deal by themselves, in one factual sentence, or null. Usually null.`;

const Decision = z.object({
  does: z.enum(['on_time', 'late', 'not']),
  daysLate: z.number(),
  why: z.string(),
  mail: z.string().nullable(),
  instead: z.string().nullable()
});

const planDo = (id: Id, obligationId: Id, at: Ms): void =>
  void schedule('deals.do', { id, obligationId, attempt: 0 }, { at, key: doKey(id, obligationId) });

async function decide(actor: Actor, agreement: Agreement, duty: Obligation, luck: number, round: number) {
  const late = duty.status === 'missed';
  return brain.json({
    task: 'deals.perform',
    lane: 'react',
    system: MIND,
    prompt: [
      worldBrief({ news: 3 }),
      `<who>\n${actorCard(actor)}\n</who>`,
      `<contract>\n${stateOf(agreement)}\n</contract>`,
      `<remembered>\n${recall({ actorId: actor.id, about: `${agreement.title} ${duty.text}`, limit: 8 }).join('\n')}\n</remembered>`,
      theirDefault(agreement).length > 0 &&
        `The player is in default: ${theirDefault(agreement)
          .map(({ text }) => text)
          .join('; ')}`,
      `Their duty: ${duty.text}`,
      late
        ? `It was due on ${new Date(duty.dueAt ?? 0).toLocaleDateString('en-US')} and is overdue.${duty.cureBy ? ` The player has formally demanded it by ${new Date(duty.cureBy).toLocaleDateString('en-US')} and can then end the contract and claim damages.` : ''}`
        : `Due: ${new Date(duty.dueAt ?? 0).toLocaleDateString('en-US')}`,
      round > 0 && `The player had to ask for it ${round === 1 ? 'once' : `${round} times`}.`,
      `Luck: ${Math.round(luck * 100)}`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: Decision
  });
}

async function onDecide(
  { id, obligationId, dueAt, round }: { id: Id; obligationId: Id; dueAt: Ms; round: number },
  at: Ms,
  waited: Ms
) {
  const agreement = getAgreement(id);
  const duty = agreement?.obligations.find((o) => o.id === obligationId);
  const actor = agreement && getActor(agreement.counterpartyId);
  if (agreement?.status !== 'signed' || !duty || !actor || duty.status === 'met' || duty.status === 'waived')
    return;
  const roll = rng(`perform:${duty.id}:${duty.done ?? 0}:${round}`);
  const luck = roll.next();
  const sold = isOrder(agreement, duty);
  const sure = sold ? 1 : reliability(actor) + (duty.cureBy ? 0.1 : 0) + Math.min(round, 2) * 0.03;
  const window = Math.min(Math.max(0, dueAt - at), soon(duty) ? 2 * MINUTE : sold ? 10 * MINUTE : Infinity);
  if (luck < sure && !theirDefault(agreement).length)
    return planDo(id, obligationId, at + window * roll.float(0.15, 0.95));

  const now = clock.now();
  if (now - at > PAST || waited > 14 * DAY) {
    // Six of seven who are late still do it.
    if (roll.chance(0.86)) planDo(id, obligationId, dueAt + roll.float(0.5, 9) * DAY);
    return;
  }
  if (!brainAvailable('react')) return { retryIn: 20 * MINUTE };
  const choice = await decide(actor, agreement, duty, (1 - luck) / Math.max(0.05, 1 - sure), round);
  if (choice.does === 'on_time') planDo(id, obligationId, at + window * roll.float(0.3, 0.95));
  else if (choice.does === 'late')
    planDo(id, obligationId, Math.max(at, dueAt) + clamp(choice.daysLate, 0.5, 30) * DAY);
  record({
    text: `${actor.name} ${choice.does === 'not' ? 'decided not to do' : choice.does === 'late' ? 'is late with' : 'went ahead with'} what "${agreement.title}" asks of them (${duty.text}): ${choice.why}`,
    who: [actor.id],
    weight: choice.does === 'on_time' ? 0.1 : 0.35,
    mine: false,
    at
  });
  if (choice.mail?.trim()) say(actor, agreement, choice.mail.trim(), Math.max(at, now - HOUR));
  if (choice.instead?.trim()) await enact(actor.id, choice.instead.trim(), { because: choice.why, at });
}

/** After that they try once a day: what a contract promises is owed until it is there or the contract is over. */
const ATTEMPTS = 12;

const ADMIT = `Somebody promised something in a contract, wanted to do it, and it has not worked. They now tell the player, unasked. One short plain mail with greeting and sign-off, in their own tone: what exactly is not there yet, the true reason as given, in words a customer understands, and what they do next. If it can never work, they say so and offer to settle it another way that is worth the same. They claim nothing as done, and invent no other reason and no date they cannot know.`;

async function admit(actor: Actor, agreement: Agreement, duty: Obligation, reason: string, at: Ms) {
  if (!brainAvailable('react')) return;
  const { mail } = await brain.json({
    task: 'deals.admit',
    lane: 'react',
    system: ADMIT,
    prompt: [
      `<who>\n${actorCard(actor)}\n</who>`,
      `<contract>\n${stateOf(agreement)}\n</contract>`,
      `What has not worked: ${duty.text}`,
      `The reason: ${reason}`
    ].join('\n'),
    schema: z.object({ mail: z.string() })
  });
  if (mail.trim()) say(actor, agreement, mail.trim(), at);
}

async function onDo({ id, obligationId, attempt }: { id: Id; obligationId: Id; attempt: number }, at: Ms) {
  const agreement = getAgreement(id);
  const duty = agreement?.obligations.find((o) => o.id === obligationId);
  const actor = agreement && getActor(agreement.counterpartyId);
  if (agreement?.status !== 'signed' || !duty || !actor || duty.status === 'met' || duty.status === 'waived')
    return;
  const result = await fulfil(actor, agreement, duty, at);
  if ('done' in result) {
    noteAbout(actor.id, null, 0.5, 1);
    record({ text: `${result.done} ("${agreement.title}").`, who: [actor.id], weight: 0.3, mine: true, at });
    return;
  }
  const reason = 'impossible' in result ? result.impossible : result.wait;
  // Nothing is dropped without a word: the player hears why it is not there, and it stays owed.
  if (duty.check?.kind !== 'payment' && ('impossible' in result || attempt === 1 || attempt === ATTEMPTS))
    await admit(actor, agreement, duty, reason, at);
  if ('impossible' in result) return;
  if (duty.check?.kind === 'payment' && attempt === 0)
    deliverEmail({
      from: { name: agreement.counterpartyName, email: agreement.counterpartyEmail ?? writesFrom(actor) },
      actorId: actor.id,
      subject: `Payment under "${agreement.title}": bank details needed`,
      text: `We tried to send the payment due under "${agreement.title}", but there is no bank account on file for you. We will try again as soon as there is one.\n\n${agreement.counterpartyName}`,
      at
    });
  schedule(
    'deals.do',
    { id, obligationId, attempt: attempt + 1 },
    {
      in: attempt >= ATTEMPTS ? DAY : duty.check?.kind === 'payment' ? 8 * HOUR : 3 * HOUR,
      key: doKey(id, obligationId)
    }
  );
}

const patient = async <T extends { id: Id }>(
  work: (payload: T, at: Ms, waited: Ms) => Promise<void | { retryIn: Ms }>,
  payload: T,
  task: Task
): Promise<void | { retryIn: Ms }> => {
  try {
    return await work(payload, task.at, waitedFor(task));
  } catch (error) {
    if (error instanceof BrainError && waitedFor(task) < 21 * DAY) return { retryIn: 20 * MINUTE };
    throw error;
  }
};

export function startPerforming(): Unsubscribe[] {
  // Contracts signed before this version of the app knew how to keep them.
  for (const agreement of Object.values(agreements.get().items))
    if (agreement.status === 'signed') {
      const waiting = agreement.obligations.some((duty) =>
        [...pendingTasks('deals.decide'), ...pendingTasks('deals.do')].some(
          ({ payload }) => payload.obligationId === duty.id
        )
      );
      if (!waiting) planPerformance(agreement);
    }
  return [
    onTask('deals.decide', (payload, task) => patient(onDecide, payload, task)),
    onTask('deals.do', (payload, task) => patient(onDo, payload, task))
  ];
}

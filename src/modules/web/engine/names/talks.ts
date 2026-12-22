import { BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { cancelTask, isScheduled, onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { converse, getActor, noteAbout } from '@/world/actors';
import { deliverEmail, greeting, handleMailTo } from '@/world/comms';
import { inHomeTime } from '@/world/brief';
import { record } from '@/world/journal';
import { charge, usd } from '@/world/money';
import { playerName } from '@/world/player';
import { registrations } from '../state';
import { delegationOf, labelPrice } from './appraise';
import { handoverTime, holderOf } from './holders';
import { move } from './moves';
import { commissionFor, CONTACT_FEE, costOf, isOver, names } from './state';
import type { Ability, PlannedAction } from '@/contracts/actors';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { Holder, Talk, TalkLine } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The owner opens what the broker sent. */
    'web.names.read': { talkId: Id };
    /** Nobody wrote: they come back to it by themselves, in their own time even when answers are hurried. */
    'web.names.again': { talkId: Id };
    'web.names.answer': {
      talkId: Id;
      messages: string[];
      actions: PlannedAction[];
      /** The offer they answered. */
      offerCents: Cents;
      ends: boolean;
    };
    'web.names.silent': { talkId: Id };
    'web.names.unpaid': { talkId: Id };
  }
}

export const BROKER = 'DomainAgents';
const MAILBOX = 'offers@domainagents.com';
const PAY_WITHIN = 5 * DAY;
const SILENCE = 7 * DAY;
const MOST_RETURNS = 2;

const talkOf = (id: Id): Talk | undefined => names.get().talks[id];
const change = (id: Id, edit: (talk: Talk) => void): void =>
  names.set((s) => {
    if (s.talks[id]) edit(s.talks[id]);
  });
const say = (id: Id, from: TalkLine['from'], text: string, at: Ms = clock.now(), cents?: Cents): void =>
  change(
    id,
    (t) => void t.lines.push({ id: newId('line'), from, text, at, ...(cents !== undefined && { cents }) })
  );

export const offerUrl = (id: Id): string => `https://www.namecheap.com/domains/offers/?id=${id}`;
const day = (at: Ms): string => inHomeTime(at, { month: 'long', day: 'numeric' });

function letter(talk: Talk, subject: string, text: string, at: Ms = clock.now()): void {
  deliverEmail({
    from: { name: BROKER, email: MAILBOX },
    subject,
    text: `${greeting()}\n\n${text}\n\nYour negotiation for ${talk.name}: ${offerUrl(talk.id)}`,
    category: 'updates',
    threadId: `names-${talk.id}`,
    at
  });
}

/** The negotiation about a name that is still going on, or the last one. */
export const talkAbout = (name: string): Talk | undefined =>
  Object.values(names.get().talks)
    .filter((t) => t.name === name)
    .sort((a, b) => Number(isOver(a)) - Number(isOver(b)) || b.openedAt - a.openedAt)[0];

/* ---------------------------------------------------- the buyer ---------------------------------------------------- */

/** Pays the broker for reaching the owner and sends the first offer. Returns the negotiation or what went wrong. */
export function makeOffer(name: string, cents: Cents, words: string, source: PaySource): Talk | string {
  if (!Number.isFinite(cents) || cents < 100) return 'Enter an offer of at least $1.';
  if (cents > 100_000_000_000) return 'Offers go up to $1 billion.';
  const open = talkAbout(name);
  if (open && !isOver(open)) return `You are already negotiating for ${name}.`;
  const id = newId('offer');
  const now = clock.now();
  if (names.get().credits > 0) names.set((s) => void (s.credits -= 1));
  else {
    const paid = charge({
      source,
      amountCents: CONTACT_FEE,
      merchant: BROKER,
      memo: `Contacting the owner of ${name}`,
      category: 'domains',
      ref: `names:${id}`
    });
    if (!paid.ok) return paid.message;
  }
  const text = words.trim().slice(0, 1500);
  const talk: Talk = {
    id,
    name,
    openedAt: now,
    stage: 'sent',
    lines: [{ id: newId('line'), from: 'me', text, at: now, cents: Math.round(cents) }],
    readAt: now,
    offerCents: Math.round(cents),
    offeredAt: now,
    source,
    returns: 0
  };
  names.set((s) => void (s.talks[id] = talk));
  // The broker looks for a way to reach them first.
  schedule(
    'web.names.read',
    { talkId: id },
    { in: rng(`find:${id}`).int(20, 240) * MINUTE, key: `names.read:${id}` }
  );
  schedule('web.names.silent', { talkId: id }, { at: now + SILENCE, key: `names.silent:${id}` });
  letter(
    talk,
    `Your offer for ${name} is on its way`,
    `We are contacting the owner of ${name} with your offer of ${usd(cents)}. They can accept it, answer with a price of their own, or decline. Most owners who answer do so within a few days.

We do not tell the owner who you are. If we cannot reach them within seven days, you get a credit for another domain.`
  );
  record({
    text: `${playerName()} offered ${usd(cents)} for the domain ${name} through ${BROKER}, without saying who is asking.`,
    weight: 0.12,
    mine: true
  });
  return talk;
}

/** A message to the owner, with a new offer or without. */
export function answerOwner(talkId: Id, words: string, cents?: Cents): string | null {
  const talk = talkOf(talkId);
  if (!talk) return 'This negotiation does not exist any more.';
  if (talk.stage !== 'open' && talk.stage !== 'sent') return 'This negotiation is over.';
  const text = words.trim().slice(0, 1500);
  if (cents !== undefined && (!Number.isFinite(cents) || cents < 100))
    return 'Enter an offer of at least $1.';
  if (!text && cents === undefined) return 'Write a message or enter an offer.';
  const now = clock.now();
  say(talkId, 'me', text, now, cents === undefined ? undefined : Math.round(cents));
  change(talkId, (t) => {
    if (cents !== undefined) {
      t.offerCents = Math.round(cents);
      t.offeredAt = now;
    }
    t.returns = 0;
  });
  // What they were about to say no longer fits what they are being told.
  cancelTask(`names.answer:${talkId}`);
  schedule(
    'web.names.read',
    { talkId },
    { in: rng(`${talkId}:${now}`).int(2, 25) * MINUTE, key: `names.read:${talkId}` }
  );
  schedule('web.names.silent', { talkId }, { at: now + SILENCE, key: `names.silent:${talkId}` });
  return null;
}

/** Takes the price the owner asks. */
export function acceptAsk(talkId: Id): string | null {
  const talk = talkOf(talkId);
  if (!talk || talk.stage !== 'open' || talk.askCents === undefined) return 'There is no price to accept.';
  const now = clock.now();
  if (talk.askUntil && talk.askUntil < now)
    return 'This price is no longer on the table. Ask the owner for a new one.';
  say(talkId, 'me', '', now, talk.askCents);
  agree(talkId, talk.askCents, now);
  return null;
}

export function withdraw(talkId: Id): void {
  const talk = talkOf(talkId);
  if (!talk || !['sent', 'open', 'agreed'].includes(talk.stage)) return;
  const hadAgreed = talk.stage === 'agreed';
  settle(talkId, 'withdrawn', 'You withdrew your offer.');
  const holder = names.get().holders[talk.name];
  if (holder)
    noteAbout(
      holder.actorId,
      hadAgreed
        ? `Agreed on ${usd(talk.agreedCents ?? 0)} for ${talk.name} with a buyer who then backed out.`
        : `A buyer offered ${usd(talk.offerCents)} for ${talk.name} and withdrew.`,
      hadAgreed ? -15 : -2
    );
}

/** Puts the agreed price and the fees into escrow. */
export function payDeal(talkId: Id, source: PaySource, autoRenew: boolean, privacy: boolean): string | null {
  const talk = talkOf(talkId);
  if (!talk || talk.stage !== 'agreed' || talk.agreedCents === undefined) return 'There is nothing to pay.';
  const { total, price, commission, escrow } = costOf(talk.agreedCents);
  const paid = charge({
    source,
    amountCents: total,
    merchant: 'Escrow.com',
    memo: `${talk.name}, held in escrow`,
    category: 'domains',
    ref: `names:${talkId}`
  });
  if (!paid.ok) return paid.message;
  const now = clock.now();
  const dueAt = now + handoverTime(talkId);
  change(talkId, (t) => void (t.stage = 'paid'));
  say(
    talkId,
    'broker',
    `${usd(total)} is in escrow. The owner has been asked to transfer ${talk.name}, which takes one to five days. They are paid once the domain is in your account.`,
    now
  );
  cancelTask(`names.unpaid:${talkId}`);
  move({
    name: talk.name,
    via: BROKER,
    cents: total,
    txnId: paid.txn.id,
    source,
    at: now,
    dueAt,
    talkId,
    autoRenew,
    privacy
  });
  letter(
    talk,
    `Payment received for ${talk.name}`,
    `We have received ${usd(total)}: ${usd(price)} for the domain, ${usd(commission)} commission and ${usd(escrow)} for the escrow.

The owner now transfers ${talk.name} to your Namecheap account. This takes one to five days. If they do not, you get all of it back.`
  );
  return null;
}

/* ------------------------------------------------------ a deal ----------------------------------------------------- */

function agree(talkId: Id, cents: Cents, at: Ms): void {
  const payBy = Math.max(at, clock.now()) + PAY_WITHIN;
  change(talkId, (t) => {
    t.stage = 'agreed';
    t.agreedCents = cents;
    t.payBy = payBy;
    t.askCents = t.askUntil = undefined;
  });
  const talk = talkOf(talkId)!;
  for (const key of ['silent', 'read', 'answer', 'again']) cancelTask(`names.${key}:${talkId}`);
  say(talkId, 'broker', `You agreed on ${usd(cents)}. Pay it into escrow by ${day(payBy)}.`, at);
  schedule('web.names.unpaid', { talkId }, { at: payBy, key: `names.unpaid:${talkId}` });
  letter(
    talk,
    `Agreement reached: ${talk.name} for ${usd(cents)}`,
    `You and the owner of ${talk.name} agreed on ${usd(cents)}. This is binding for both of you.

Next step: pay ${usd(costOf(cents).total)} into escrow by ${day(payBy)} (the price, ${usd(commissionFor(cents))} commission and the escrow fee). The owner gets the money when the domain is in your account.`,
    at
  );
}

function settle(talkId: Id, stage: Talk['stage'], note: string, at: Ms = clock.now()): void {
  change(talkId, (t) => {
    t.stage = stage;
    t.askCents = t.askUntil = undefined;
  });
  for (const key of ['silent', 'read', 'answer', 'unpaid']) cancelTask(`names.${key}:${talkId}`);
  say(talkId, 'broker', note, at);
}

/* ---------------------------------------------------- the owner ---------------------------------------------------- */

const dollars = (cents: Cents): string => usd(cents).replace(/\.00$/, '');

function abilitiesOf(talk: Talk, holder: Holder): Ability[] {
  return [
    {
      id: 'ask_price',
      what: `put a price of their own on ${talk.name}. The broker shows it to the buyer as a figure they can accept with one click, so it binds. A figure in words alone does not count: whoever names a price does it with this, now or not at all. amount: US dollars, more than the buyer offers. text: how many days it stands, 1 to 30.`,
      allow: ({ amount }) =>
        !amount || amount <= 0
          ? 'needs an amount in dollars'
          : Math.round(amount * 100) <= talk.offerCents
            ? `the buyer already offers ${dollars(talk.offerCents)}: accept that or ask for more`
            : holder.floorCents === null && amount < 1_000_000
              ? 'they do not want to sell'
              : true,
      run: () => ''
    },
    {
      id: 'accept_offer',
      what: `sell ${talk.name} for the ${dollars(talk.offerCents)} the buyer offers. Final and binding.`,
      allow: () =>
        holder.floorCents === null
          ? 'they do not want to sell'
          : talk.offerCents < holder.floorCents * 0.92
            ? 'that is less than they would really take'
            : true,
      run: () => ''
    },
    {
      id: 'end_talks',
      what: 'press Decline at the broker: this buyer hears no more and has to start over with a new offer if they still want it.',
      run: () => ''
    }
  ];
}

function situationOf(talk: Talk, holder: Holder, alone: boolean): string {
  const facts = registrations.get().names[talk.name];
  const { market } = delegationOf(facts?.nameservers);
  const listed = market && labelPrice(talk.name, market, facts?.createdAt);
  const now = clock.now();
  const before = Object.values(names.get().talks).filter(
    (t) => t.id !== talk.id && names.get().holders[t.name]?.actorId === holder.actorId
  );
  return [
    `They hold the domain name ${talk.name}. ${holder.view}`,
    holder.floorCents === null
      ? 'Between themselves and the mirror: it is not for sale, whatever is offered.'
      : `Between themselves and the mirror: under ${dollars(holder.floorCents)} they would not really do it, and ${dollars(holder.hopeCents)} is what they would like to see. Nobody says out loud what the least is. Both move when they learn something: who is asking, how much money is there, how badly it is wanted, how they are treated, what the news says.`,
    listed ? `It is listed on ${market} for ${dollars(listed)}.` : '',
    `Somebody wants to buy it and writes through the broker ${BROKER}. The broker does not say who it is, and nobody has to say. But they can put two and two together: they look up who uses this name or one like it, read what is public about them, and draw their conclusions about what it is worth to that buyer. They have no proof unless the buyer says so.`,
    `The buyer offers ${dollars(talk.offerCents)}.${talk.askCents ? ` Their own price of ${dollars(talk.askCents)} ${talk.askUntil && talk.askUntil < now ? 'has run out' : `stands until ${day(talk.askUntil ?? now)}`}.` : ''}`,
    ...before.map(
      (t) => `Earlier, about ${t.name}: ${t.stage}, the last offer was ${dollars(t.offerCents)}.`
    ),
    alone
      ? `Nobody has written to them since. Something may have changed on their side or in the news; most people do nothing (decision ignore, no messages). Whoever does come back to it has a reason and says something new.`
      : '',
    'Messages here are short: no subject, no address, no names unless they want to give theirs, one message is the rule. Nobody owes a stranger with a silly offer an answer, or a second one. It is their name: they may ask who wants it and what for, set a deadline, claim that somebody else is interested, wait, get annoyed, change the subject, or simply take a fair price.',
    'delayMinutes: a trader who lives from this looks several times a day; a private person or a company takes a day or some.'
  ]
    .filter(Boolean)
    .join('\n');
}

async function read(talkId: Id, alone: boolean, waited: Ms): Promise<void | { retryIn: Ms }> {
  const talk = talkOf(talkId);
  if (!talk || (alone ? ['agreed', 'paid', 'done', 'withdrawn'].includes(talk.stage) : isOver(talk))) return;
  if (['agreed', 'paid'].includes(talk.stage)) return;
  try {
    const holder = await holderOf(talk.name, alone ? 'ambient' : 'react');
    const now = talkOf(talkId);
    if (!now || now.lines.length !== talk.lines.length) return;
    const answer = await converse(
      {
        actorId: holder.actorId,
        channel: 'email',
        weigh: true,
        transcript: talk.lines
          .filter(({ from }) => from !== 'broker')
          .map((line) => ({
            from: line.from === 'me' ? 'other' : 'actor',
            name: line.from === 'me' ? 'The buyer' : undefined,
            text: [
              line.cents !== undefined &&
                (line.from === 'me' ? `[offers ${dollars(line.cents)}]` : `[asks ${dollars(line.cents)}]`),
              line.text
            ]
              .filter(Boolean)
              .join(' '),
            at: line.at
          })),
        situation: situationOf(talk, holder, alone),
        abilities: abilitiesOf(talk, holder)
      },
      alone ? 'ambient' : 'react'
    );
    const latest = talkOf(talkId);
    // Written to again, or withdrawn, while they were thinking.
    if (!latest || latest.lines.length !== talk.lines.length || latest.stage !== talk.stage) return;
    const actions = answer.actions ?? [];
    const quiet = (answer.decision === 'ignore' || !answer.messages.length) && !actions.length;
    if (quiet && answer.decision !== 'block') return;
    schedule(
      'web.names.answer',
      {
        talkId,
        messages: answer.messages,
        actions,
        offerCents: talk.offerCents,
        ends: answer.decision === 'block'
      },
      { in: Math.max(answer.delayMs, 5 * MINUTE), key: `names.answer:${talkId}` }
    );
  } catch (error) {
    if (!(error instanceof BrainError) || error.problem === 'refused') throw error;
    return waited < 6 * DAY ? { retryIn: 10 * MINUTE } : undefined;
  }
}

function deliver(
  {
    talkId,
    messages,
    actions,
    offerCents,
    ends
  }: { talkId: Id; messages: string[]; actions: PlannedAction[]; offerCents: Cents; ends: boolean },
  at: Ms
): void {
  const talk = talkOf(talkId);
  if (!talk || ['agreed', 'paid', 'done', 'withdrawn'].includes(talk.stage)) return;
  const did = (id: string): PlannedAction | undefined => actions.find(({ abilityId }) => abilityId === id);
  const takes = did('accept_offer') && talk.offerCents === offerCents;
  const ask = takes ? undefined : did('ask_price')?.args;
  const cents = ask?.amount ? Math.round(ask.amount) * 100 : undefined;
  const days = Math.min(30, Math.max(1, Math.round(Number(/\d+/.exec(ask?.text ?? '')?.[0] ?? 7)) || 7));
  const text = messages.join('\n\n');
  if (text || cents !== undefined || takes) {
    say(talkId, 'owner', text, at, takes ? talk.offerCents : cents);
    change(talkId, (t) => {
      t.stage = 'open';
      if (cents !== undefined) {
        t.askCents = cents;
        t.askUntil = Math.max(at, clock.now()) + days * DAY;
      }
    });
  }
  cancelTask(`names.silent:${talkId}`);
  if (takes) return agree(talkId, talk.offerCents, at);
  if (did('end_talks') || ends) {
    settle(talkId, 'declined', `The owner of ${talk.name} declined.`, at);
    letter(
      talk,
      `The owner of ${talk.name} declined your offer`,
      `The owner of ${talk.name} declined your offer of ${usd(talk.offerCents)}.${text ? `\n\nTheir message:\n${text}` : ''}\n\nYou can make a new offer at any time.`,
      at
    );
  } else if (cents !== undefined)
    letter(
      talk,
      `Counter-offer for ${talk.name}: ${usd(cents)}`,
      `The owner of ${talk.name} answered your offer of ${usd(talk.offerCents)}. They ask ${usd(cents)}. This price stands until ${day(at + days * DAY)}.${text ? `\n\nTheir message:\n${text}` : ''}\n\nYou can accept it, make a counter-offer or walk away. To write to the owner, reply to this email.`,
      at
    );
  else if (text)
    letter(
      talk,
      `Message from the owner of ${talk.name}`,
      `The owner of ${talk.name} wrote to you:\n\n${text}\n\nTo answer, reply to this email or open the negotiation.`,
      at
    );
  comeBack(talkId, at);
}

/** Owners think of it again some day: a bill arrives, somebody in the news uses the same name. */
function comeBack(talkId: Id, at: Ms): void {
  const talk = talkOf(talkId);
  if (!talk || talk.returns >= MOST_RETURNS || isScheduled(`names.again:${talkId}`)) return;
  const after = rng(`again:${talkId}:${talk.returns}`).int(4, 24) * DAY;
  schedule(
    'web.names.again',
    { talkId },
    { at: Math.max(at, clock.now()) + after, key: `names.again:${talkId}` }
  );
}

/** What the player writes in reply to a mail of the broker, without what is quoted below it. */
const ownWords = (text: string): string => text.split(/\n(?:On .{5,120} wrote:|-{2,} ?Original|>)/)[0].trim();

export const startTalks = (): Unsubscribe[] => [
  onTask('web.names.read', ({ talkId }, task) => read(talkId, false, waitedFor(task))),
  onTask('web.names.again', async ({ talkId }) => {
    change(talkId, (t) => void t.returns++);
    // Without budget it was a day on which they did not think of it.
    await read(talkId, true, 0);
  }),
  onTask('web.names.answer', (payload, { at }) => deliver(payload, at)),
  onTask('web.names.silent', ({ talkId }, { at }) => {
    const talk = talkOf(talkId);
    if (!talk || isOver(talk) || ['agreed', 'paid'].includes(talk.stage)) return;
    if (isScheduled(`names.read:${talkId}`) || isScheduled(`names.answer:${talkId}`))
      return { retryIn: HOUR };
    const never = talk.stage === 'sent';
    settle(
      talkId,
      'silent',
      never
        ? `The owner of ${talk.name} did not answer. You have a credit: your next offer to another owner costs no contact fee.`
        : `The owner of ${talk.name} has stopped answering.`,
      at
    );
    if (never) names.set((s) => void (s.credits += 1));
    letter(
      talk,
      `No answer from the owner of ${talk.name}`,
      never
        ? `We tried to reach the owner of ${talk.name} for seven days and got no answer. You have a credit for contacting another owner.`
        : `The owner of ${talk.name} has not answered for seven days. We closed the negotiation. You can start a new one at any time.`,
      at
    );
    comeBack(talkId, at);
  }),
  onTask('web.names.unpaid', ({ talkId }, { at }) => {
    const talk = talkOf(talkId);
    if (talk?.stage !== 'agreed') return;
    settle(talkId, 'failed', 'The price was not paid in time. The agreement is void.', at);
    letter(
      talk,
      `Agreement for ${talk.name} cancelled`,
      `We did not receive the payment for ${talk.name} in time, so the agreement is void and the owner is free to sell to others.`,
      at
    );
    const holder = names.get().holders[talk.name];
    if (holder) {
      noteAbout(
        holder.actorId,
        `A buyer agreed to pay ${usd(talk.agreedCents ?? 0)} for ${talk.name} and never paid.`,
        -30
      );
      const owner = getActor(holder.actorId);
      record({
        text: `${playerName()} agreed to buy ${talk.name} for ${usd(talk.agreedCents ?? 0)} and did not pay in time.`,
        who: owner ? [owner.id] : [],
        weight: 0.25,
        mine: true
      });
    }
  }),
  handleMailTo(MAILBOX, (email) => {
    const id = email.threadId.replace(/^names-/, '');
    const talk =
      talkOf(id) ??
      Object.values(names.get().talks).find((t) => !isOver(t) && email.subject.includes(t.name));
    const words = ownWords(email.text);
    const problem =
      talk && words ? answerOwner(talk.id, words) : 'We could not tell which negotiation this belongs to.';
    if (problem)
      deliverEmail({
        from: { name: BROKER, email: MAILBOX },
        subject: `Re: ${email.subject.replace(/^(re: ?)+/i, '')}`,
        text: `${greeting()}\n\nYour message was not passed on. ${problem}`,
        threadId: email.threadId,
        category: 'updates'
      });
  })
];

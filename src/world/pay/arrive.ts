import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { BrainError } from '@/brain';
import { getActor, noteAbout } from '../actors';
import { currentCompany } from '../company';
import { record } from '../journal';
import { usd } from '../money';
import { playerName } from '../player';
import { WAY_NAMES } from './asks';
import { isSettled } from './requests';
import { pay } from './state';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { Arrival, Departure, PayAsk } from '@/contracts/pay';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'pay.react': { actorId: Id; happened: string };
  }
}

/** Lets somebody answer to an event in the conversation where money was talked about. Silence is an answer too. */
export type PayRoom = (input: {
  actorId: Id;
  ref: Id;
  happened: string;
  /** For how long this has been tried already. */
  waited: Ms;
}) => Later | Promise<Later>;
/** `retryIn`: they are busy there or cannot be reached; it is told again. */
type Later = void | { retryIn: Ms };
const rooms = new Map<string, PayRoom>();
export function openPayRoom(app: string, room: PayRoom): () => void {
  rooms.set(app, room);
  return () => {
    if (rooms.get(app) === room) rooms.delete(app);
  };
}

/** Called wherever a card or details of somebody are used: what comes of it is talked about there. */
export const rememberPlace = (actorId: Id, app: string, ref: Id): void =>
  pay.set((s) => void (s.places[actorId] = { app, ref, at: clock.now() }));

const daysAgo = (at: number): string => {
  const hours = Math.max(0, Math.round((clock.now() - at) / HOUR));
  return hours < 1 ? 'just now' : hours < 48 ? `${hours} hours ago` : `${Math.round(hours / 24)} days ago`;
};

const OF_AGE = 60 * DAY;
const open = (ask: PayAsk): number => (ask.amountCents ? ask.amountCents - (ask.paid?.cents ?? 0) : 0);

/**
 * Which of their requests money belongs to. A page on Stripe is only paid through that page; an address is used by hand
 * as well, so there the sum has to say it.
 */
function askBehind({ id, actorId, way, cents, key, at }: Omit<Departure, 'leavesAt'>): PayAsk | undefined {
  const all = Object.values(pay.get().asks).filter((ask) => ask.actorId === actorId);
  const named = all.find((ask) => ask.sent?.id === id) ?? all.find((ask) => ask.key === key);
  if (named) return named;
  const same = all
    .filter((ask) => ask.way === way && !['link', 'invoice'].includes(way) && at - ask.at < OF_AGE)
    .sort((a, b) => b.at - a.at);
  const waiting = same.filter((ask) => !isSettled(ask) && !ask.sent);
  return (
    waiting.find((ask) => open(ask) === cents) ??
    waiting.find((ask) => !ask.amountCents) ??
    same.find((ask) => ask.amountCents === cents) ??
    waiting[0] ??
    same[0]
  );
}

/** The player sent it or planned it. Only their own phone knows so far: the card in the chat no longer asks for it. */
export function sent(money: Departure): void {
  const ask = askBehind(money);
  if (!ask || (ask.sent && ask.sent.id !== money.id)) return;
  const { id, cents, at, leavesAt } = money;
  pay.set((s) => void (s.asks[ask.key].sent = { id, cents, at, ...(leavesAt && { leavesAt }) }));
}
/** It was called off, did not go through, or came back. */
export const unsent = (id: string): void =>
  pay.set((s) => {
    for (const ask of Object.values(s.asks)) if (ask.sent?.id === id) delete ask.sent;
  });

/** Money of the player has really reached somebody. The one place where they learn of it. */
export function paid(arrival: Arrival): void {
  const { id, actorId, cents, way, note, at } = arrival;
  const actor = getActor(actorId);
  if (!actor || pay.get().reported.includes(id)) return;
  const ask = askBehind(arrival);
  const had = !!ask && isSettled(ask);
  const before = ask?.paid?.cents ?? 0;
  pay.set((s) => {
    s.reported.push(id);
    s.got[actorId] = { cents: (s.got[actorId]?.cents ?? 0) + cents, way, at };
    if (!ask) return;
    s.asks[ask.key].paid = { cents: before + cents, at, id };
    if (ask.sent?.id === id) delete s.asks[ask.key].sent;
  });
  const from = (arrival.business && currentCompany()?.name) || playerName();
  const sum = usd(cents);
  const rail = WAY_NAMES[way];
  record({
    text: `${from} paid ${actor.name} ${sum} by ${rail}${note ? `, note "${note.slice(0, 80)}"` : ask?.what ? ` for ${ask.what}` : ''}.`,
    who: [actorId],
    weight: cents >= 5_000_00 ? 0.45 : 0.25,
    at,
    mine: true,
    key: `paid:${id}`
  });
  noteAbout(actorId, `${from} paid you ${sum} by ${rail}. It is in your account.`, 5, 4);
  if (!actor.simulatable) return;
  const wanted = ask?.amountCents;
  const others = Object.values(pay.get().asks).filter(
    (one) =>
      one.actorId === actorId &&
      one.key !== ask?.key &&
      one.amountCents &&
      !isSettled(one) &&
      at - one.at < OF_AGE
  );
  const purpose = ask?.what ? ` for ${ask.what}` : '';
  const due = wanted ? wanted - before : 0;
  const happened = [
    `Your phone just told you that ${from} sent you ${sum} by ${rail}${note ? `, with the note "${note.slice(0, 160)}"` : ', without a note'}. The money is in your account.`,
    !ask
      ? 'You had not asked for money this way and do not know more about it than what you two talked about.'
      : had
        ? wanted
          ? `You had asked for ${usd(wanted)}${purpose} ${daysAgo(ask.at)}, and that was already paid: this came on top.`
          : `You had given them your details${purpose} ${daysAgo(ask.at)} and got ${usd(before)} through them already.`
        : wanted
          ? due === cents
            ? `That is exactly ${before ? 'the rest of ' : ''}the sum you asked for${ask.what ? ` (${ask.what})` : ''}.`
            : `You had asked for ${usd(wanted)}${purpose}${before ? ` and got ${usd(before)} of it before` : ''}, so this is ${usd(Math.abs(cents - due))} ${cents > due ? 'too much' : 'less'}.`
          : `You had given them your details${purpose}, without naming an amount.`,
    others.length &&
      `Still open: ${others
        .slice(0, 3)
        .map((one) => `${usd(open(one))} by ${WAY_NAMES[one.way]}${one.what ? ` for ${one.what}` : ''}`)
        .join('; ')}.`
  ]
    .filter(Boolean)
    .join(' ');
  schedule('pay.react', { actorId, happened }, { in: chaos.float(4, 9) * SECOND, key: `pay.react:${id}` });
}

/** The player has taken it up with them, or they sent some of it back. */
export function returned(actorId: Id, cents: Cents): void {
  pay.set((s) => {
    const got = s.got[actorId];
    s.got[actorId] = {
      way: got?.way ?? 'zelle',
      at: got?.at ?? clock.now(),
      cents: (got?.cents ?? 0) - cents
    };
  });
}

/** After that nobody writes "thanks for yesterday" any more; they remember it all the same. */
const TOO_LATE = 3 * DAY;

export const startReactions = (): (() => void) =>
  onTask('pay.react', async ({ actorId, happened }, task) => {
    const place = pay.get().places[actorId];
    const room = place && clock.now() - place.at < 30 * DAY && rooms.get(place.app);
    if (!room) {
      tryService('agency')?.stir({ actorIds: [actorId], about: happened, within: 2 * HOUR });
      return;
    }
    const waited = waitedFor(task);
    try {
      const later = await room({ actorId, ref: place.ref, happened, waited });
      if (later && waited < TOO_LATE) return later;
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
      if (waited < TOO_LATE) return { retryIn: 20 * MINUTE };
    }
  });

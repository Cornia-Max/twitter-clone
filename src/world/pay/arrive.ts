import { clock, DAY, HOUR, SECOND } from '@/kernel/clock';
import { chaos, rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { BrainError } from '@/brain';
import { getActor, noteAbout } from '../actors';
import { currentCompany } from '../company';
import { record } from '../journal';
import { usd } from '../money';
import { playerName } from '../player';
import { WAY_NAMES } from './asks';
import { pay } from './state';
import type { Cents, Id } from '@/contracts/common';
import type { Arrival } from '@/contracts/pay';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'pay.react': { actorId: Id; happened: string };
  }
}

/** Lets somebody answer to an event in the conversation where money was talked about. Silence is an answer too. */
export type PayRoom = (input: { actorId: Id; ref: Id; happened: string }) => void | Promise<void>;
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

/** What somebody has of their own. Always the same, plus what the player gave them. */
export function meansOf(actorId: Id): Cents {
  const own = Math.min(40_000_00, Math.round(rng(`means:${actorId}`).pareto(350, 0.9)) * 100);
  return Math.max(0, own + (pay.get().got[actorId]?.cents ?? 0));
}

const daysAgo = (at: number): string => {
  const hours = Math.max(0, Math.round((clock.now() - at) / HOUR));
  return hours < 1 ? 'just now' : hours < 48 ? `${hours} hours ago` : `${Math.round(hours / 24)} days ago`;
};

/** Money of the player has really reached somebody. The one place where they learn of it. */
export function paid(arrival: Arrival): void {
  const { id, actorId, cents, way, note, at } = arrival;
  const actor = getActor(actorId);
  if (!actor || pay.get().reported.includes(id)) return;
  const asks = Object.values(pay.get().asks).filter((ask) => ask.actorId === actorId);
  const ask =
    (arrival.key && pay.get().asks[arrival.key]) ||
    asks.filter((a) => !a.paid && at - a.at < 60 * DAY).sort((a, b) => b.at - a.at)[0];
  const had = ask && ask.paid;
  pay.set((s) => {
    s.reported.push(id);
    s.got[actorId] = { cents: (s.got[actorId]?.cents ?? 0) + cents, way, at };
    if (ask && !had) s.asks[ask.key].paid = { cents, at };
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
  const happened = [
    `Your phone just told you that ${from} sent you ${sum} by ${rail}${note ? `, with the note "${note.slice(0, 160)}"` : ', without a note'}. The money is in your account.`,
    ask
      ? had
        ? `You had asked for ${wanted ? usd(wanted) : 'money'}${ask.what ? ` for ${ask.what}` : ''} ${daysAgo(ask.at)}, and that was already paid.`
        : wanted
          ? wanted === cents
            ? `That is exactly the sum you asked for${ask.what ? ` (${ask.what})` : ''}.`
            : `You had asked for ${usd(wanted)}${ask.what ? ` for ${ask.what}` : ''}, so this is ${usd(Math.abs(cents - wanted))} ${cents > wanted ? 'more' : 'less'}.`
          : `You had given them your details${ask.what ? ` for ${ask.what}` : ''}, without naming an amount.`
      : 'You had not asked for money and do not know more about it than what you two talked about.'
  ].join(' ');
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

export const startReactions = (): (() => void) =>
  onTask('pay.react', async ({ actorId, happened }) => {
    const place = pay.get().places[actorId];
    const room = place && clock.now() - place.at < 30 * DAY && rooms.get(place.app);
    if (!room) {
      tryService('agency')?.stir({ actorIds: [actorId], about: happened, within: 2 * HOUR });
      return;
    }
    try {
      await room({ actorId, ref: place.ref, happened });
    } catch (error) {
      if (error instanceof BrainError) return { retryIn: 20 * 60 * SECOND };
      throw error;
    }
  });

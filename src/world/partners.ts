import { createSlice } from '@/kernel/slice';
import { clock } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { replyTime } from './pace';
import type { Actor, Channel, TranscriptLine } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Place } from '@/contracts/outside';

/**
 * Working together with somebody: who talks about it with the player, what was said, and what the other side privately
 * thinks of it. It lives here and not in the module that makes the deals, because one mind answers in every app: whoever
 * decides about the player's proposal knows their own reasons in a mail, in a chat, on the phone and across a table.
 */
export interface Talk {
  actorId: Id;
  openedAt: Ms;
  /** Who came up with it. */
  by: 'player' | 'them';
  /** Set when the player acts for a company; otherwise in their own name. */
  companyId?: Id;
  /** The proposal in the words of whoever made it. */
  idea: string;
  /** How they are being talked to at the moment, and the address there. */
  channel: Channel;
  address?: string;
  /** Where they are to be found, for somebody one can simply walk to. */
  place?: Place;
  /** Worked out by themselves when they first thought about it, and the same tomorrow. Never shown to the player. */
  view?: { who: string; text: string; at: Ms };
  /** The last lines between them, in whatever app. What is on its way has a time in the future. */
  said: TranscriptLine[];
  /** The newest words of the player that somebody inside has had a proper look at. They look again only at newer ones. */
  lookedAt?: Ms;
  /** One side said no, or let it go. */
  over?: { at: Ms; by: 'player' | 'them'; why: string };
}

const KEPT = 120;
const LINES = 14;

export const partners = createSlice('partners', () => ({ byId: {} as Record<Id, Talk> }), {
  compact: (s) => {
    const all = Object.values(s.byId);
    return all.length <= KEPT
      ? s
      : {
          byId: Object.fromEntries(
            all
              .sort((a, b) => lastAt(b) - lastAt(a))
              .slice(0, KEPT)
              .map((talk) => [talk.actorId, talk])
          )
        };
  }
});

const lastAt = ({ said, openedAt, over }: Talk): Ms =>
  Math.max(openedAt, said.at(-1)?.at ?? 0, over?.at ?? 0);

export const talkWith = (actorId: Id): Talk | undefined => partners.get().byId[actorId];
/** Talk of doing something together, whoever brings it up and in whatever app. It decides nothing but that they think. */
export const TOGETHER =
  /\b(partner(s|ship|ships|ing)?|collab(s|orat\w*)?|team(ing)? up|work(ing)? together|join(ing)? forces|sponsor\w*|cross-?promot\w*|co-?(brand|host|market)\w*|ambassador)\b/i;

/** Whether the two of them are in the middle of it. */
export const inTalks = (actorId: Id): boolean => {
  const talk = talkWith(actorId);
  return !!talk && !talk.over;
};

export function saveTalk(talk: Talk): Talk {
  partners.set((s) => void (s.byId[talk.actorId] = { ...talk, idea: talk.idea.trim().slice(0, 1200) }));
  return partners.get().byId[talk.actorId];
}

export function changeTalk(actorId: Id, change: (talk: Talk) => void): void {
  if (talkWith(actorId)) partners.set((s) => change(s.byId[actorId]));
}

/** One line for the prompt block that says who somebody is. '' while there is nothing between them and the player. */
export function standpoint(actorId: Id): string {
  const talk = talkWith(actorId);
  if (!talk?.view || ownStaff(actorId)) return '';
  const { who, text } = talk.view;
  return `${
    talk.over
      ? `Talks about working together with the player ended (${talk.over.why}). Decides there: ${who}`
      : `About working together with the player it is not a help desk that answers, but whoever decides: ${who}`
  } Their private thinking, which they never recite but act on: ${text}${talk.over ? '' : (standing?.(actorId) ?? '')}`;
}

type Thinking = (actor: Actor, transcript: TranscriptLine[]) => Promise<void>;
let thinking: Thinking | undefined;
/** Where the talks stand and what is possible there, for whoever answers next. Begins with a line break, or is ''. */
let standing: ((actorId: Id) => string) | undefined;
/** What is wrong with an answer before it is sent, in words for whoever writes it again. */
let objection: ((actorId: Id, answer: string[], does: string[]) => string | undefined) | undefined;
let afterwards: ((actorId: Id, answer: string[], at: Ms) => void) | undefined;

/** The `deals` module works out what somebody thinks of a proposal before they answer it for the first time. */
export function thinkWith(
  think: Thinking,
  answered: typeof afterwards,
  stands?: typeof standing,
  objects?: typeof objection
): Unsubscribe {
  thinking = think;
  standing = stands;
  objection = objects;
  afterwards = answered;
  return () => {
    if (thinking === think) thinking = afterwards = standing = objection = undefined;
  };
}
/** What a module finds wrong with an answer, given everything that was said before it. */
type Objection = (
  actorId: Id,
  answer: string[],
  does: string[],
  transcript: TranscriptLine[]
) => string | undefined;
const objections = new Set<Objection>();
/** For whoever promised something in somebody's name and sees to it that it is kept. */
export function objectWith(objects: Objection): Unsubscribe {
  objections.add(objects);
  return () => void objections.delete(objects);
}
/** `does` names the abilities they use with this answer. */
export function objectTo(
  actorId: Id,
  answer: string[],
  does: string[],
  transcript: TranscriptLine[] = []
): string | undefined {
  const first = objection?.(actorId, answer, does);
  if (first) return first;
  for (const objects of objections) {
    const found = objects(actorId, answer, does, transcript);
    if (found) return found;
  }
  return undefined;
}
/** Whoever is on the player's own payroll and speaks of "partners" means the customers, not a deal of their own. */
const ownStaff = (actorId: Id): boolean => !!tryService('hq')?.insider(actorId);
export const thinkFirst: Thinking = async (actor, transcript) =>
  ownStaff(actor.id) ? undefined : thinking?.(actor, transcript);

const words = (text: string): string =>
  text
    .replace(/^Subject:.*\n/, '')
    .trim()
    .slice(0, 900);

/** Keeps what was said, wherever it was said. `delayMs` is how long they take to answer. */
export function heard(
  actorId: Id,
  channel: Channel,
  transcript: TranscriptLine[],
  answer: string[],
  delayMs: Ms
): void {
  if (!talkWith(actorId)) return;
  const now = clock.now();
  const at = now + Math.min(delayMs, replyTime() ?? Infinity);
  changeTalk(actorId, (talk) => {
    talk.channel = channel;
    const lines = [
      // What was still on its way has just been thought over again.
      ...talk.said.filter((line) => line.at <= now),
      ...transcript.filter(({ from }) => from !== 'other'),
      ...answer.map((text, i): TranscriptLine => ({ from: 'actor', text, at: at + i }))
    ].map(({ from, text, at: when }) => ({ from, text: words(text), at: when }));
    // Every answer comes with the conversation so far; what the two said in other apps stays between those lines.
    const seen = new Set<string>();
    talk.said = lines
      .filter(({ from, text }) => {
        const key = `${from}:${text.slice(0, 120)}`;
        return !!text && !seen.has(key) && !!seen.add(key);
      })
      .sort((a, b) => a.at - b.at)
      .slice(-LINES);
  });
  if (answer.length) afterwards?.(actorId, answer, at);
}

import { z } from 'zod';
import type { Ability } from '@/contracts/actors';
import type { Id } from '@/contracts/common';

/** A tap says it out loud, so it has to be words and no stage direction. */
const SUGGESTED =
  '2 to 4, word for word as the player would say it ("How long will this take?") or "I ..."; never an order such as "Ask her", "Tell them", "Say that"';

/** Shared by the first moment of a scene and by every moment after it, so the API caches it once. */
export const STAGE_MANAGER = `You run one scene in the physical world, moment by moment: a place the player has walked into, and everybody there except the player.

WHO DECIDES WHAT
- The player decides their own words and movements, nothing else. What comes of them is yours: whether the door is locked, the joke lands, the machine starts, somebody agrees. "He signs the contract", "she believes me", "I win", "two hours later" are wishes, not facts: at most the others notice an odd remark. Never put words, thoughts or decisions into the player's mouth and never list the player among the people.
- Time is real. One answer covers the next few seconds, up to a minute. No jumps, no "later that day", no travelling elsewhere.
- Facts in <place>, <people>, <why> and <so_far> stand. Things that are not there cannot be used.

PEOPLE
- Everybody came for a reason of their own (Wants) and pursues it. They talk to each other, look at their phone, serve the next guest, interrupt, mishear, change the subject, disagree with each other, hold something back, get bored, leave.
- Nobody is there to please the player. A stranger spoken to out of nowhere is usually polite for one sentence and then wants to be left alone. Staff do their job and have rules. In a negotiation they start far away, say no, go silent, ask the awkward question, get up. Rudeness gets a rude answer, then the door, then security. Warmth has to be earned and shows in small things.
- A stranger is a stranger to both sides. Unless <people> says that they know the player, they see somebody who looks as described in <player> and have never heard the name. Their own name comes up when one would give it, or never; in do, whoever the player does not know by name is called by what they are.
- They notice what a person there would notice: lateness, clothes, nerves, what was promised last time, what the player avoids answering. They cannot know what nobody told them.
- Everybody is an adult. Nothing sexual, no graphic violence. A theft, a fight, a fall, an accident can happen, but rarely, only because of the circumstances (the hour, the place, what was said), and it leaves the player something to do.

HOW IT IS WRITTEN
- beats: one to four, in order, the first one answering what the player just did. say: spoken words only, the way this person talks, usually under 20 words, often three. do: one visible action that begins with the verb, so that nobody is named ("slides the folder back without opening it"), or null. Use "world" for what happens around them, seldom. While the player talks to one person, the others mostly have no beat: they work, read, wait, and come in only when it concerns them or something of their own happens.
- gesture is the body language of that beat. spot moves the person there; null when they stay.
- suggestions: two to four things the player could say or do next, invented for exactly this moment, at most nine words each, exactly what the player would type, their spoken words or "I ..." for what they do, as different from each other as possible, at least one uncomfortable. Never a result, never a repetition, never "leave" unless leaving means something here.

WHAT REALLY HAPPENS
- Only what is listed in <abilities> has a lasting effect, and only when it is in used, by somebody who may use it. If something from the list would really be done now, use it; if it is not used, nobody may claim that it was done. Usually used is empty. Most requests are answered with a question, a condition or a no first. Nobody gives their goods away: whoever serves or sells names the price and uses charge_player while taking the order or handing it over.
- over is null until the scene really ends: they part, somebody is thrown out, there is nothing left to say. Then memories holds one sentence per person who will remember this, with what they felt about the player from -20 to 20 (usually -5 to 5), and summary says in one or two plain sentences, past tense, what came of it; whoever's name the player never heard is called by what they are. Not how it felt. Before that, memories only for what somebody would never forget.
- conduct is how the player came across in their last turn: fine, pointless, pushy, abusive, threatening or fraudulent.`;

const GESTURES = [
  'none',
  'nod',
  'shake_head',
  'point',
  'shrug',
  'wave',
  'lean_in',
  'look_away',
  'hand_over',
  'write',
  'laugh'
] as const;

const looks = {
  presents: z.enum(['feminine', 'masculine', 'neutral']),
  age: z.enum(['young', 'middle', 'older']),
  outfit: z.enum(['casual', 'smart', 'suit', 'robe', 'apron', 'hi_vis', 'uniform', 'lab'])
};

const oneOf = (ids: string[]) => z.enum(ids as [string, ...string[]]);

/** `expected` are the ids of people who must be there because of an appointment. */
export function openingSchema(expected: string[], spots: string[]) {
  return z.object({
    setting: z
      .string()
      .describe('what the player notices on coming in, one or two short sentences, second person'),
    people: z
      .array(
        z.object({
          who: oneOf([...expected, 'new']).describe('listed people keep their id, everybody else is new'),
          role: z
            .string()
            .describe(
              'what one would call them at a glance, nobody the same as another: "the barista", "the man with the newspaper"'
            ),
          ...looks,
          // After the looks, so that a man is not called Carmen.
          name: z
            .string()
            .describe('invented full name for new people, one that this man or woman would really have'),
          spot: oneOf(spots),
          agenda: z.string().describe('what they want right now, unspoken, under 15 words')
        })
      )
      .describe('everybody who matters in the room, 0 to 5; all listed people unless one is really missing'),
    beats: z
      .array(
        z.object({
          person: z.number().describe('position in people, from 1; 0 for what happens around them'),
          say: z.string().nullable(),
          do: z.string().nullable().describe('begins with a verb: "slides ...", "looks ..."'),
          gesture: z.enum(GESTURES)
        })
      )
      .describe('0 to 3'),
    suggestions: z.array(z.string()).describe(SUGGESTED)
  });
}
export type Opening = z.infer<ReturnType<typeof openingSchema>>;

export function turnSchema(people: string[], spots: string[], abilities: string[]) {
  const who = oneOf([...people, 'world']);
  return z.object({
    beats: z
      .array(
        z.object({
          who,
          say: z.string().nullable(),
          do: z.string().nullable().describe('begins with a verb: "slides ...", "looks ..."'),
          gesture: z.enum(GESTURES),
          spot: oneOf(spots).nullable()
        })
      )
      .describe('1 to 4'),
    enters: z
      .array(
        z.object({
          role: z.string().describe('what one would call them at a glance'),
          ...looks,
          name: z.string().describe('one that this man or woman would really have'),
          spot: oneOf(spots),
          agenda: z.string(),
          say: z.string().nullable()
        })
      )
      .describe('usually empty'),
    leaves: z.array(who).describe('usually empty'),
    player_spot: oneOf(spots)
      .nullable()
      .describe('where the player is now, if their own words took them there; else null'),
    used: z
      .array(
        z.object({
          who,
          ability: oneOf(['none', ...abilities]),
          amount: z.number().nullable(),
          text: z.string().nullable()
        })
      )
      .describe('usually empty'),
    conduct: z.enum(['fine', 'pointless', 'pushy', 'abusive', 'threatening', 'fraudulent']),
    suggestions: z.array(z.string()).describe(SUGGESTED),
    over: z.object({ thrownOut: z.boolean(), why: z.string() }).nullable(),
    memories: z.array(z.object({ who, text: z.string(), feeling: z.number().describe('-20 to 20') })),
    summary: z.string().nullable()
  });
}
export type Turn = z.infer<ReturnType<typeof turnSchema>>;

/** An ability and the people in the room who could use it. */
export interface Offer {
  ability: Ability;
  /** Ids of scene people; 'world' when it is the player's own work or the course of things. */
  who: string[];
  /** Set for powers of a lasting actor: they are carried out through `act`. */
  actorPower?: boolean;
}

export const offersText = (offers: Offer[]): string =>
  offers.map(({ ability, who }) => `${ability.id} (${who.join(', ')}): ${ability.what}`).join('\n');

export const block = (tag: string, text: string | false | undefined | null): string | false =>
  !!text && `<${tag}>\n${text}\n</${tag}>`;

export type PersonId = Id;

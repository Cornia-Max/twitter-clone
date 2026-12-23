import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { readSoFar } from '@/brain/partial';
import { oneLine, quoted } from '@/brain/quote';
import { clamp } from '@/kernel/rng';
import { clock, SECOND } from '@/kernel/clock';
import { schedule } from '@/kernel/scheduler';
import { actorCard, addStrike, getActor, noteAbout } from '../actors';
import { worldBrief } from '../brief';
import { activeEmployees } from '../company';
import { atComputer, leaveIt, sitDown, workOf } from '../hands/begin';
import { bringNews, jobNow } from '../hands/jobs';
import { recall } from '../journal';
import { onTheSide } from '../lookup';
import { playerName } from '../player';
import { powersOf } from '../powers';
import { sentencesOf, speakable } from './sentences';
import { foreignLanguage } from './settings';
import { untitled } from './untitled';
import type { Lane } from '@/brain';
import type {
  Ability,
  AbilityArgs,
  Actor,
  ConverseRequest,
  ConverseResult,
  PlannedAction,
  TranscriptLine
} from '@/contracts/actors';

/**
 * `converse` for people who are listening: it says every sentence as soon as it is written, thinks about nothing but the
 * next words, and leaves what a person keeps from the talk for `afterTalk`, once it is over.
 */
export interface TalkRequest extends ConverseRequest {
  /** One sentence at a time, while the rest is still being written. */
  hear: (sentence: string) => void;
  /** What they do with these words. Comes before the first sentence, so that nobody promises what they cannot do. */
  doing?: (actions: PlannedAction[]) => void;
  signal?: AbortSignal;
  /** What they were looking up while they talked is there: they may say it without being asked again. */
  found?: () => void;
}

const PLACE: Partial<Record<ConverseRequest['channel'], string>> = {
  call: 'on the phone',
  interview: 'in a video call, a job interview',
  in_person: 'face to face',
  discord: 'in a voice call on Discord',
  discord_dm: 'in a voice call on Discord'
};

const SYSTEM = `You are ONE person in a conversation that is being spoken right now. What you write is said aloud the moment you write it, so it is only what comes out of their mouth: no stage directions, no names in front, no lists, links, emoji or formatting. Numbers, dates and addresses the way one says them.
HOW PEOPLE TALK
- Short. Mostly one sentence, often half a one, at most three when there is really something to tell. Then the other one's turn. One question at a time.
- They react to what was just said before anything else, and they do not repeat it back, sum up, or offer help nobody asked for. Written phrases ("I understand your concern", "How may I assist you further") only from those who are paid to read them out, and even they get tired of it.
- They think aloud, start over, trail off, talk over a point, mishear, ask "what?", lose patience, get distracted by something where they are, laugh, swear mildly, go quiet. All of it from who they are and what they want, none of it for decoration: a normal sentence is the normal case.
- A name is said once, when they pick up, and never as a signature. What was said is not said again. A goodbye is a few words.
- When the player is obviously in the middle of something, a sound is enough. When something needs looking up they say so.
- They know why they picked up and what else they were doing. If it goes nowhere they want to get off the phone, and they say so or make an excuse.
WHAT THEY HEAR
- The player's words come from speech recognition and can be wrong or cut in pieces. Take the likely meaning like a listener would. If it matters and makes no sense, ask back.
- "—" at the end of a line of theirs means the player cut in there: they did not get to say the rest and the player has not heard it. They go on from what the player said, annoyed if it keeps happening.
WHAT THEY CAN DO
- If <abilities> are listed, those are the only things they can do during the talk. Use one only when they really would, now, and within its limits; mostly none. Never say something was done or decided unless it is among the actions of this answer or under <done>. What they would do afterwards they may promise, if they mean it.
- They hang up like people do: when it is all said, when somebody waits for them, when they have had enough. The last words come first, unless they are too angry for them.
- Whoever answers for a company asks for what the procedure needs before touching anything, and says no when it is no.`;

const line = (from: string, text: string): string => `${oneLine(from)}: ${quoted(text)}`;

function transcriptOf(actor: Actor, lines: TranscriptLine[], most = 40): string {
  return lines
    .slice(-most)
    .map(({ from, name, text }) =>
      line(
        from === 'player' ? (name ?? playerName()) : (name ?? (from === 'actor' ? actor.name : 'Someone')),
        text
      )
    )
    .join('\n');
}

const actionsOf = (abilities: Ability[]) =>
  z
    .array(
      z.object({
        id: z.enum(abilities.map(({ id }) => id) as [string, ...string[]]),
        amount: z.number().nullable(),
        text: z.string().nullable()
      })
    )
    .describe('usually empty');
type RawAction = { id: string; amount: number | null; text: string | null };

const argsOf = ({ amount, text }: RawAction): AbilityArgs => ({
  ...(amount !== null && Number.isFinite(amount) && { amount }),
  ...(text?.trim() && { text: text.trim() })
});

/** Everything about them that stays the same during one talk is asked for once and then kept. */
function context(actor: Actor, about: string): string {
  const insider = activeEmployees().some(({ actorId }) => actorId === actor.id);
  const remembered = recall({ actorId: actor.id, about, limit: 6 }).map(oneLine);
  return [
    worldBrief({ insider, news: 0 }),
    `<you>\n${actorCard(actor)}\n</you>`,
    remembered.length > 0 &&
      `<known_about_player>\nWhat they lived through with the player or could have read somewhere:\n${remembered.join('\n')}\n</known_about_player>`,
    workOf(actor)
  ]
    .filter(Boolean)
    .join('\n');
}

export async function talk(request: TalkRequest, lane: Lane = 'live'): Promise<ConverseResult> {
  const actor = getActor(request.actorId);
  if (!actor?.simulatable) return { decision: 'ignore', delayMs: 0, messages: [] };
  const about = request.transcript
    .filter(({ from }) => from === 'player')
    .slice(-2)
    .map(({ text }) => text)
    .join(' ');
  const known = context(actor, about);
  // Nobody is kept waiting on the line: it is looked up while they go on talking.
  const facts = onTheSide(
    { who: actor, transcript: request.transcript, channel: request.channel, about: request.situation },
    request.found
  );
  const foreign = foreignLanguage();
  const theirs = request.transcript.map(({ from, text }) => (from === 'player' ? text : '')).join(' ');
  const spoken: string[] = [];
  const refusals: string[] = [];
  let abilities = request.abilities ?? [];

  for (;;) {
    const offered = abilities;
    let told = false;
    let refused: string[] | undefined;
    const tell = (raw: RawAction[]): void => {
      if (told) return;
      told = true;
      const planned = raw.flatMap((action) => {
        const ability = offered.find(({ id }) => id === action.id);
        return ability ? [{ ability, args: argsOf(action) }] : [];
      });
      const impossible = planned.flatMap(({ ability, args }) => {
        const allowed = ability.allow?.(args) ?? true;
        return allowed === true ? [] : [`${ability.id}: ${allowed}`];
      });
      if (impossible.length) refused = impossible;
      else request.doing?.(planned.map(({ ability, args }) => ({ abilityId: ability.id, args })));
    };
    /** Says what can be said by now. */
    const speak = (says: string, all: boolean): void => {
      if (refused || request.signal?.aborted) return;
      const { ready } = sentencesOf(speakable(says), all);
      for (const said of ready.slice(spoken.length)) {
        const sentence = untitled(said, theirs);
        spoken.push(sentence);
        request.hear(sentence);
      }
    };
    // What they do is decided before the first word, because a sentence that has been said cannot be taken back.
    const schema = offered.length
      ? z.object({ actions: actionsOf(offered), says: z.string() })
      : z.object({ says: z.string() });
    let actions: PlannedAction[] = [];
    try {
      const answer = (await brain.json({
        task: `talk.${request.channel}`,
        lane,
        atOnce: true,
        maxTokens: 700,
        signal: request.signal,
        system: SYSTEM,
        schema,
        prompt: [
          known,
          `They are talking to the player ${PLACE[request.channel] ?? 'on the phone'}.`,
          request.situation && `<situation>\n${request.situation}\n</situation>`,
          facts,
          foreign &&
            `The player speaks ${foreign}. Somebody who really speaks it answers in it. Whoever does not says so in English, or gets by with the few words they know.`,
          offered.length > 0 &&
            `<abilities>\n${offered.map(({ id, what }) => `${id}: ${what}`).join('\n')}\n</abilities>`,
          refusals.length > 0 &&
            `<not_possible>\nThey tried and it cannot be done, so they must not claim or promise it:\n${refusals.join('\n')}\n</not_possible>`,
          `<conversation>\n${transcriptOf(actor, request.transcript)}\n</conversation>`,
          request.transcript.some(({ from }) => from === 'actor')
            ? 'They are in the middle of the talk: the greeting is over, so no hello, no name, no thanks for calling and nothing they have said a moment ago. What do they say now?'
            : 'What do they say now?'
        ]
          .filter(Boolean)
          .join('\n'),
        onText: (soFar) => {
          const now = readSoFar(soFar) as { actions?: RawAction[]; says?: string } | null;
          if (typeof now?.says !== 'string') return;
          if (offered.length) tell(now.actions ?? []);
          speak(now.says, false);
        }
      })) as { actions?: RawAction[]; says: string };
      if (offered.length) tell(answer.actions ?? []);
      if (!refused) actions = (answer.actions ?? []).map((a) => ({ abilityId: a.id, args: argsOf(a) }));
      speak(answer.says, true);
    } catch (error) {
      // Cut off in the middle: what has been said stands.
      if (!(error instanceof BrainError) || error.problem === 'aborted' || !spoken.length) throw error;
    }
    if (!refused) return { decision: 'reply', delayMs: 0, messages: [...spoken], actions };
    // What they say has to match what can happen. Whoever tries the next impossible thing answers without doing any.
    const impossible = refused as string[];
    abilities = refusals.length
      ? []
      : offered.filter(({ id }) => !impossible.some((reason) => reason.startsWith(`${id}:`)));
    refusals.push(...impossible);
  }
}

/* ----------------------------------------------------- afterwards -------------------------------------------------- */

const AFTER = `A conversation has just ended. Decide what ONE of the two, the person in <you>, keeps from it and what they now do because of it, as that person and by what was really said.
memory: what they will remember, in one to three short sentences with the names, dates, amounts and promises that matter, or null when it was nothing.
sentimentDelta: how their feeling towards the player has shifted over the whole talk, usually -4 to 4, up to 25 in either direction for something big.
conduct: how the player came across: fine, pointless (wasting time), pushy, abusive, threatening or fraudulent. Being brief, clueless, silent for a moment or critical is fine.
text: the text message they send the player right after hanging up, when they said they would or when it is what this person does (an address, a time, a name, "forgot to say"). Otherwise null, which is the normal case.
actions: other things they really do now because of this talk, out of <abilities>. Usually none. A promise that was made is kept, delayed or forgotten, depending on the person.`;

export interface AfterTalk {
  /** A text message they send because of it. */
  text?: string;
  /** The mail they write because of it, when `mails`. */
  letter?: { subject: string; text: string };
}

/** What somebody takes away from a talk, asked once when it is over. Updates memory and mood, and starts what they do. */
export async function afterTalk(
  {
    actorId,
    channel,
    situation,
    transcript,
    done = [],
    mails = false,
    without = [],
    place
  }: Pick<ConverseRequest, 'actorId' | 'channel' | 'situation' | 'transcript' | 'place'> & {
    /** What they did during the talk. */
    done?: string[];
    /** The two write each other mails, so what follows a talk is one. */
    mails?: boolean;
    /** Powers somebody else uses because of this talk. */
    without?: string[];
  },
  lane: Lane = 'react'
): Promise<AfterTalk> {
  const actor = getActor(actorId);
  if (!actor?.simulatable) return {};
  const over = clock.now();
  // What they said they would do at a computer they do there, and tell about it where they can write to the player.
  const computer = atComputer(actor, place);
  const letGo = leaveIt(actor, place);
  const powers = [
    ...[computer, letGo].filter((ability) => !!ability),
    ...powersOf(actor, 'talk').filter(({ id, byHand }) => !without.includes(id) && !(byHand && computer))
  ];
  const base = z.object({
    memory: z.string().nullable(),
    sentimentDelta: z.number().describe('-25 to 25'),
    conduct: z.enum(['fine', 'pointless', 'pushy', 'abusive', 'threatening', 'fraudulent']),
    text: z.string().nullable(),
    ...(mails && {
      letter: z
        .object({ subject: z.string(), text: z.string() })
        .nullable()
        .describe(
          'these two write each other emails: the mail they send after this talk, complete, saying what was really agreed and what happens next; null when nobody would write one. Then text is null.'
        )
    })
  });
  const answer = (await brain.json({
    task: 'talk.after',
    lane,
    system: AFTER,
    maxTokens: 1200,
    schema: powers.length ? base.extend({ actions: actionsOf(powers) }) : base,
    prompt: [
      context(
        actor,
        transcript
          .map(({ text }) => text)
          .join(' ')
          .slice(-600)
      ),
      `They talked to the player ${PLACE[channel] ?? 'on the phone'}.`,
      situation && `<situation>\n${situation}\n</situation>`,
      done.length > 0 && `<done>\n${done.map(oneLine).join('\n')}\n</done>`,
      powers.length > 0 &&
        `<abilities>\n${powers.map(({ id, what }) => `${id}: ${what}`).join('\n')}\n</abilities>`,
      `<conversation>\n${transcriptOf(actor, transcript, 120)}\n(The talk is over.)\n</conversation>`
    ]
      .filter(Boolean)
      .join('\n')
  })) as z.infer<typeof base> & {
    actions?: RawAction[];
    letter?: { subject: string; text: string } | null;
  };
  noteAbout(actorId, answer.memory?.trim() || null, clamp(answer.sentimentDelta, -25, 25), 6, over);
  addStrike(actorId, answer.conduct);
  // Whoever was in the middle of something when they were spoken to takes the words along to it.
  const words = transcript.filter(({ from }) => from === 'player').map(({ text }) => oneLine(text));
  if (words.length && jobNow(actorId))
    bringNews(
      actorId,
      `They have just talked with ${playerName()} ${PLACE[channel] ?? 'on the phone'}. What ${playerName()} said there: ${words.join(' / ').slice(-900)}`
    );
  const seen = new Set<string>();
  for (const action of answer.actions ?? []) {
    const power = powers.find(({ id }) => id === action.id);
    const args = argsOf(action);
    if (!power || seen.has(power.id) || (power.allow?.(args) ?? true) !== true) continue;
    seen.add(power.id);
    if (power.id === letGo?.id) letGo.run({});
    else if (power.id === computer?.id) sitDown(actorId, args, 15 * SECOND, place);
    else schedule('actor.act', { actorId, powerId: power.id, args }, { in: 20 * SECOND });
  }
  return {
    text: answer.text?.trim() || undefined,
    ...(answer.letter?.text.trim() && {
      letter: { subject: answer.letter.subject.trim(), text: answer.letter.text.trim() }
    })
  };
}

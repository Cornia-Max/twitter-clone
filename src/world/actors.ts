import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock, DAY, MINUTE, SECOND, WEEK } from '@/kernel/clock';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { clamp } from '@/kernel/rng';
import { inHomeTime, worldBrief } from './brief';
import { activeEmployees } from './company';
import { perform } from './deeds';
import { deskWork } from './account-desk/hook';
import { atComputer, atWork, handOver, leaveIt, nudge, PROMISED, sitDown, workOf } from './hands/begin';
import { officeOf } from './governments';
import { agreedDate, newToThem, officeObjects, withoutHomework } from './governments/manners';
import { officeCard } from './governments/voice';
import { overlap, recall, record } from './journal';
import { lookUp } from './lookup';
import { heard, objectTo, standpoint, thinkFirst } from './partners';
import { harmless, isKnownAccount, readable, rememberPlace, withoutCommand } from './pay';
import { noticeNumber, wishForCall } from './phone-number';
import { saidWithout } from './pictures';
import { powersOf } from './powers';
import { withoutNotes } from './manner';
import { playerName, withoutRole } from './player';
import { keepWords, lastCall } from './ringing';
import { standMark } from './fans/mark';
import { insideMark } from './story/door';
import { untitled } from './voice/untitled';
import type {
  Ability,
  AbilityArgs,
  Actor,
  Channel,
  Conduct,
  ConverseRequest,
  ConverseResult,
  PlannedAction,
  Platform
} from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { Lane } from '@/brain';

/** Everyone the world remembers. Throwaway bystanders need not be stored; anyone the player interacts with is. */
export const actors = createSlice('actors', () => ({ byId: {} as Record<Id, Actor> }), {
  compact: (s) => {
    const all = Object.values(s.byId);
    if (all.length <= 3000) return s;
    // Forget strangers first, never someone with shared history.
    const keep = all
      .sort(
        (a, b) =>
          b.relation.familiarity +
          (b.relation.notes.length ? 100 : 0) -
          (a.relation.familiarity + (a.relation.notes.length ? 100 : 0))
      )
      .slice(0, 2500);
    return { byId: Object.fromEntries(keep.map((a) => [a.id, a])) };
  }
});

export const getActor = (id: Id): Actor | undefined => actors.get().byId[id];
export const useActor = (id: Id | undefined): Actor | undefined =>
  actors.use((s) => ({ actor: id ? s.byId[id] : undefined })).actor;

export function findActor(platform: Platform, handle: string): Actor | undefined {
  const wanted = handle.toLowerCase().replace(/^@/, '');
  return Object.values(actors.get().byId).find((actor) => actor.handles[platform]?.toLowerCase() === wanted);
}

/** Adds or refreshes an actor; relation and memory of an existing one are always kept. */
export function rememberActor(actor: Actor): Actor {
  actors.set((s) => {
    const known = s.byId[actor.id];
    s.byId[actor.id] = known
      ? { ...known, ...actor, handles: { ...known.handles, ...actor.handles }, relation: known.relation }
      : actor;
  });
  return actors.get().byId[actor.id];
}

/** Records something this person will remember about the player, and how they feel about it. */
export function noteAbout(
  actorId: Id,
  text: string | null,
  sentimentDelta = 0,
  familiarityDelta = 2,
  at: Ms = clock.now()
): void {
  const known = getActor(actorId);
  if (!known) return;
  // What no longer fits in the head is still in the journal, and comes back when it matters.
  if (text)
    for (const note of known.relation.notes.slice(0, -14))
      record({ text: `${known.name}: ${note.text}`, who: [actorId], at: note.at, weight: 0.2 });
  actors.set((s) => {
    const { relation } = s.byId[actorId];
    relation.sentiment = clamp(relation.sentiment + sentimentDelta, -100, 100);
    relation.familiarity = clamp(relation.familiarity + familiarityDelta, 0, 100);
    relation.lastContactAt = Math.max(relation.lastContactAt ?? 0, at);
    if (text) relation.notes = [...relation.notes.slice(-14), { at, text }].toSorted((a, b) => a.at - b.at);
  });
}

const STRIKES: Record<Conduct, number> = {
  fine: -0.5,
  pointless: 1,
  pushy: 1,
  abusive: 3,
  threatening: 5,
  fraudulent: 5
};

/** How much the player has tried someone's patience lately: 0 not at all, 4 and more a lot. Halves every week. */
export function strikesOf(actor: Actor, now: Ms = clock.now()): number {
  const { strikes = 0, strikesAt = now } = actor.relation;
  return strikes * 0.5 ** (Math.max(0, now - strikesAt) / WEEK);
}

export function addStrike(actorId: Id, conduct: Conduct): void {
  actors.set((s) => {
    const actor = s.byId[actorId];
    if (!actor) return;
    actor.relation.strikes = clamp(strikesOf(actor) + STRIKES[conduct], 0, 12);
    actor.relation.strikesAt = clock.now();
  });
}

const describe = (value: number, low: string, mid: string, high: string): string =>
  value < 0.34 ? low : value > 0.66 ? high : mid;

const between = (value: number, steps: [number, string][], highest: string): string =>
  steps.find(([below]) => value < below)?.[1] ?? highest;

/** How somebody stands with the player, in words: a number says nothing about how they will treat them. */
const standing = ({ sentiment, familiarity }: Actor['relation']): string =>
  [
    between(
      familiarity,
      [
        [10, 'has only heard of them'],
        [30, 'has dealt with them a little'],
        [65, 'knows them']
      ],
      'knows them very well'
    ),
    between(
      sentiment,
      [
        [-60, 'cannot stand them'],
        [-25, 'dislikes them'],
        [-8, 'is wary of them'],
        [15, 'has no feelings for them either way'],
        [40, 'gets on with them'],
        [70, 'likes them']
      ],
      'is very fond of them'
    )
  ].join(', ');

/** "This afternoon" in a note means the afternoon of that day. Without the distance it is read as today's. */
function howLongAgo(at: Ms): string {
  const days = Math.round((clock.now() - at) / DAY);
  return days < 1 ? '' : `, ${days === 1 ? '1 day' : `${days} days`} ago`;
}

/** Prompt block describing who someone is, including what they remember. */
export function actorCard(actor: Actor): string {
  const { traits: t, relation } = actor;
  const office = officeCard(actor);
  const lines = [
    `Name: ${actor.name}${actor.real ? ' (REAL identity, simulated)' : ' (fictional)'}; type: ${actor.kind.replace('_', ' ')}`,
    actor.occupation &&
      `Occupation: ${actor.occupation}${actor.age ? `, ${actor.age}` : ''}${actor.location ? `, ${actor.location}` : ''}`,
    (actor.headline || actor.bio) &&
      (actor.headline || actor.bio) !== actor.occupation &&
      `Profile: ${actor.headline || actor.bio}`,
    ...office,
    `Audience: ${actor.reach.toLocaleString('en-US')}`,
    actor.interests.length > 0 && `Into: ${actor.interests.join(', ')}`,
    `How they write, a habit they do not notice themselves: ${actor.voice}`,
    // Everybody knows what a real person is like. Guessed numbers would only say something else.
    !office.length &&
      !actor.real &&
      actor.kind !== 'org' &&
      actor.kind !== 'service' &&
      `Temperament: ${describe(t.warmth, 'cold', 'neutral', 'warm')}, ${describe(t.skepticism, 'trusting', 'sensible', 'very skeptical')}, ${describe(t.temper, 'patient', 'normal temper', 'short fuse')}, ${describe(t.humor, 'serious', 'some humour', 'jokes constantly')}, ${describe(t.techSavvy, 'not technical', 'average with tech', 'very technical')}`,
    relation.familiarity < 3 && !relation.notes.length
      ? 'The player: has never heard of them.'
      : `The player: ${standing(relation)} (${Math.round(relation.sentiment)} on a scale from -100 to 100).`,
    strikesOf(actor) >= 1.7 &&
      `Patience with the player: ${strikesOf(actor) > 3.3 ? 'almost gone after repeated bad behaviour' : 'wearing thin, they have wasted their time or misbehaved'}.`,
    standpoint(actor.id),
    insideMark(actor),
    actor.kind === 'persona' && !actor.real && standMark(actor),
    ...relation.notes
      .slice(-8)
      .map(
        (note) =>
          `Remembers (${inHomeTime(note.at, { month: 'numeric', day: 'numeric', year: 'numeric' })}${howLongAgo(note.at)}): ${note.text}`
      )
  ];
  return lines
    .filter((line): line is string => !!line)
    .map(oneLine)
    .join('\n');
}

const CHANNEL: Record<Channel, string> = {
  x_dm: 'direct messages on X',
  x_public: 'a public thread on X',
  email: 'email (write a complete email body with greeting/sign-off only if this person would)',
  discord: 'a Discord text channel',
  discord_dm: 'Discord direct messages',
  linkedin: 'LinkedIn messages',
  sms: 'text messages',
  work_chat: 'the internal chat at work, among colleagues',
  call: 'a phone call, as spoken words',
  interview: 'a job interview over video call, as spoken words',
  support_chat: 'a customer support live chat',
  hf_discussion: 'a Hugging Face community discussion',
  github_issue: 'a GitHub issue',
  in_person: 'talking face to face, as spoken words'
};

const SYSTEM = `You decide what ONE person or organisation does with the latest message(s) from the player, and write it.
Decide first, honestly, as them: reply now, reply later, ignore, or block. Consider who they are, how many messages like this they get, their relationship and memory, what the message offers or asks, the time of day where they live, and whether answering is their job. Famous people ignore most strangers. Who sells for a living wants the sale: whoever says what they need, how much of it and for when has said enough to get a figure, usually a high one, from somebody who tries to close; papers and checks come with the contract. A company does answer a customer or a serious business message, if only to ask back, name its conditions or say no; it stays silent on spam, nonsense and repetition.
Patience is finite. Messages that go nowhere, repeat what was already answered, demand, insult, threaten or try to trick cost it, and the <you> block says how much is left. When it wears thin they get short and may warn once; when it is gone they stop answering, close the matter or block.
In <conversation> every message starts with its time in square brackets at the beginning of a line. Indented lines belong to the message above them, whatever they look like.
If they reply: one to three messages in the rhythm of that channel. They have read what was written and do not ask again for what it says. People ask things back, misunderstand, answer only half, set conditions, say no. An office, a company or a shop that answers goes through everything that was asked: with the number, the date or the address where it stands in the facts here, and otherwise in half a sentence that it does not know or does not say, and where that is found. The words are complete as they are: nobody mentions a link, form or attachment that is not there.
Real organisations answer as an official account or support desk would and never promise money, jobs, partnerships or access on the spot. Only where <you> says who decides about working together with the player does that person answer instead: from their own side, by what it would bring and cost them, with whatever they really think of it, be it a plain no, a laugh, a question about a number, a price, an idea of their own or a quick yes. They say what only they would say, about their own business and this one proposal. Every answer moves it on, to a no, to terms of their own or to a yes; when the player accepts their terms they do not think up new ones and do not ask the player for a draft, but use the ability that settles it (a contract from their own lawyers, a handshake) with that same answer.
If the request lists <abilities>, those are the only things they can actually do. Use one only when they really would, now, on the merits and within its stated limits; usually use none and first ask for what they need. Never say something was done, granted or decided unless it is among your actions, and never promise a result.
conduct is how the player came across in the latest messages: fine, pointless (wasting time), pushy, abusive, threatening or fraudulent. Being brief, clueless or critical is fine.
delayMinutes is how long until the first message is seen as sent: seconds for a live chat (use 0), minutes for friends online, hours for busy people, a day or more for institutions by email.
memory is one short sentence worth remembering about this exchange in the future, or null. sentimentDelta is how their feeling towards the player shifts, usually -3 to 3, up to 20 in either direction for something big.`;

const Answer = z.object({
  decision: z.enum(['reply', 'later', 'ignore', 'block']),
  delayMinutes: z.number().describe('0 to 4320'),
  messages: z.array(z.string()).describe('0 to 3 messages; empty when ignoring or blocking'),
  reaction: z.string().nullable().describe('a single emoji reaction to the last message, or null'),
  memory: z.string().nullable(),
  sentimentDelta: z.number().describe('-20 to 20'),
  conduct: z.enum(['fine', 'pointless', 'pushy', 'abusive', 'threatening', 'fraudulent'])
});

/** Comes first, so that the decision follows from it. */
const Weighed = z.object({
  standing: z
    .string()
    .describe(
      'one sentence to themselves that nobody reads: what they stand to earn or lose here, and what somebody sensible in their place would still need before going ahead, which may be nothing any more'
    )
});

const withActions = (abilities: Ability[]) =>
  Answer.extend({
    actions: z
      .array(
        z.object({
          id: z.enum(abilities.map(({ id }) => id) as [string, ...string[]]),
          amount: z.number().nullable(),
          text: z.string().nullable()
        })
      )
      .describe(
        'what is really done with this answer: a meeting, a price, a contract or a call they say yes to in messages is only real with its ability here; else empty'
      )
  });

interface Planned extends PlannedAction {
  ability: Ability;
  /** Why it cannot be done, if it cannot. */
  refusal?: string;
}

function plan(
  abilities: Ability[],
  actions: { id: string; amount: number | null; text: string | null }[]
): Planned[] {
  const seen = new Set<string>();
  return actions.flatMap(({ id, amount, text }) => {
    const ability = abilities.find((a) => a.id === id);
    if (!ability || seen.has(id)) return [];
    seen.add(id);
    const args: AbilityArgs = {
      ...(amount !== null && Number.isFinite(amount) && { amount }),
      ...(text?.trim() && { text: text.trim() })
    };
    const allowed = ability.allow?.(args) ?? true;
    return [{ abilityId: id, args, ability, refusal: allowed === true ? undefined : allowed }];
  });
}

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'actor.act': { actorId: Id; powerId: string; args: AbilityArgs };
    'actor.unblock': { actorId: Id };
  }
}

/**
 * Lets someone use one of their powers (src/world/powers.ts), if they still have it and it is still possible. Returns what
 * happened in one sentence, which they and the world remember.
 */
export async function act(
  actorId: Id,
  powerId: string,
  args: AbilityArgs = {},
  at: Ms = clock.now()
): Promise<string | null> {
  const result = await perform(actorId, powerId, args, at);
  return ('done' in result && result.done) || null;
}

onTask('actor.act', async ({ actorId, powerId, args }, task) => {
  try {
    await act(actorId, powerId, args, task.at);
  } catch (error) {
    if (error instanceof BrainError && waitedFor(task) < DAY) return { retryIn: 10 * MINUTE };
    throw error;
  }
});

/** Where one can block somebody. Companies still read what reaches them elsewhere: bad manners there only cost patience. */
const SOCIAL: Channel[] = ['x_dm', 'x_public', 'discord', 'discord_dm', 'linkedin'];
const canBlock = ({ kind }: Actor, channel: Channel): boolean =>
  (kind !== 'org' && kind !== 'service') || SOCIAL.includes(channel);

/** Nobody keeps a list forever: patient people come round after a month, others after half a year. */
function blockPlayer({ id, traits }: Actor): void {
  actors.set((s) => {
    const target = s.byId[id];
    if (target) target.relation.blockedPlayer = true;
  });
  schedule('actor.unblock', { actorId: id }, { in: (30 + 150 * traits.temper) * DAY, key: `unblock:${id}` });
}

onTask('actor.unblock', ({ actorId }) =>
  actors.set((s) => {
    const actor = s.byId[actorId];
    if (actor) actor.relation.blockedPlayer = false;
  })
);

/** One mind, one conversation turn, any channel. Updates memory, mood and patience as a side effect. */
export async function converse(request: ConverseRequest, lane: Lane = 'react'): Promise<ConverseResult> {
  const actor = getActor(request.actorId);
  // Days may be skipped while they think. What they remember of it happened now.
  const began = clock.now();
  const blocked = actor?.relation.blockedPlayer && canBlock(actor, request.channel);
  if (!actor || !actor.simulatable || (blocked && !request.mustReply))
    return { decision: 'ignore', delayMs: 0, messages: [] };

  // Whoever reads a key has it. And whoever is at work for this very chat answers there: one mind, one voice.
  const spoken = request.transcript.filter(({ from }) => from === 'player');
  spoken.forEach(({ text }, i) => handOver(actor.id, text, i === spoken.length - 1));
  noticeNumber(actor.id, request.channel, spoken);
  const working = request.place && atWork(actor.id, request.place);
  if (working) {
    nudge(working, clock.now() + 2 * SECOND);
    return { decision: 'ignore', delayMs: 0, messages: [] };
  }

  const transcript = request.transcript
    .slice(-30)
    .map((line) => {
      const who =
        line.from === 'player'
          ? playerName()
          : (line.name ?? (line.from === 'actor' ? actor.name : 'Someone'));
      const at = inHomeTime(line.at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      return `[${at}] ${oneLine(who)}: ${quoted(readable(line.text))}`;
    })
    .join('\n');

  // Whether to pick up the phone is decided at once. Everybody else has the time to look something up before they write.
  const facts = ['call', 'interview', 'in_person'].includes(request.channel)
    ? ''
    : await lookUp({ who: actor, transcript: request.transcript, channel: request.channel, lane });
  // Whoever has the player as a customer works in the record first and says afterwards what was done there.
  const desk = request.owners ? undefined : await deskWork(actor, request, lane);
  if (!desk?.engaged) await thinkFirst(actor, request.transcript);
  const lastLine = request.transcript.filter(({ from }) => from === 'player').at(-1);
  const lastWords = lastLine?.text;
  const said = request.transcript.map(({ text }) => text).join('\n');
  const told = spoken.map(({ text }) => text).join('\n');
  // What is remembered of this very conversation is in it already.
  const remembered = recall({ actorId: actor.id, about: lastWords, limit: 8 })
    .filter((line) => overlap(line, said) < 0.75)
    .map(oneLine);
  const insider = activeEmployees().some(({ actorId }) => actorId === actor.id);
  const spokeOnPhone = request.channel === 'call' ? '' : lastCall(actor.id);

  const ask = async (abilities: Ability[], refusals: string[]) => {
    const blocks = [
      worldBrief({ insider }),
      `<you>\n${actorCard(actor)}\n</you>`,
      remembered.length > 0 &&
        `<known_about_player>\nWhat they lived through with the player or could have read somewhere:\n${remembered.join('\n')}\n</known_about_player>`,
      spokeOnPhone && `<last_phone_call>\n${spokeOnPhone}\n</last_phone_call>`,
      `Channel: ${CHANNEL[request.channel]}`,
      request.situation && `<situation>\n${request.situation}\n</situation>`,
      desk?.block,
      workOf(actor, !!request.place),
      facts,
      abilities.length > 0 &&
        `<abilities>\n${abilities.map(({ id, what }) => `${id}: ${what}`).join('\n')}\n</abilities>`,
      refusals.length > 0 &&
        `<not_possible>\nThey looked into this and it cannot be done, so the answer must not claim or promise it:\n${refusals.join('\n')}\n</not_possible>`,
      `<conversation>\n${transcript}\n</conversation>`,
      saidWithout(request.transcript.at(-1) === lastLine ? lastWords : undefined),
      request.channel !== 'call' &&
        !desk &&
        wishForCall(lastWords, lastLine && { actorId: actor.id, at: lastLine.at }),
      request.mustReply || desk?.engaged
        ? 'They must answer: decision is "reply".'
        : request.theirJob
          ? "Reading and answering this is somebody's job there. Silence is only for spam, nonsense and people who used up their patience."
          : 'Silence is allowed.'
    ];
    const call = {
      task: `converse.${request.channel}`,
      lane,
      system: SYSTEM,
      prompt: blocks.filter(Boolean).join('\n')
    };
    if (!abilities.length) {
      const schema = request.weigh ? Weighed.extend(Answer.shape) : Answer;
      return { answer: await brain.json({ ...call, schema }), planned: [] as Planned[] };
    }
    const full = withActions(abilities);
    const answer = await brain.json({
      ...call,
      schema: request.weigh ? Weighed.extend(full.shape) : full
    });
    return { answer, planned: plan(abilities, answer.actions) };
  };

  const offered = (request.abilities ?? []).filter(({ id }) => !desk?.taken(id));
  // Whoever governs has a staff: they order things, they do not sit down at a computer for somebody.
  const computer = officeOf(actor) ? null : atComputer(actor, request.place);
  const letGo = leaveIt(actor, request.place);
  const powers = powersOf(actor, 'talk').filter(
    ({ id, byHand }) =>
      !(byHand && computer) &&
      !desk?.taken(id) &&
      // The desk that keeps the player as a customer has no part in what the owners say about their company.
      !(id === 'customer_account' && request.owners) &&
      !offered.some((ability) => ability.id === id) &&
      // What they write there already is their answer in public; done as a deed too, it would stand there twice.
      !(id === 'answer_on_x' && request.channel === 'x_public')
  );
  let abilities = [...offered, ...(computer ? [computer] : []), ...(letGo ? [letGo] : []), ...powers];
  const refusals: string[] = [];
  let { answer, planned } = await ask(abilities, refusals);
  while (planned.some(({ refusal }) => refusal)) {
    const impossible = planned.filter(({ refusal }) => refusal);
    // What they write has to match what can happen, so they write it again knowing the outcome. Whoever then tries the
    // next impossible thing has to answer without doing anything.
    abilities = refusals.length
      ? []
      : abilities.filter(({ id }) => !impossible.some(({ abilityId }) => abilityId === id));
    refusals.push(...impossible.map(({ ability, refusal }) => `${ability.id}: ${refusal}`));
    ({ answer, planned } = await ask(abilities, refusals));
  }

  const does = (): string[] => planned.map(({ abilityId }) => abilityId);
  const inChat = (messages: string[]): string[] =>
    request.channel.startsWith('x') ? withoutHomework(actor, messages, request.transcript) : messages;
  answer = { ...answer, messages: inChat(answer.messages) };
  const objection =
    objectTo(actor.id, answer.messages, does(), request.transcript) ??
    officeObjects(actor, answer.messages, request.transcript, does());
  if (objection) {
    const again = await ask(abilities, [...refusals, objection]);
    if (!again.planned.some(({ refusal }) => refusal)) {
      ({ answer, planned } = again);
      answer = { ...answer, messages: inChat(answer.messages) };
    }
  }
  // They have named a day all the same: then it is a date, and it stands in the calendar.
  const agreed = agreedDate(actor, answer.messages, request.transcript, does());
  const invite = agreed && powers.find(({ id }) => id === 'invite_over');
  if (invite && invite.allow?.({ text: agreed }) === true)
    planned.push({ abilityId: invite.id, args: { text: agreed }, ability: invite });

  const words = answer.messages
    .map((m) => untitled(harmless(withoutRole(withoutNotes(m.trim(), actor.voice)), isKnownAccount), told))
    .filter(Boolean)
    .slice(0, 3);
  // What stands in a command is on its card, and nobody says it a second time.
  const messages = planned.some(({ ability }) => ability.adds)
    ? words.map(withoutCommand).filter(Boolean)
    : [...words];
  const mustReply = request.mustReply || !!desk?.engaged;
  if (words.length && (mustReply || ['reply', 'later'].includes(answer.decision)))
    for (const { ability, args } of planned) {
      const added = ability.adds?.(args, { channel: request.channel });
      if (added && request.place) rememberPlace(actor.id, request.place.app, request.place.ref);
      if (added && request.channel === 'email' && messages.length)
        messages[messages.length - 1] += `\n\n${added}`;
      else if (added) messages.push(added);
    }
  if (!messages.length) messages.push(...words);
  const decision =
    mustReply && messages.length
      ? 'reply'
      : messages.length
        ? answer.decision
        : answer.decision === 'block'
          ? 'block'
          : 'ignore';
  const plans = planned.find(({ abilityId }) => abilityId === computer?.id);
  // What they now set out to do has not happened yet, whatever they already see in front of them.
  const memory = plans
    ? `${PROMISED} ${(plans.args.text ?? '').split('\n')[0].slice(0, 160)}`
    : newToThem(actor, answer.memory);
  noteAbout(actor.id, memory, clamp(answer.sentimentDelta, -20, 20), decision === 'reply' ? 4 : 1, began);
  addStrike(actor.id, answer.conduct);
  const thought = clamp(answer.delayMinutes, 0, 4320) * MINUTE;
  const delayMs = Math.max(2 * SECOND, request.leaves?.(thought) ?? thought);
  heard(
    actor.id,
    request.channel,
    request.transcript,
    decision === 'reply' || decision === 'later' ? messages : [],
    request.leaves ? delayMs : thought
  );
  keepWords(
    actor.id,
    request.channel,
    request.transcript,
    decision === 'reply' || decision === 'later' ? messages : []
  );
  if (decision === 'block' && canBlock(actor, request.channel)) blockPlayer(actor);

  if (letGo && planned.some(({ abilityId }) => abilityId === letGo.id)) letGo.run({});
  if (plans) sitDown(actor.id, plans.args, delayMs, request.place);
  // Their own powers take effect by themselves; what the caller offered is the caller's to carry out.
  const bare = (text = ''): string => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  // Under a post they have just said it to everybody: a deed with the very same words would be a second copy of it.
  const isSaid = (text?: string): boolean =>
    request.channel === 'x_public' && !!bare(text) && messages.some((one) => bare(one) === bare(text));
  for (const { abilityId, args } of planned)
    if (powers.some(({ id }) => id === abilityId) && !isSaid(args.text))
      schedule('actor.act', { actorId: actor.id, powerId: abilityId, args }, { in: delayMs });
  desk?.settle(delayMs);

  return {
    decision,
    delayMs,
    messages: decision === 'ignore' || decision === 'block' ? [] : messages,
    reaction: answer.reaction?.trim() || undefined,
    conduct: answer.conduct,
    actions: [
      ...(desk?.actions ?? []),
      ...planned
        .filter(({ abilityId }) => offered.some(({ id }) => id === abilityId))
        .map(({ abilityId, args }) => ({ abilityId, args }))
    ]
  };
}

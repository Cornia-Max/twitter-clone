import { z } from 'zod';
import { brain } from '@/brain';
import { clock, MINUTE, SECOND } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { clamp } from '@/kernel/rng';
import { worldBrief } from './brief';
import { playerName } from './player';
import type { Actor, Channel, ConverseRequest, ConverseResult, Platform } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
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
export function noteAbout(actorId: Id, text: string | null, sentimentDelta = 0, familiarityDelta = 2): void {
  actors.set((s) => {
    const actor = s.byId[actorId];
    if (!actor) return;
    const { relation } = actor;
    relation.sentiment = clamp(relation.sentiment + sentimentDelta, -100, 100);
    relation.familiarity = clamp(relation.familiarity + familiarityDelta, 0, 100);
    relation.lastContactAt = clock.now();
    if (text) relation.notes = [...relation.notes.slice(-14), { at: clock.now(), text }];
  });
}

const describe = (value: number, low: string, mid: string, high: string): string =>
  value < 0.34 ? low : value > 0.66 ? high : mid;

/** Prompt block describing who someone is, including what they remember. */
export function actorCard(actor: Actor): string {
  const { traits: t, relation } = actor;
  const lines = [
    `Name: ${actor.name}${actor.real ? ' (REAL identity, simulated)' : ' (fictional)'}; type: ${actor.kind.replace('_', ' ')}`,
    actor.occupation &&
      `Occupation: ${actor.occupation}${actor.age ? `, ${actor.age}` : ''}${actor.location ? `, ${actor.location}` : ''}`,
    (actor.headline || actor.bio) && `Profile: ${actor.headline || actor.bio}`,
    `Audience: ${actor.reach.toLocaleString('en-US')}`,
    actor.interests.length > 0 && `Into: ${actor.interests.join(', ')}`,
    `Writes: ${actor.voice}`,
    actor.kind !== 'org' &&
      actor.kind !== 'service' &&
      `Temperament: ${describe(t.warmth, 'cold', 'neutral', 'warm')}, ${describe(t.skepticism, 'trusting', 'sensible', 'very skeptical')}, ${describe(t.temper, 'patient', 'normal temper', 'short fuse')}, ${describe(t.humor, 'serious', 'some humour', 'jokes constantly')}, ${describe(t.techSavvy, 'not technical', 'average with tech', 'very technical')}`,
    `Relationship to player: sentiment ${Math.round(relation.sentiment)}/100, familiarity ${Math.round(relation.familiarity)}/100${relation.familiarity < 3 ? ' (has never heard of them)' : ''}`,
    ...relation.notes
      .slice(-8)
      .map((note) => `Remembers (${new Date(note.at).toLocaleDateString('en-US')}): ${note.text}`)
  ];
  return lines.filter(Boolean).join('\n');
}

const CHANNEL: Record<Channel, string> = {
  x_dm: 'direct messages on X',
  x_public: 'a public thread on X',
  email: 'email (write a complete email body with greeting/sign-off only if this person would)',
  discord: 'a Discord text channel',
  discord_dm: 'Discord direct messages',
  linkedin: 'LinkedIn messages',
  sms: 'text messages',
  call: 'a phone call, as spoken words',
  interview: 'a job interview over video call, as spoken words',
  support_chat: 'a customer support live chat',
  hf_discussion: 'a Hugging Face community discussion',
  github_issue: 'a GitHub issue'
};

const SYSTEM = `You decide what ONE person or organisation does with the latest message(s) from the player, and write it.
Decide first, honestly, as them: reply now, reply later, ignore, or block. Consider who they are, how many messages like this they get, their relationship and memory, what the message offers or asks, the time of day where they live, and whether answering is their job. Ignoring is the default for strangers contacting famous accounts.
If they reply: one to three messages in the rhythm of that channel. People ask things back, misunderstand, answer only half, set conditions, say no.
Real organisations answer as an official account or support desk would and never promise money, jobs, partnerships or access on the spot.
delayMinutes is how long until the first message is seen as sent: seconds for a live chat (use 0), minutes for friends online, hours for busy people, a day or more for institutions by email.
memory is one short sentence worth remembering about this exchange in the future, or null. sentimentDelta is how their feeling towards the player shifts, usually -3 to 3, up to 20 in either direction for something big.`;

const Answer = z.object({
  decision: z.enum(['reply', 'later', 'ignore', 'block']),
  delayMinutes: z.number().describe('0 to 4320'),
  messages: z.array(z.string()).describe('0 to 3 messages; empty when ignoring or blocking'),
  reaction: z.string().nullable().describe('a single emoji reaction to the last message, or null'),
  memory: z.string().nullable(),
  sentimentDelta: z.number().describe('-20 to 20')
});

/** One mind, one conversation turn, any channel. Updates memory and mood as a side effect. */
export async function converse(request: ConverseRequest, lane: Lane = 'react'): Promise<ConverseResult> {
  const actor = getActor(request.actorId);
  if (!actor || !actor.simulatable || (actor.relation.blockedPlayer && !request.mustReply))
    return { decision: 'ignore', delayMs: 0, messages: [] };

  const transcript = request.transcript
    .slice(-30)
    .map((line) => {
      const who =
        line.from === 'player'
          ? playerName()
          : (line.name ?? (line.from === 'actor' ? actor.name : 'Someone'));
      return `[${new Date(line.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}] ${who}: ${line.text}`;
    })
    .join('\n');

  const answer = await brain.json({
    task: `converse.${request.channel}`,
    lane,
    system: SYSTEM,
    prompt: `${worldBrief()}\n<you>\n${actorCard(actor)}\n</you>\nChannel: ${CHANNEL[request.channel]}\n${request.situation ? `<situation>\n${request.situation}\n</situation>\n` : ''}<conversation>\n${transcript}\n</conversation>\n${request.mustReply ? 'They must answer: decision is "reply".' : 'Silence is allowed.'}`,
    schema: Answer
  });

  const messages = answer.messages
    .map((m) => m.trim())
    .filter(Boolean)
    .slice(0, 3);
  const decision =
    request.mustReply && messages.length
      ? 'reply'
      : messages.length
        ? answer.decision
        : answer.decision === 'block'
          ? 'block'
          : 'ignore';
  noteAbout(actor.id, answer.memory, clamp(answer.sentimentDelta, -20, 20), decision === 'reply' ? 4 : 1);
  if (decision === 'block')
    actors.set((s) => {
      const target = s.byId[actor.id];
      if (target) target.relation.blockedPlayer = true;
    });

  return {
    decision,
    delayMs: Math.max(2 * SECOND, clamp(answer.delayMinutes, 0, 4320) * MINUTE),
    messages: decision === 'ignore' || decision === 'block' ? [] : messages,
    reaction: answer.reaction?.trim() || undefined
  };
}

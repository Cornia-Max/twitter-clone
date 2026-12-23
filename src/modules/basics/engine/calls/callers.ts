import { clock, DAY, HOUR } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { customerDesk } from '@/world/desks';
import { fileOf } from '@/world/account-desk/files';
import { describeFile } from '@/world/account-desk/work';
import { mail, sms } from '@/world/comms';
import { inHomeTime } from '@/world/brief';
import { howTheyKnowPhone } from '@/world/phone-number';
import { kindOfCall, planWith, writtenBefore } from '@/world/ringing';
import { playerName } from '@/world/player';
import { contactsState } from '../contacts-state';
import { isPerson, knows } from '../directory';
import { numberKey } from '../numbers';
import { calls } from './state';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { IncomingCall } from '@/contracts/system';
import type { Call } from './machine';
import type { LogEntry } from './state';

/* Who may ring the player, what whoever rings knows, and what is still open from a call that did not come about. */

const inContacts = (actor: Actor): boolean =>
  knows(actor) || Object.values(contactsState.get().own).some(({ actorId }) => actorId === actor.id);

/** The two have to do with each other: written, talked, a customer, somebody in the contacts. */
export const dealtWith = (actor: Actor): boolean =>
  inContacts(actor) ||
  !!fileOf(actor.id) ||
  !!planWith(actor.id) ||
  sms.get().messages.some(({ actorId, direction }) => actorId === actor.id && direction === 'out') ||
  mail.get().items.some((m) => m.actorId === actor.id && m.folder !== 'spam') ||
  calls.get().log.some((e) => e.actorId === actor.id && (e.direction === 'out' || e.durationMs > 0)) ||
  /the account the player has|an email the player sent|gave it to you/.test(howTheyKnowPhone(actor) ?? '');

/** What the player set in the Phone app. An agreed call is never held back. */
export function getsThrough(actor: Actor, { expected, matter, spam }: IncomingCall): boolean {
  const { whoRings } = calls.get();
  // What a real office has at stake with the player gets through, a stranger's story about it does not.
  if (expected || (matter && !spam) || !whoRings || whoRings === 'everyone') return true;
  return whoRings === 'contacts' ? inContacts(actor) : dealtWith(actor);
}

/** The network warns of numbers that others have complained about. It does not know all of them. */
export const looksLikeSpam = (number: string, nuisance: boolean | undefined): boolean =>
  !!nuisance && hash(`complaints:${numberKey(number)}`) % 100 < 60;

/** The last call from there that nobody took or that broke off, as long as somebody there still wants something. */
export function openFrom(number: string): LogEntry | undefined {
  const key = numberKey(number);
  const last = calls
    .get()
    .log.find((e) => numberKey(e.number) === key && !(e.direction === 'out' && !e.durationMs));
  if (last?.direction !== 'in' || !last.situation || clock.now() - last.at > 4 * DAY) return undefined;
  return last.outcome === 'missed' || last.outcome === 'declined' || last.broke ? last : undefined;
}

/** Whether the two have been on the phone since then. */
export const talkedSince = (actorId: Id, since: Ms): boolean =>
  calls.get().log.some((e) => e.actorId === actorId && e.at + e.durationMs >= since && e.durationMs > 15_000);

/** What was said on the phone lately, for whoever writes to the player or decides about them. */
export function spoke(actorId: Id): string {
  const last = calls
    .get()
    .log.find(
      (e) =>
        e.actorId === actorId &&
        e.durationMs > 0 &&
        clock.now() - e.at < 14 * DAY &&
        e.lines?.some(({ from }) => from === 'player')
    );
  if (!last?.lines) return '';
  const them = last.as ? `${last.as.name} (${last.as.role})` : 'They';
  const lines = last.lines
    .filter(({ from }) => from === 'player' || from === 'them')
    .slice(-14)
    .map(
      ({ from, text, bot }) =>
        `${bot ? `${playerName()}'s assistant, a bot that may decide for them,` : from === 'player' ? playerName() : them}: "${text.slice(0, 260)}"`
    );
  return `${inHomeTime(last.at, { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}, ${
    last.direction === 'in' ? `${them} rang ${playerName()}` : `${playerName()} rang`
  }. What was said there holds as if it had been written:\n${lines.join('\n')}`;
}

/** They tried to reach the player by phone, and what for: whoever is written to now knows what they want. */
export function tried(actorId: Id): string {
  const last = calls.get().log.find((e) => e.actorId === actorId);
  if (last?.direction !== 'in' || !last.situation || clock.now() - last.at > 3 * DAY) return '';
  const how =
    last.outcome === 'declined'
      ? 'the call was declined'
      : last.outcome === 'missed'
        ? 'nobody picked up'
        : last.broke && 'the line went dead';
  return how
    ? `${last.as ? `${last.as.name} (${last.as.role})` : 'They'} rang ${playerName()} ${inHomeTime(last.at, { weekday: 'long', hour: 'numeric', minute: '2-digit' })} and ${how}. Why they rang: ${last.situation}\nThat is what they want from ${playerName()} and, unless it was settled in writing since, whoever writes now writes about exactly this and says what it is.`
    : '';
}

/** The part of the prompt that says who is on the line, why, and what they have in front of them. */
export function callersSide(call: Call, actor: Actor | undefined): string[] {
  const me = playerName();
  const { as } = call;
  const office = actor && !isPerson(actor);
  const agreed = actor && planWith(actor.id);
  const kind = kindOfCall(call.matter);
  const facts = office && !kind ? customerDesk(actor)?.facts : undefined;
  const file = office && !kind ? fileOf(actor.id) : undefined;
  const written = actor ? writtenBefore(actor) : '';
  return [
    as &&
      actor &&
      `The one speaking is ${as.name}, ${as.role} at ${actor.name}: one person with a job, a morning behind them and a way of talking of their own, not the voice of the company. The same person from the first word to the last.`,
    call.direction === 'in'
      ? `They rang ${me}. Why: ${call.situation}`
      : `They had tried to reach ${me} by phone and could not. Why: ${call.situation}\n${me} is ringing back now.`,
    call.from &&
      `How they have the number: ${call.from}. They say so when they are asked, and not otherwise.`,
    agreed &&
      `Agreed between them: a call on ${inHomeTime(agreed.at, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })} about ${agreed.subject ?? agreed.why.slice(0, 160)}.`,
    kind?.facts && call.matter && `<in_front_of_them>\n${kind.facts(call.matter.ref)}\n</in_front_of_them>`,
    (facts || file) &&
      `<in_front_of_them>\n${[facts, file && describeFile(file)].filter(Boolean).join('\n').slice(0, 3000)}\n</in_front_of_them>`,
    written && `<written_before>\n${written}\n</written_before>`,
    office &&
      'What they agree to on the phone is put into effect right after the call, and they say it like that. They do not decide what is not theirs to decide: then they say who does and by when.',
    office &&
      'The call is about what the player wants to talk about, and that is where it begins. A list that stands in a mail (papers, conditions) is never read out on the phone: half a sentence points to it once ("the papers from my mail"), and it is opened again only when the player asks. They answer what they are asked, as somebody who has done this for years: with an opinion, a rough range, how such things usually go and how long they take. Where the exact price or the yes is not theirs they still say what they would expect ("for that size people end up somewhere around ...", from the prices they have in front of them) and call it a guess, not an offer. Prices are said so that nobody mishears them: "three dollars fifty", not "three fifty".',
    'What is due on a day still to come is not late: before they say that a rent, a bill or an answer has not come they look at the date.',
    'It is a phone call, so it goes somewhere: they come to their point early, ask one thing, listen, and react to what they get. What they have said once is not told again: a question in between gets its short answer, and then it goes on from there. A name, company or number of the other side that stands nowhere here is asked for, never guessed. They hear when it is a bad moment and offer to ring later. They end the call themselves once the thing is settled.'
  ].filter((part): part is string => !!part);
}

/** Nobody leaves two messages about the same thing within the hour. */
export const leftMessage = (actorId: Id): boolean =>
  calls.get().voicemails.some((v) => v.actorId === actorId && clock.now() - v.at < HOUR);

/** The settings of the phone app. */
export const WHO_RINGS = [
  ['everyone', 'Everyone'],
  ['dealt', 'People and companies I deal with'],
  ['contacts', 'Contacts only']
] as const;
export type WhoRings = (typeof WHO_RINGS)[number][0];

/** Speaks with the words of the other end: greets itself by name, or says that it is the assistant. */
export function asTheOther(text: string, name: string, bot: string): boolean {
  const safe = (word: string): string => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const first = safe(name.trim().split(/\s+/)[0] ?? '');
  return (
    (!!first &&
      new RegExp(
        `^\\W*(?:no|yes|yeah|hi|hello|hey|thanks|thank you|ok|okay|sorry|understood|right|sure|good (?:morning|afternoon|evening))[,.!]? ${first}[,.!?]`,
        'i'
      ).test(text)) ||
    new RegExp(`\\b(?:this is|I am|I['\\u2019]m) ${safe(bot)}\\b`, 'i').test(text)
  );
}

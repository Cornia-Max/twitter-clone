import { brainAvailable } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { tryService } from '@/kernel/services';
import { skipping } from '@/kernel/time';
import { getActor } from './actors';
import { mail, sms } from './comms';
import { currentCompany } from './company';
import { inHomeTime } from './brief';
import { headlines } from './headlines';
import { localTime, orgOf, zoneOf } from './orgs';
import { hurried } from './pace';
import { howTheyKnowPhone } from './phone-number';
import { getPlayer, playerName } from './player';
import { grantPowers } from './powers';
import { seats } from './seats';
import type { Ability, Actor, Channel, TranscriptLine } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { IncomingCall } from '@/contracts/system';
import type { Power } from './powers';

/*
 * The player's phone rings. Whoever has a reason says so in one line:
 *
 *   ringPlayer({ actorId, why: 'Their dog got out and is in your garden.' });
 *
 * Everything else happens here: it does not ring at night, not twice at once and not ten times a day; an agreed call
 * comes at its time and stands in the calendar; and when nobody could pick up, the missed call and the voicemail are
 * there. What is said is up to who rings and who picks up.
 */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'ringing.ring': { planId: Id };
  }
}

export interface RingRequest extends Pick<IncomingCall, 'as' | 'subject' | 'matter' | 'number' | 'spam'> {
  actorId: Id;
  /** The real reason, what they want from the call, and what they will not say. For whoever speaks, never shown. */
  why: string;
  /** When. Default: within a minute. */
  at?: Ms;
  /** The player asked for it, or the two agreed on it. */
  expected?: boolean;
  /** Cannot wait: rings at night, and also when there have been enough calls today. */
  urgent?: boolean;
  /** The two agreed that the player is the one who rings. They ask where the player was when nothing comes. */
  playerRings?: boolean;
}

interface Plan extends RingRequest {
  id: Id;
  at: Ms;
  madeAt: Ms;
  /** In the calendar. */
  eventId?: Id;
}

/** The last lines between them somewhere else, so that whoever rings knows every word that was written. */
interface Words {
  at: Ms;
  channel: Channel;
  lines: { mine: boolean; text: string }[];
}

export const ringing = createSlice(
  'ringing',
  () => ({
    plans: {} as Record<Id, Plan>,
    /** Calls nobody had asked for, for the daily measure. */
    unasked: [] as Ms[],
    words: {} as Record<Id, Words>
  }),
  {
    compact: (s) => ({
      ...s,
      unasked: s.unasked.slice(-30),
      words: Object.fromEntries(
        Object.entries(s.words)
          .sort(([, a], [, b]) => b.at - a.at)
          .slice(0, 40)
      )
    })
  }
);

/* ---------------------------------------------- what they can do on the line --------------------------------------- */

/** How a call with something at stake ended. */
export interface CallOver {
  actorId: Id;
  /** The player picked up. */
  met: boolean;
  lines: TranscriptLine[];
}

/** A kind of call with something on the screen of whoever rings: a held payment, a warrant, an appointment. */
export interface CallKind {
  /** What they see in front of them now. Asked for before every sentence. */
  facts?: (ref: string) => string;
  /** What the player's own phone knows about it, for whoever takes the call in their place. */
  records?: (ref: string) => string | undefined;
  /** While it is still open: how the player says yes to it with one tap, on their own phone. */
  confirm?: (ref: string) => { label: string; run: () => string } | undefined;
  /** What they can really do while they talk. `lines` is what was said so far. */
  abilities?: (ref: string, lines: TranscriptLine[]) => Ability[];
  /** The line is dead, or nobody picked up. */
  over?: (ref: string, call: CallOver) => void;
  /** They leave no voicemail, because `over` sends something else. */
  quiet?: boolean;
  /** A machine that rings: it plays its own fixed wording and understands keys and a few words. Nobody is asked. */
  recording?: (ref: string, heard: 'start' | 'silence' | MachineHears) => { says: string[]; over?: boolean };
}

/** What the player said or typed last. */
export interface MachineHears {
  said: string;
}

const kinds = new Map<string, CallKind>();
export function callKind(id: string, kind: CallKind): Unsubscribe {
  kinds.set(id, kind);
  return () => {
    if (kinds.get(id) === kind) kinds.delete(id);
  };
}
export const kindOfCall = (matter?: IncomingCall['matter']): CallKind | undefined =>
  matter && kinds.get(matter.kind);

/* ----------------------------------------------------- when it rings ----------------------------------------------- */

export const homeZone = (): string => getPlayer()?.home.timezone ?? 'UTC';
/** Nobody rings strangers, customers or friends between nine in the evening and eight in the morning. */
const decent = (at: Ms): boolean => {
  const { hour } = localTime(homeZone(), at);
  return hour >= 8 && hour < 21;
};
const isOffice = (actor: Actor): boolean => actor.kind === 'org' || actor.kind === 'service';

/** The next moment at which this one would ring by themselves. */
export function properTime(actor: Actor, at: Ms): Ms {
  const org = isOffice(actor) ? orgOf(actor) : undefined;
  for (let step = 0; step < 24 * 14; step++) {
    const then = at + step * HOUR;
    const there = org && localTime(zoneOf(org), then);
    if (
      decent(then) &&
      (!there || (there.weekday > 0 && there.weekday < 6 && there.hour >= 8 && there.hour < 19))
    )
      return step ? then + chaos.float(0, 40) * MINUTE : then;
  }
  return at;
}

/** The known house the player leads, when they do. It is no company of theirs, so it does not stand among those. */
export const leading = () => Object.values(seats.get().byId).find(({ status }) => status === 'active');

/** How often the player or their company stood in the news within a week. */
export const inTheNews = (): number => newsAbout().length;

export function newsAbout(): string[] {
  const company = (leading() ?? currentCompany())?.name.toLowerCase();
  const me = playerName().toLowerCase();
  return headlines
    .get()
    .items.filter(
      ({ at, title }) =>
        clock.now() - at < 7 * DAY &&
        ((company && title.toLowerCase().includes(company)) || title.toLowerCase().includes(me))
    )
    .map(({ title }) => title);
}
/** Calls out of the blue that one day brings: few for somebody unknown, more for who stands in the news or leads a house. */
const mostToday = (): number => 3 + Math.min(5, inTheNews()) + (leading() ? 2 : 0);

const keyOf = ({ actorId, matter }: Pick<RingRequest, 'actorId' | 'matter'>): string =>
  `ring:${actorId}${matter ? `:${matter.kind}` : ''}`;

export const planWith = (actorId: Id): Plan | undefined =>
  Object.values(ringing.get().plans).find((plan) => plan.actorId === actorId && !plan.matter);

function forget(plan: Plan, off = false): void {
  if (off && plan.eventId) tryService('calendar')?.remove(plan.eventId);
  ringing.set((s) => void delete s.plans[plan.id]);
}

/** Calls an agreed call off, or one that has become pointless. */
export function dropRing(actorId: Id, kind?: string): void {
  for (const plan of Object.values(ringing.get().plans))
    if (plan.actorId === actorId && plan.matter?.kind === kind) {
      cancelTask(keyOf(plan));
      forget(plan, true);
    }
}

/** Makes the player's phone ring because this person wants something from them. */
export function ringPlayer(request: RingRequest): void {
  const actor = getActor(request.actorId);
  if (!actor?.simulatable) return;
  const now = clock.now();
  dropRing(request.actorId, request.matter?.kind);
  // Something that fell into an absence rang back then, and is in the list of calls.
  const past = request.at !== undefined && now - request.at > MISSED_AFTER;
  const wanted = past ? request.at! : Math.max(now, request.at ?? now + chaos.float(10, 50) * SECOND);
  // Quick answers are no permission to ring at night.
  const at = request.expected || request.urgent ? wanted : properTime(actor, wanted);
  const plan: Plan = { ...request, id: newId('ring'), at, madeAt: now };
  // Something for which one has to be there stands in the calendar.
  if (request.expected && at - now > 20 * MINUTE)
    plan.eventId = tryService('calendar')?.add({
      title: `Call with ${request.as ? `${request.as.name} (${actor.name})` : actor.name}`,
      startsAt: at,
      endsAt: at + 30 * MINUTE,
      notes: [request.subject, request.playerRings ? 'You said you would call them.' : 'They call you.']
        .filter(Boolean)
        .join('\n'),
      remindBefore: 10,
      source: 'player'
    }).id;
  ringing.set((s) => void (s.plans[plan.id] = plan));
  schedule(
    'ringing.ring',
    { planId: plan.id },
    { at: request.playerRings ? at + 8 * MINUTE : at, key: keyOf(plan) }
  );
}

/** What should have rung longer ago than this did ring, and nobody was there. */
const MISSED_AFTER = 12 * MINUTE;
/** How long somebody tries who has something to say, when the line cannot be made. */
const PATIENCE = 6 * HOUR;

function goOff({ planId }: { planId: Id }, due: Ms): void | { retryIn: Ms } {
  const plan = ringing.get().plans[planId];
  const actor = plan && getActor(plan.actorId);
  const calls = tryService('calls');
  if (!plan || !actor || !calls) return plan && forget(plan);
  const now = clock.now();
  const { expected, urgent, playerRings } = plan;
  // They have been on the phone in the meantime: it is said.
  if (calls.talkedSince?.(actor.id, Math.max(plan.madeAt, plan.at - (playerRings ? HOUR : 20 * MINUTE))))
    if (playerRings || expected) return forget(plan);
  const late = now - due;
  const missed = !skipping() && late > MISSED_AFTER;
  if (!missed && !skipping()) {
    if (calls.busy?.() && !urgent && !expected) return { retryIn: chaos.float(3, 7) * MINUTE };
    const machine = kindOfCall(plan.matter)?.recording;
    if (!machine && !brainAvailable('live') && now - plan.at < PATIENCE) return { retryIn: 10 * MINUTE };
  }
  if (!expected && !urgent) {
    const then = missed ? due : now;
    const today = ringing.get().unasked.filter((at) => Math.abs(then - at) < DAY / 2).length;
    if (today >= mostToday()) {
      forget(plan);
      // Enough has rung today. Whoever has something to say writes it.
      return tryService('agency')?.stir({
        actorIds: [actor.id],
        about: `You wanted to phone ${playerName()} and did not get through. Why you wanted to: ${plan.why}. If it still matters, write it.`,
        within: HOUR
      });
    }
    ringing.set((s) => void s.unasked.push(then));
  }
  forget(plan);
  const { as, subject, matter, number, spam } = plan;
  calls.ring({
    actorId: actor.id,
    situation: playerRings
      ? `It was agreed that ${playerName()} would ring them at ${inHomeTime(plan.at, { hour: 'numeric', minute: '2-digit' })}, and nothing came. So they ring now and want to know where the player was. It is about: ${plan.why}`
      : `${plan.why}${expected ? ` This call was agreed${plan.at - plan.madeAt > 20 * MINUTE ? ` for ${inHomeTime(plan.at, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}` : ' just now'}.` : ''}`,
    as,
    subject,
    matter,
    number,
    spam,
    expected,
    from: howTheyKnowPhone(actor) ?? undefined,
    ...(missed && { at: due })
  });
}

/* ------------------------------------------------- what was written before ------------------------------------------ */

/** Mails and texts can be looked up; what was said anywhere else is kept here for a call. */
const KEPT_ELSEWHERE: Channel[] = ['email', 'sms', 'call', 'x_public'];
export function keepWords(actorId: Id, channel: Channel, lines: TranscriptLine[], answer: string[]): void {
  if (KEPT_ELSEWHERE.includes(channel)) return;
  const said = [
    ...lines
      .filter(({ from }) => from !== 'other')
      .map(({ from, text }) => ({ mine: from === 'player', text })),
    ...answer.map((text) => ({ mine: false, text }))
  ];
  if (!said.length) return;
  ringing.set(
    (s) =>
      void (s.words[actorId] = {
        at: clock.now(),
        channel,
        lines: said.slice(-9).map(({ mine, text }) => ({ mine, text: text.slice(0, 500) }))
      })
  );
}

const NAMED: Partial<Record<Channel, string>> = {
  x_dm: 'direct messages on X',
  discord: 'Discord',
  discord_dm: 'Discord',
  linkedin: 'LinkedIn',
  work_chat: 'the work chat',
  support_chat: 'the support chat',
  in_person: 'a meeting',
  interview: 'the interview'
};

/** Everything the two wrote to each other lately, for whoever is on the phone with the player. */
export function writtenBefore(actor: Actor, most = 3200): string {
  const since = clock.now() - 30 * DAY;
  const { items } = mail.get();
  const threads = new Set(
    items.filter((m) => m.actorId === actor.id && m.at > since).map(({ threadId }) => threadId)
  );
  const pieces: { at: Ms; where: string; mine: boolean; text: string }[] = items
    .filter((m) => threads.has(m.threadId) && m.folder !== 'drafts' && !m.sendAt)
    .map((m) => ({
      at: m.at,
      where: `mail "${m.subject}"`,
      mine: m.provenance === 'player',
      text: m.text.split(/\n\s*(?:On .{5,120} wrote:|>)/)[0]
    }));
  for (const m of sms.get().messages)
    if (m.actorId === actor.id && m.at > since)
      pieces.push({ at: m.at, where: 'text', mine: m.direction === 'out', text: m.body });
  const words = ringing.get().words[actor.id];
  if (words && words.at > since)
    words.lines.forEach(({ mine, text }, i) =>
      pieces.push({ at: words.at + i, where: NAMED[words.channel] ?? 'a chat', mine, text })
    );
  const lines: string[] = [];
  let room = most;
  // From the newest back, and the newest in full length.
  for (const { at, where, mine, text } of pieces.sort((a, b) => b.at - a.at).slice(0, 14)) {
    const line = `[${inHomeTime(at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}, ${where}] ${mine ? playerName() : 'they'}: ${oneLine(text).slice(0, lines.length < 2 ? 1300 : 450)}`;
    if (line.length > room) break;
    room -= line.length;
    lines.unshift(line);
  }
  return lines.join('\n');
}

/** For whoever writes to the player after a call: what was said on the phone counts as much as what was written. */
export const lastCall = (actorId: Id): string => {
  const calls = tryService('calls');
  return [calls?.spoke?.(actorId), calls?.tried?.(actorId)].filter(Boolean).join('\n');
};

/* ------------------------------------------------------ the choice ------------------------------------------------- */

/** 'YYYY-MM-DD HH:MM' on the player's clock. */
export function atHome(day: string, hour: number, minute: number): Ms {
  const [y, m, d] = day.split('-').map(Number);
  const asked = Date.UTC(y, m - 1, d, hour, minute);
  let at = asked;
  for (let turn = 0; turn < 2; turn++) {
    const shown = new Intl.DateTimeFormat('sv-SE', {
      timeZone: homeZone(),
      dateStyle: 'short',
      timeStyle: 'short'
    }).format(at);
    at += asked - Date.parse(`${shown.replace(' ', 'T')}:00Z`);
  }
  return at;
}

export interface Arrangement {
  /** Null: the agreed call is off. */
  at: Ms | null;
  /** No time was named: right after this. */
  now: boolean;
  who?: IncomingCall['as'];
  about?: string;
  why: string;
  /** The player said they would ring. */
  playerRings?: boolean;
}

/** 'When: …\nWho: …\nAbout: …\nWhy: …' in whatever shape a small model leaves it. Null when no time can be read. */
export function readArrangement(text: string, now: Ms = clock.now()): Arrangement | null {
  const plain = text.replace(/\\n/g, '\n');
  const take = (label: string): string =>
    new RegExp(
      `(?:^|\\n|[;|])\\s*${label}\\s*:\\s*([\\s\\S]*?)\\s*(?=(?:\\n|[;|])\\s*(?:when|who|about|why|caller|player rings)\\s*:|$)`,
      'i'
    ).exec(plain)?.[1] ?? '';
  const when = take('when') || plain.split('\n')[0];
  const why = take('why') || (take('when') ? take('about') : plain);
  const [name = '', ...rest] = take('who').split(',');
  const base = {
    ...(name.trim() &&
      rest.length > 0 && {
        who: { name: name.trim().slice(0, 40), role: rest.join(',').trim().slice(0, 80) }
      }),
    ...(take('about') && { about: oneLine(take('about')).slice(0, 60) }),
    why: why.trim().slice(0, 900),
    // Asked as a yes or no: a name in its place was filled in by accident, and then nobody rang at all.
    ...(/^\W*yes\b/i.test(take('player rings')) && { playerRings: true })
  };
  if (/^\W*(cancel|never|off)\b/i.test(when)) return { ...base, at: null, now: false };
  const date = /(\d{4}-\d{2}-\d{2})[T\s,]+(\d{1,2}):(\d{2})\s*(am|pm)?/i.exec(when);
  if (date) {
    const hour = (Number(date[2]) % (date[4] ? 12 : 24)) + (/pm/i.test(date[4] ?? '') ? 12 : 0);
    const at = atHome(date[1], hour, Number(date[3]));
    return Number.isFinite(at) ? { ...base, at, now: at <= now + 2 * MINUTE } : null;
  }
  const wait = /(\d+(?:\.\d+)?|an?|half an)\s*(min|hour|h\b|day)/i.exec(when);
  if (wait) {
    const count = Number(wait[1]) || (/half/i.test(wait[1]) ? 0.5 : 1);
    const unit = /^min/i.test(wait[2]) ? MINUTE : /^d/i.test(wait[2]) ? DAY : HOUR;
    return { ...base, at: now + count * unit, now: false };
  }
  return /\b(now|right away|immediately|asap|at once|soon|straight)\b/i.test(when) || !take('when')
    ? { ...base, at: now, now: true }
    : null;
}

/** Ringing the player, beside writing and not answering. In every conversation, by whoever has the number. */
export function ringPowers(actor: Actor): Power[] {
  if (actor.relation.blockedPlayer || actor.handles.phone?.replace(/\D/g, '').length === 3) return [];
  const me = playerName();
  const from = howTheyKnowPhone(actor);
  if (!from)
    return [
      {
        id: 'ring_player',
        when: 'talk',
        what: `phone ${me}. You do not have their number: whoever wants to talk asks for it first.`,
        allow: () => 'you do not have their phone number; ask for it',
        run: () => ''
      }
    ];
  const plan = planWith(actor.id);
  const star = actor.kind === 'public_figure' && actor.real && actor.relation.familiarity < 25;
  return [
    {
      id: 'ring_player',
      when: 'talk',
      weight: 0.2,
      what: `phone ${me} (${from}): right now when they ask to be called or it is urgent, at a time you both agreed on, or because it is better said than written. Somebody who asks to be rung and gave a number for it is rung, also when not everything is settled yet: that is what the call is for. Whoever does not want to says so and why. The phone really rings then, and only then: never announce a call without this, and never ask for a number you have.${plan ? ` Already agreed: ${inHomeTime(plan.at, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })}${plan.playerRings ? ', they ring you' : ', you ring them'}; use this again only to change it.` : ''} text, these lines: "When: now" (also when they ask for a call and name no other time), "When: in 20 minutes" or "When: YYYY-MM-DD HH:MM" on ${me}'s clock, or "When: cancel"; ${isOffice(actor) || star ? `"Who: <first name>, <job there>" of the one who will speak${star ? ' (your office, not you)' : ''}; ` : ''}"About: <2 to 5 words>"; "Why: <the real reason, what you want to get out of it, what you will not say>". Only when it is ${me} who will dial your number and you just wait for it: one more line, "Player rings: yes".`,
      allow: ({ text = '' }) => {
        const read = readArrangement(text);
        if (!read) return 'say when, as "When: now" or "When: YYYY-MM-DD HH:MM"';
        if (read.at !== null && read.at < clock.now() - 5 * MINUTE) return 'that time is over';
        if (read.at !== null && read.at > clock.now() + 60 * DAY) return 'nobody plans a call that far ahead';
        return true;
      },
      run: ({ text = '' }) => {
        const read = readArrangement(text);
        if (!read) return '';
        if (read.at === null) {
          dropRing(actor.id);
          return `The call between ${actor.name} and ${me} is off.`;
        }
        // The message that announces it arrives first.
        const soon = clock.now() + (hurried() ? chaos.float(7, 16) : chaos.float(40, 150)) * SECOND;
        const at = read.now ? soon : Math.max(soon, read.at);
        ringPlayer({
          actorId: actor.id,
          as: read.who,
          subject: read.about,
          why: read.why || 'They want to talk about what was written.',
          at,
          expected: true,
          playerRings: read.playerRings && !read.now
        });
        return read.now
          ? ''
          : `${actor.name} and ${me} agreed to talk on the phone on ${inHomeTime(at, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`;
      }
    }
  ];
}

export function startRinging(): Unsubscribe[] {
  return [
    grantPowers('ringing', ringPowers, { always: true }),
    onTask('ringing.ring', (payload, task) => goOff(payload, task.at))
  ];
}

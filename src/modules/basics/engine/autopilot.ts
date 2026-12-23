import { BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { clockWaits } from '@/kernel/time';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { actors, getActor, rememberActor } from '@/world/actors';
import { addSource, autopilot, pilotOf, running } from '@/world/autopilot';
import {
  botName,
  callMatterId,
  clockAt,
  changeTalk,
  decentHour,
  firstWords,
  forgetLine,
  holdLine,
  keepTalk,
  liveCall,
  nextWords,
  noteCall,
  phoneFacts,
  phoneTalks,
  readTime,
  settleCall,
  talkOf,
  talkPath,
  MEETING,
  tellCall,
  unable
} from '@/world/autopilot/calls';
import { mail, sendEmail } from '@/world/comms';
import { findOrg, orgActor, orgOf, zoneOf } from '@/world/orgs';
import { usd } from '@/world/money';
import { getPlayer, playerName } from '@/world/player';
import { homeZone, kindOfCall, planWith, ringPlayer } from '@/world/ringing';
import {
  handOver,
  hangUpFor,
  keepCall,
  listenTo,
  menuChoice,
  pickUpFor,
  placeCall,
  ponder,
  pressKey,
  quietFor,
  sayFor,
  seatDeputy,
  sideOf,
  swapFor
} from './calls/calls';
import { talkedSince } from './calls/callers';
import { callNow, calls } from './calls/state';
import { allContacts, findContacts, setBlocked } from './contacts';
import { contactsState } from './contacts-state';
import { isPerson, numberOf, shownAt } from './directory';
import { isNumber, kindOfNumber, numberKey } from './numbers';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Act, Matter, Pilot } from '@/world/autopilot';
import type { IncomingCall } from '@/contracts/system';
import type { Line, LiveCall, NextWords, PhoneTalk, Said } from '@/world/autopilot/calls';
import type { Call, CallLine, Seat } from './calls/machine';

/*
 * Autopilot on the phone. `calls.ts` runs the line and says when it is its turn; here it is decided which calls it takes,
 * what it says next comes from `world/autopilot/calls`, and what the player taps on its screen is carried out.
 */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** A call is over and has to be thought about: what came of it, what follows. */
    'basics.bot.after': { id: Id; tries: number; whole?: { call: Call; side: string[] } };
    /** The page was closed before they came to their point: they ring once more. */
    'basics.bot.dropped': { input: IncomingCall };
    /** It rings somebody. */
    'basics.bot.ring': {
      companyId: Id;
      run: Id;
      number: string;
      goal: string;
      matter?: Id;
      tries: number;
      /** What the player said themselves about it. */
      orders?: string[];
      /** How often nobody picked up. */
      missed?: number;
    };
  }
}

const ONE_RING = 2.8 * SECOND;
const PATIENCE = 25 * SECOND;
const CLOSE = 25;
/** Nobody talks longer than that with a machine, and no caller keeps it on the line all day. */
const MOST_TURNS = 16;
const first = (): string => getPlayer()?.firstName ?? playerName();
const line = (): Call | null => callNow.get().call;
const mine = (id: Id): Call | undefined => {
  const call = line();
  return call?.id === id && call.bot && call.phase !== 'ended' ? call : undefined;
};
const later = (ms: Ms, run: () => void): void => void setTimeout(run, ms);

/* ------------------------------------------------------ which ones ------------------------------------------------- */

/** With several companies the call goes to the one it is about. */
const pilotFor = (words: string): Pilot | undefined => {
  const all = running();
  const text = words.toLowerCase();
  return all.find(({ name }) => text.includes(name.toLowerCase())) ?? all[0];
};

/** Friends, family, everybody the player has saved or talks to privately. */
function isPrivate(call: Pick<Call, 'actorId' | 'as' | 'matter'>): boolean {
  const actor = getActor(call.actorId ?? '');
  if (!actor) return false;
  if (phoneTalks.get().letRing.includes(actor.id)) return true;
  if (!isPerson(actor) || call.as || call.matter?.kind === MEETING) return false;
  const { favourites, own } = contactsState.get();
  // Whoever has written once about an order is no friend yet.
  return (
    actor.relation.familiarity >= CLOSE ||
    favourites.includes(actor.id) ||
    Object.values(own).some(({ actorId }) => actorId === actor.id)
  );
}

/** Calls whose company was chosen when they began to ring. */
const chosen = new Map<
  Id,
  Pick<PhoneTalk, 'companyId' | 'run' | 'goal' | 'matter' | 'message' | 'orders' | 'approved' | 'tries'>
>();

function seatFor(call: Call, how: 'takes' | 'steps'): { seat: Seat; wait: Ms } | undefined {
  const { takes, letRing } = phoneTalks.get();
  const pilot = pilotFor([call.subject, call.situation].join(' '));
  if (!pilot?.on || takes === 'none') return undefined;
  const actorId = call.actorId ?? '';
  const priv = isPrivate(call) && (takes !== 'everyone' || letRing.includes(actorId));
  if (priv !== (how === 'steps')) return undefined;
  const why = kindOfCall(call.matter)?.recording ? undefined : unable(pilot);
  liveCall.set((s) => void (s.why = why));
  if (why) return undefined;
  chosen.set(call.id, { companyId: pilot.companyId, run: pilot.run, ...(priv && { message: true }) });
  return { seat: { name: botName(), audible: false }, wait: priv ? PATIENCE : ONE_RING };
}

/* -------------------------------------------------- what it is told ------------------------------------------------ */

const BY: Partial<Record<CallLine['from'], Said['by']>> = { them: 'them', line: 'line' };
const said = (lines: CallLine[]): Said[] =>
  lines.flatMap(({ from, text, bot }) => {
    const by = from === 'player' ? (bot ? 'bot' : 'me') : BY[from];
    return by && text ? [{ by, text }] : [];
  });

/** Somebody of the staff has come with their business, and was told that whoever sits in decides it. */
const IN_THE_HOUSE =
  '<appointment>\nThis is an appointment inside the company, with one of its own people. You were sent to settle what they bring, not to take a message: they present it, you ask at most one thing that is really missing, then you decide like somebody who leads the house (yes, no, or a smaller version of it with who does what until when) and say why in half a sentence. That holds for a promise to a customer, a project, an office, a budget inside the limits. "theirs" only for what stands under WHAT YOU DECIDE as the person\'s own. They wanted this hour, so you are done when they know what happens next.\n</appointment>';

type Known = Pick<Call, 'number'> & Partial<Pick<Call, 'as' | 'subject' | 'spam' | 'matter'>>;
function lineOf(call: Known, talk: PhoneTalk, moment?: string): Line {
  const shown = shownAt(call.number);
  return {
    talk,
    as: call.as && `${call.as.name}, ${call.as.role}`,
    about: call.subject,
    verified: shown.known && shown.business && !call.spam,
    spam: !!call.spam,
    known: shown.known,
    records: call.matter && kindOfCall(call.matter)?.records?.(call.matter.ref),
    moment: [call.matter?.kind === MEETING && IN_THE_HOUSE, moment].filter(Boolean).join('\n') || undefined
  };
}

function talkFor(call: Call): PhoneTalk | undefined {
  const known = talkOf(call.id);
  const from = chosen.get(call.id);
  if (known || !from) return known;
  const talk: PhoneTalk = {
    ...from,
    id: call.id,
    at: call.startedAt,
    direction: call.direction,
    who: shownAt(call.number).name,
    number: call.number,
    actorId: call.actorId,
    ...(call.subject && { about: call.subject }),
    lines: [],
    seconds: 0,
    state: 'on'
  };
  keepTalk(talk);
  return talk;
}

/* ------------------------------------------------------- talking --------------------------------------------------- */

/** What the player has whispered and it has not done yet. It tries three times; what was said holds for the whole call anyway. */
let whispers: { text: string; tries: number }[] = [];
/** It is saying goodbye because the player wants it to. */
let leaving: Id | null = null;
/** The words it is thinking of, and how much had been said when it began. */
let work: { id: Id; at: number; stop: AbortController; words: Promise<NextWords> } | null = null;
/** They wait for it to speak. */
let itsTurn: Id | null = null;

const drop = (): void => {
  work?.stop.abort();
  work = null;
};

function begin(call: Call, moment?: string): typeof work {
  const talk = talkFor(call);
  const pilot = talk && pilotOf(talk.companyId);
  if (!talk || !pilot) return null;
  const lines = said(call.lines);
  if (work?.id === call.id && work.at === lines.length) return work;
  drop();
  const stop = new AbortController();
  const words = nextWords(pilot, lineOf(call, { ...talk, actorId: call.actorId }, moment), lines, {
    whispers: whispers.map(({ text }) => text),
    signal: stop.signal
  });
  // Whoever waits for it hears of the problem; nobody may be waiting yet.
  words.catch(() => undefined);
  return (work = { id: call.id, at: lines.length, stop, words });
}

const sentences = (text: string): string[] =>
  text
    .match(/[^.!?]+(?:[.!?]+(?=\s|$)|[.!?]+\S*|$)/g)
    ?.map((s) => s.trim())
    .filter(Boolean) ?? [text];

/** Somebody at a number nobody has saved says who they are, as a caller or when they pick up: from then on the phone shows it, as a guess. */
function hearName({ id, number, actorId, spam, lines }: Call): void {
  if (spam || tricks.has(id) || !isNumber(number) || shownAt(number).known) return;
  const key = numberKey(number);
  if (contactsState.get().heard?.[key]) return;
  const said = lines.flatMap(({ from, text }) => (from === 'them' ? [text] : [])).join('\n');
  const name = getActor(actorId ?? '')?.name;
  const given =
    name && said.toLowerCase().includes(name.toLowerCase())
      ? name
      : /\b(?:[Tt]his is|[Mm]y name(?:'s| is)|I['\u2019]m|I am|[Ii]t['\u2019]s) (?:(?:Mr|Mrs|Ms|Dr)\.? )?(\p{Lu}[\p{L}'\u2019-]+(?: \p{Lu}[\p{L}'\u2019-]+){0,2})/u.exec(
          said
        )?.[1];
  if (!given) return;
  contactsState.set((s) => void (s.heard = { ...s.heard, [key]: given.slice(0, 40) }));
  changeTalk(id, { who: given.slice(0, 40) });
  mirror();
}

/** What the call is about for them, now that a machine has spoken. */
const REACTS =
  'The assistant has just spoken. They answer it like any other person on the phone, and come to their point.';

async function turn(call: Call): Promise<void> {
  const { id } = call;
  const talk = talkFor(call);
  if (!talk) return hangUpFor(id);
  if (call.stage === 'menu') return throughMenu(call, talk);
  if (kindOfCall(call.matter)?.recording) return robot(call);
  if (call.stage !== 'person' && call.stage !== 'voicemail') return;
  itsTurn = id;
  const spoken = call.lines.filter(({ bot }) => bot).length;
  const own = begin(
    call,
    call.stage === 'voicemail'
      ? 'You have reached their voicemail and the tone has just sounded. Leave a message in two or three sentences: who you are, for whom, what it is about, and that they can ring this number back.'
      : call.direction === 'out' && !spoken
        ? `Somebody has just picked up. Your first words: that you are ${botName()}, the assistant of ${playerName()} at ${pilotOf(talk.companyId)?.name}, and in the same breath why you ring.`
        : undefined
  );
  if (!own) return hangUpFor(id);
  ponder(true);
  try {
    const next = await own.words;
    if (work !== own || itsTurn !== id || !mine(id)) return;
    work = null;
    itsTurn = null;
    ponder(false);
    whispers = next.heeds
      ? []
      : whispers.flatMap(({ text, tries }) => (tries < 2 ? [{ text, tries: tries + 1 }] : []));
    if (next.heeds) liveCall.set((s) => void s.whispers.forEach((w) => (w.used = true)));
    if (next.theirs) pend(id, next.theirs);
    if (next.trick) markTrick(call);
    const enough = spoken >= MOST_TURNS;
    sayFor(id, sentences(enough && !next.over ? `${next.says} I have to go now. Goodbye.` : next.says), {
      over: next.over || next.trick || enough,
      moment: spoken ? undefined : REACTS
    });
  } catch (error) {
    if (work !== own && work) return;
    if (error instanceof BrainError && error.problem === 'aborted') return;
    itsTurn = null;
    work = null;
    if (!mine(id)) return;
    ponder(false);
    if (!(error instanceof BrainError)) console.error('[autopilot] call', error);
    sayFor(id, [`I am sorry, the line is bad. ${first()} will get back to you.`, 'Goodbye.'], { over: true });
  }
}

const pend = (id: Id, why: string): void => {
  const pending = talkOf(id)?.pending ?? [];
  if (!pending.includes(why)) changeTalk(id, { pending: [...pending, why] });
};

/** Presses the key that fits, and a person where none does. */
function throughMenu(call: Call, talk: PhoneTalk): void {
  const menu = calls.get().menus[call.party];
  const meant = menu && menuChoice(menu.options, `${talk.goal ?? ''}`);
  later(900, () => {
    if (mine(call.id)?.stage === 'menu') pressKey(typeof meant === 'number' ? String(meant + 1) : '0');
  });
}

const tricks = new Set<Id>();
/** What nobody honest wants on the phone. A loan that sounds too good, or somebody who pushes, is no reason to lock them out. */
const SECRET =
  /\b(?:codes?|passwords?|passcode|pin|card number|cvv|(?:last|six|four|\d) digits|account number|log-?in|sign-?in|seed phrase|recovery phrase|gift cards?|remote access|any ?desk|team ?viewer|api key|social security)\b/i;
function markTrick(call: Call, robotic = false): void {
  if (!robotic && !call.lines.some(({ from, text }) => from === 'them' && SECRET.test(text))) return;
  tricks.add(call.id);
  // Whoever tries a trick has not told their name either.
  contactsState.set((s) => void (s.heard && delete s.heard[numberKey(call.number)]));
  setBlocked(call.number, true);
}
/** A machine is on the line: that needs no Claude. It hears one recording and that was it. */
function robot(call: Call): void {
  markTrick(call, true);
  hangUpFor(call.id);
}

/* ------------------------------------------------------ afterwards ------------------------------------------------- */

const secondsOf = (call: Call): number =>
  call.connectedAt ? Math.max(1, Math.round(((call.endedAt ?? clock.now()) - call.connectedAt) / SECOND)) : 0;

function over(call: Call): void {
  const talk = talkOf(call.id);
  drop();
  itsTurn = null;
  const broken = leaving === call.id;
  leaving = null;
  liveCall.set((s) => void s.whispers.forEach((w) => (w.late ||= !w.used)));
  whispers = [];
  if (!talk || talk.state !== 'on') return;
  const lines = said(call.lines);
  const tookOver = !!call.tookOver;
  changeTalk(call.id, {
    lines,
    actorId: call.actorId,
    seconds: secondsOf(call),
    state: 'over',
    // Whoever takes over decides what was still open.
    ...(tookOver && { tookOver, pending: undefined })
  });
  const pilot = pilotOf(talk.companyId);
  const now = talkOf(call.id)!;
  const finish = (what: string, why: string, note?: string): void => {
    changeTalk(call.id, { state: 'done', result: what });
    forgetLine(call.id);
    if (pilot) noteCall(pilot, now, { title: talk.who, what, why, note });
  };
  if (!pilot || !pilot.on || pilot.run !== talk.run)
    return finish(
      tookOver ? 'Gave you the call' : 'Broke off the call',
      'You stopped me while I was on the phone.'
    );
  const robotic = !!kindOfCall(call.matter)?.recording;
  if (robotic) {
    tricks.delete(call.id);
    changeTalk(call.id, { title: 'A robot call' });
    return finish(
      'Hung up and blocked the number',
      `A recording was on the line and wanted something from you. The number cannot ring here any more.`
    );
  }
  if (call.stage === 'announcement')
    return finish('Reached nobody', 'The number is not in service.', tryAgain(now, pilot, TRIES));
  // Nobody was reached, or they hung up at the first word.
  if (!lines.some(({ by }) => by === 'them') && !lines.some(({ by }) => by === 'bot' || by === 'me')) {
    if (call.direction === 'in') return finish('Missed the call', 'They hung up before I could pick up.');
    const why = call.lines.findLast(({ from }) => from === 'note')?.text ?? 'Nobody picked up.';
    if (broken) return finish('Did not ring them', 'You hung up before anybody was there.');
    return finish('Reached nobody', why, tryAgain(now, pilot));
  }
  schedule(
    'basics.bot.after',
    { id: call.id, tries: 0 },
    { at: clock.now() + 500, key: `bot.after:${call.id}` }
  );
}

const TRIES = 3;
/** Nobody picked up. What it rang for is still open, so it tries again; at last what the player decided goes out in writing. */
function tryAgain(talk: PhoneTalk, pilot: Pilot, tried = (talk.tries ?? 0) + 1): string | undefined {
  const { goal, number, companyId, run, matter, orders, approved } = talk;
  if (!goal) return undefined;
  if (tried < TRIES) {
    const at = whenToRing(number, clock.now());
    schedule(
      'basics.bot.ring',
      {
        companyId,
        run,
        number,
        goal,
        tries: 0,
        missed: tried,
        ...(matter && { matter }),
        ...(approved && orders && { orders })
      },
      { at, key: `bot.ring:${companyId}:${numberKey(number)}` }
    );
    return `I try again ${clockAt(at)}.`;
  }
  const actor = getActor(talk.actorId ?? '');
  const email = actor?.handles.email;
  const words = approved ? orders?.[0] : undefined;
  const sent =
    words &&
    email &&
    sendEmail({
      to: [{ name: actor.name, email }],
      subject: talk.about ?? `From ${pilot.name}`,
      text: `Hello,\n\nI tried to reach you by phone. ${words}\n\n${botName()}, assistant of ${playerName()}, ${pilot.name}`
    });
  const note = sent
    ? 'They did not come to the phone, so I wrote it to them.'
    : `They did not come to the phone and do not know it yet${words ? `: "${words}"` : ''}.`;
  tellCall(talk, `${botName()} could not reach ${talk.who}`, note);
  return note;
}

/** What can be done about a call, and because of one. */
/** Something waits for the person, or what was agreed is still being done: the log looks the call up again for that. */
function isUnsettled({ id, pending }: PhoneTalk): boolean {
  const own = callMatterId(id);
  const { log, asks } = autopilot.get();
  return (
    !!pending?.length ||
    log.some((l) => l.matter === own && l.status === 'planned') ||
    asks.some((a) => a.matter === own && a.status === 'open')
  );
}

/** An invented person who names their mail address on the phone has it: what was promised goes there. */
function hearAddress({ actorId = '', lines }: PhoneTalk): void {
  const actor = getActor(actorId);
  if (!actor || actor.real || !actor.simulatable || actor.kind === 'org') return;
  const said = lines
    .flatMap(({ by, text }) => (by === 'them' ? [text] : []))
    .join('\n')
    // "nadia at trails dot org"
    .replace(
      /\b([\w.+-]+) at ([\w-]+(?: dot [\w-]+)+)/gi,
      (_, name: string, host: string) => `${name}@${host.replace(/ dot /gi, '.')}`
    );
  const given = [...said.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)].at(-1)?.[0].toLowerCase();
  const known = actor.handles.email?.toLowerCase();
  if (!given || given === known) return;
  const taken = Object.values(actors.get().byId).some(
    ({ id, handles }) => id !== actorId && handles.email?.toLowerCase() === given
  );
  // Whoever has written from the old one keeps it, or the thread would break off.
  const used =
    !!known &&
    mail.get().items.some((m) => [m.from, ...m.to].some(({ email }) => email.toLowerCase() === known));
  if (!taken && !used) rememberActor({ ...actor, handles: { ...actor.handles, email: given } });
}

function matterOf(talk: PhoneTalk): Matter {
  const actor = getActor(talk.actorId ?? '');
  const email = actor?.handles.email;
  const matter = calls.get().log.find((e) => e.id === talk.id)?.matter;
  const confirm = matter && kindOfCall(matter)?.confirm?.(matter.ref);
  // Whoever lets it accept by itself also wants their lawyer to know when the police or a court has rung.
  const lawyer = pilotOf(talk.companyId)?.accept && getActor(tryService('law')?.defence?.()?.id ?? '');
  return {
    id: callMatterId(talk.id),
    area: 'mail',
    title: talk.title ?? `Call with ${talk.who}`,
    actorId: talk.actorId,
    at: talk.at,
    stamp: talk.id,
    facts: [
      talk.direction === 'in' ? `${talk.who} rang and you took the call.` : `You rang ${talk.who}.`,
      talk.wanted,
      talk.result && `How it ended: ${talk.result}.`,
      talk.open?.length && `Open: ${talk.open.join('; ')}.`
    ]
      .filter(Boolean)
      .join('\n'),
    theirs: talk.wanted,
    story: [talk.wanted, talk.result && `${talk.result}.`].filter(Boolean).join(' '),
    app: 'phone',
    path: talkPath(talk),
    acts: [
      {
        id: 'date',
        area: 'mail',
        what: 'puts a date that was agreed into the calendar: "pick" is the start as "YYYY-MM-DD HH:MM" on the clock at home, "text" is what it is, with whom. "In seven to ten days" is the tenth day, counted from now.',
        run: ({ pick, text }) => {
          const at = readTime(pick, clock.now());
          if (!at) throw new Error('No date could be read.');
          // A call that was agreed is one they make: it rings then. They may have noted it themselves on the line.
          if (actor?.simulatable && /\b(?:call|ring|phone)\b/i.test(text ?? '')) {
            if (!planWith(actor.id))
              ringPlayer({
                actorId: actor.id,
                subject: talk.title?.slice(0, 60),
                why: `You agreed on this call on the phone with ${botName()}, the assistant of ${playerName()}: ${text}`,
                at,
                expected: true
              });
            return { app: 'calendar', path: '/' };
          }
          tryService('calendar')?.add({
            title: text?.slice(0, 120) || `${talk.who}`,
            startsAt: at,
            endsAt: at + HOUR / 2,
            notes: `${botName()} wrote this down after the call with ${talk.who}.`,
            link: `phone:${talkPath(talk)}`,
            remindBefore: 10,
            source: 'invite'
          });
          return { app: 'calendar', path: '/' };
        }
      },
      ...(email
        ? [
            {
              id: 'mail_them',
              area: 'mail' as const,
              says: true,
              what: `sends a mail to ${talk.who}: "pick" is the subject, "text" the whole mail. Only when a mail was promised, or an agreement about money should be confirmed in writing.`,
              run: ({ pick, text }: { pick?: string; text?: string }) => {
                if (!text) throw new Error('There was nothing to send.');
                const sent = sendEmail({
                  to: [{ name: actor.name, email }],
                  subject: pick || `Our call: ${talk.title ?? talk.who}`,
                  text
                });
                if (!sent) throw new Error('You have no mail account to write from.');
                return { app: 'gmail', path: `/thread/${sent.threadId}` };
              }
            }
          ]
        : []),
      ...(lawyer && lawyer.handles.email && lawyer.id !== talk.actorId
        ? [
            {
              id: 'lawyer',
              area: 'mail' as const,
              still: true,
              what: `writes to ${lawyer.name}, the lawyer of the person, at once: always and only after a call of the police, a court or an authority. "text" is the whole mail: who rang, about what, until when, the number, and that no statement was made.`,
              run: ({ text }: { text?: string }) => {
                if (!text) throw new Error('There was nothing to send.');
                const sent = sendEmail({
                  to: [{ name: lawyer.name, email: lawyer.handles.email! }],
                  subject: `${talk.who} called`,
                  text
                });
                if (!sent) throw new Error('You have no mail account to write from.');
                return { app: 'gmail', path: `/thread/${sent.threadId}` };
              }
            }
          ]
        : []),
      ...(confirm
        ? [
            {
              id: 'confirm',
              area: 'mail' as const,
              still: true,
              what: 'says in the app of the bank that the payment was the person’s own. Only the person decides that.',
              run: () => ({ text: confirm.run() })
            }
          ]
        : []),
      {
        id: 'block',
        area: 'mail',
        still: true,
        what: 'blocks the number: only after a scam or somebody who does not stop.',
        run: () => {
          setBlocked(talk.number, true);
          return { text: 'The number is blocked.' };
        }
      },
      ringAct(talk.companyId, () => ({ number: talk.number }), callMatterId(talk.id))
    ]
  };
}

/* ------------------------------------------------------ ringing out ------------------------------------------------ */

const zoneAt = (number: string): string => {
  const { actorId, business } = shownAt(number);
  const actor = getActor(actorId ?? '');
  const org = business && actor ? orgOf(actor) : undefined;
  return org ? zoneOf(org) : homeZone();
};
/** Never at night there, and never twice within an hour. */
function whenToRing(number: string, now: Ms): Ms {
  const last = phoneTalks.get().rang[numberKey(number)];
  let at = Math.max(now, last ? last + HOUR : 0);
  const zone = zoneAt(number);
  for (let step = 0; step < 24 && !decentHour(zone, at); step++) at += HOUR - (at % HOUR);
  return at;
}

/** Somebody by name, the way one looks them up in the phone. */
function numberNamed(name: string): string | undefined {
  const wanted = name.trim();
  if (isNumber(wanted) && /\d{3}/.test(wanted)) return wanted;
  const contact = findContacts(allContacts(), wanted).find(({ phones }) => phones.length);
  if (contact) return contact.phones[0].value;
  const org = findOrg(wanted);
  const actor =
    (contact ? undefined : org && orgActor(org)) ??
    getActor(findContacts(allContacts(), wanted)[0]?.actorId ?? '');
  return actor && numberOf(actor);
}

function ringAct(
  companyId: Id,
  whom: (input: { pick?: string }) => { number?: string },
  matter?: Id,
  what = 'rings them and talks for the person: "text" is what you want from the call and what you may agree to, in one or two sentences. Never only to chat; when a mail does it, a mail is better.'
): Act {
  return {
    id: 'ring',
    area: 'mail',
    what,
    run: (input, on) => {
      const { number } = whom(input);
      const pilot = pilotOf(companyId);
      if (!number) throw new Error('I found no number for them.');
      if (kindOfNumber(number) === 'emergency') throw new Error('Emergency numbers are for you to call.');
      if (!input.text?.trim()) throw new Error('It was not clear what for.');
      if (!pilot || !on()) throw new Error('Called off.');
      const at = whenToRing(number, clock.now());
      schedule(
        'basics.bot.ring',
        {
          companyId,
          run: pilot.run,
          number,
          goal: input.text.trim(),
          matter: matter ?? ownDay(),
          tries: 0,
          ...(input.wish && {
            orders: [
              // The sum on the button was part of what they said yes to.
              input.cents && !/\d/.test(input.wish) ? `${input.wish} (${usd(input.cents)})` : input.wish
            ]
          })
        },
        { at, key: `bot.ring:${companyId}:${numberKey(number)}` }
      );
      return at - clock.now() > MINUTE
        ? { text: `Rings them ${clockAt(at)}, when it is a good time there.` }
        : { text: 'On the phone with them.' };
    }
  };
}
/** The line of the log of its own day, when the player asked for the call in the chat. */
const ownDay = (): Id | undefined =>
  autopilot.get().log.find((l) => l.act === 'ring' && l.matter.startsWith('own:') && l.status === 'planned')
    ?.matter;

const WANTS_CALL =
  /\b(?:call|ring|phone) (?:me|us|back)\b|\b(?:give (?:me|us) a (?:call|ring)|hop on a call|over the phone|by phone|quick call)\b/i;

/** Who rang and reached nobody. What matters is rung back. */
function missed(pilot: Pilot): Matter[] {
  const { log, voicemails } = calls.get();
  if (phoneTalks.get().takes === 'none') return [];
  return log
    .filter(
      (e) =>
        e.direction === 'in' &&
        e.outcome === 'missed' &&
        !e.spam &&
        !e.rings &&
        !!e.situation &&
        clock.now() - e.at < DAY &&
        kindOfNumber(e.number) !== 'emergency' &&
        !talkOf(e.id) &&
        !talkedSince(e.actorId ?? '', e.at) &&
        !isPrivate(e) &&
        pilotFor(e.subject ?? '')?.companyId === pilot.companyId
    )
    .slice(0, 4)
    .map((e) => {
      const { name } = shownAt(e.number);
      const box = voicemails.find((v) => v.actorId === e.actorId && v.at >= e.at);
      const id = `call:missed:${e.id}`;
      return {
        id,
        area: 'mail',
        title: `${name}: missed call`,
        actorId: e.actorId,
        at: e.at,
        stamp: e.id,
        facts: [
          `${e.as ? `${e.as.name}, ${e.as.role} at ${name},` : name} rang and reached nobody.`,
          e.subject && `The display said: ${e.subject}.`,
          box ? `They left a message: "${box.text}"` : 'They left no message.'
        ]
          .filter(Boolean)
          .join('\n'),
        theirs: box?.text ?? e.subject,
        story: box?.text ?? `Rang and reached nobody${e.subject ? `: ${e.subject}` : ''}.`,
        app: 'phone',
        path: `/history/${encodeURIComponent(e.number)}`,
        acts: [
          ringAct(
            pilot.companyId,
            () => ({ number: e.number }),
            id,
            'rings them back and talks for the person: "text" is what you want to find out or settle, in one or two sentences. For whatever may matter to the company: customers, suppliers, money, deadlines. Not for people who want to sell something nobody needs.'
          )
        ]
      };
    });
}

/* ------------------------------------------------ the screen of the player ------------------------------------------ */

const STEP: Partial<Record<NonNullable<Call['stage']>, LiveCall['step']>> = {
  menu: 'menu',
  queue: 'queue',
  voicemail: 'voicemail',
  announcement: 'menu'
};
function stepOf(call: Call): LiveCall['step'] {
  if (call.phase === 'ended') return 'ended';
  if (call.phase === 'incoming') return 'ringing';
  if (call.phase !== 'connected') return 'dialing';
  return STEP[call.stage ?? 'person'] ?? 'talking';
}

/** Keeps the picture of the call that the shell shows over every app. */
function mirror(): void {
  const { call, speaking, thinking, waiting } = callNow.get();
  const before = liveCall.get().call;
  if (!call || !(call.bot || (before?.id === call.id && call.phase === 'ended' && !call.tookOver))) {
    // A call that rings for the player lies under nothing, least of all under one that is over.
    const next = !!call && call.id !== before?.id && call.phase !== 'ended';
    if (before && (before.step !== 'ended' || next)) liveCall.set((s) => void (s.call = null));
    return;
  }
  const talk = talkFor(call);
  if (!talk) return;
  const lines = said(call.lines);
  const kept = talk.lines;
  if (talk.state === 'on' && (kept.length !== lines.length || kept.at(-1)?.text !== lines.at(-1)?.text))
    changeTalk(call.id, { lines, actorId: call.actorId, seconds: secondsOf(call) });
  const shown = shownAt(call.number);
  const knock = waiting && shownAt(waiting.number);
  const next: LiveCall = {
    id: call.id,
    companyId: talk.companyId,
    bot: call.bot?.name ?? before?.bot ?? botName(),
    who: shown.name,
    ...(call.as && { as: `${call.as.name}, ${call.as.role}` }),
    ...(call.subject && { about: call.subject }),
    number: call.number,
    avatarUrl: shown.avatarUrl,
    business: shown.business,
    simulated: shown.simulated,
    known: shown.known,
    spam: call.spam,
    direction: call.direction,
    goal: talk.goal,
    message: talk.message,
    step: stepOf(call),
    connectedAt: call.connectedAt,
    endedAt: call.endedAt,
    lines: call.lines.flatMap((one): LiveCall['lines'] => {
      const [by] = said([one]);
      return by
        ? [{ id: one.id, ...by }]
        : one.from === 'note' && one.text
          ? [{ id: one.id, by: 'note', text: one.text }]
          : [];
    }),
    speaking,
    thinking: itsTurn === call.id ? 'bot' : thinking ? 'them' : null,
    audible: !!call.bot?.audible,
    ...(waiting && knock && { waiting: { who: knock.name, about: waiting.input.subject } })
  };
  liveCall.set((s) => {
    if (before?.id !== call.id) s.whispers = [];
    s.call = next;
  });
  if (next.step === 'ended' && before?.step !== 'ended') later(4 * SECOND, () => putAway(call.id));
}
/** The strip goes away by itself; whoever is still reading keeps the screen. */
const putAway = (id: Id): void => {
  const { call, watched } = liveCall.get();
  if (call?.id === id && call.step === 'ended' && !watched) liveCall.set((s) => void (s.call = null));
};

/** The player whispers: what it was about to say no longer counts. */
function whisper(text: string): void {
  const call = line();
  const words = text.trim();
  if (!words || !call || !mine(call.id)) return;
  whispers.push({ text: words, tries: 0 });
  changeTalk(call.id, { orders: [...(talkOf(call.id)?.orders ?? []), words] });
  liveCall.set((s) => void s.whispers.push({ text: words, used: false }));
  drop();
  if (itsTurn === call.id) void turn(call);
}

function takeOver(): void {
  const call = line();
  if (!call || !mine(call.id)) return;
  drop();
  itsTurn = null;
  handOver(call.id, `One moment, here is ${first()}.`);
}

/** It was switched off in the middle of a call. Whoever is looking at it has it now, otherwise it says goodbye. */
function stopped(): void {
  const call = line();
  const talk = call && mine(call.id) && talkOf(call.id);
  if (!call || !talk) return;
  const pilot = pilotOf(talk.companyId);
  if (pilot?.on && pilot.run === talk.run) return;
  drop();
  itsTurn = null;
  if (liveCall.get().watched) return takeOver();
  if (call.phase !== 'connected' || (call.stage !== 'person' && call.stage !== 'voicemail'))
    return hangUpFor(call.id);
  leaving = call.id;
  quietFor(call.id);
  sayFor(call.id, [`I have to stop here, ${first()} will get back to you.`, 'Goodbye.'], { over: true });
}

/* ------------------------------------------------------- the start ------------------------------------------------- */

export function startAutopilotCalls(): Unsubscribe[] {
  let runs = '';
  const stops = [
    seatDeputy({
      takes: (call) => seatFor(call, 'takes'),
      steps: (call) => seatFor(call, 'steps'),
      pickUp: (call) => {
        const talk = talkFor(call);
        const pilot = talk && pilotOf(talk.companyId);
        if (!talk || !pilot) return hangUpFor(call.id);
        pickUpFor(
          call.id,
          firstWords(pilot.name, { message: talk.message, meeting: call.matter?.kind === MEETING }),
          `The phone was picked up, by an assistant. ${call.as ? 'Their first words: who they are, from where, and what they ring about.' : 'They say who they are and what they ring about.'}`
        );
      },
      heard: (call) => {
        if (call.stage !== 'person') return;
        hearName(call);
        begin(call);
      },
      turn: (call) => void turn(call),
      over,
      show: () => liveCall.set((s) => void (s.watched = true)),
      passing: (call) => {
        const seat =
          (!kindOfCall(call.matter) || call.matter?.kind === MEETING) &&
          !isPrivate(call) &&
          seatFor(call, 'takes');
        const talk = seat && talkFor(call);
        if (!talk) return false;
        changeTalk(call.id, { state: 'over' });
        schedule(
          'basics.bot.after',
          { id: call.id, tries: 0, whole: { call: { ...call, bot: seat.seat }, side: sideOf(call) } },
          { at: clock.now(), key: `bot.after:${call.id}` }
        );
        return true;
      }
    }),
    holdLine({
      takeOver,
      whisper,
      listen: (on) => void (line() && listenTo(line()!.id, on)),
      hangUp: () => {
        const call = line();
        if (!call || !mine(call.id)) return;
        drop();
        itsTurn = null;
        // Whoever taps it twice does not want to wait for a goodbye.
        const again = leaving === call.id;
        leaving = call.id;
        if (call.phase !== 'connected' || call.stage !== 'person' || again) return hangUpFor(call.id);
        quietFor(call.id);
        sayFor(call.id, ['I have to go now, thank you for the call.', 'Goodbye.'], { over: true });
      },
      answerOther: () => {
        const call = line();
        if (!call || !mine(call.id)) return;
        drop();
        itsTurn = null;
        leaving = call.id;
        swapFor(call.id, [
          `I am sorry, somebody else is on the line for us. I will get back to you.`,
          'Goodbye.'
        ]);
      }
    }),
    callNow.subscribe(mirror),
    autopilot.subscribe(() => {
      const now = running()
        .map(({ run }) => run)
        .join();
      if (now === runs) return;
      runs = now;
      stopped();
    }),
    liveCall.subscribe(() => {
      const { call, watched } = liveCall.get();
      if (call?.step === 'ended' && !watched && call.endedAt && clock.now() - call.endedAt > 4 * SECOND)
        liveCall.set((s) => void (s.call = null));
    }),
    onTask('basics.bot.after', async ({ id, tries, whole }) => {
      const talk = talkOf(id);
      const entry = calls.get().log.find((e) => e.id === id);
      if (!talk || talk.state !== 'over') return;
      hearAddress(talk);
      try {
        const settled = settleCall(
          id,
          lineOf(entry ?? whole?.call ?? { number: talk.number }, talk),
          matterOf(talk),
          whole && {
            side: whole.side,
            held: (lines, seconds) =>
              void keepCall(
                whole.call,
                lines.map(({ by, text }, i) => ({
                  id: `${id}:${i}`,
                  from: by === 'bot' ? 'player' : 'them',
                  text,
                  at: whole.call.startedAt,
                  ...(by === 'bot' && { bot: true })
                })),
                seconds * SECOND
              )
          }
        );
        // A meeting in the days that pass is held at its hour, and what follows from it has that date.
        await (whole ? clockWaits(settled) : settled);
      } catch (error) {
        if (!(error instanceof BrainError)) throw error;
        if (tries < 5) {
          schedule(
            'basics.bot.after',
            { id, tries: tries + 1, ...(whole && { whole }) },
            { at: clock.now() + 5 * MINUTE, key: `bot.after:${id}` }
          );
          return;
        }
        const pilot = pilotOf(talk.companyId);
        changeTalk(id, { state: 'done' });
        if (pilot)
          noteCall(pilot, talk, {
            title: talk.who,
            what: 'Had a call',
            why: 'I could not think about it afterwards. Have a look at what was said.'
          });
        tellCall(talk, `${botName()} was on the phone with ${talk.who}`, 'Read what was said.');
      }
    }),
    onTask('basics.bot.dropped', ({ input }) => tryService('calls')?.ring(input)),
    onTask('basics.bot.ring', (task) => {
      const { companyId, run, number, goal, matter, tries, orders, missed } = task;
      const pilot = pilotOf(companyId);
      if (!pilot?.on || pilot.run !== run) return;
      const now = clock.now();
      const at = whenToRing(number, now);
      if (at - now > MINUTE) return { retryIn: at - now };
      if (tryService('calls')?.busy?.() || unable(pilot)) return { retryIn: tries > 20 ? HOUR : MINUTE };
      const id = nextId((call) =>
        chosen.set(call.id, {
          companyId,
          run,
          goal,
          ...(matter && { matter }),
          ...(orders && { orders, approved: true }),
          ...(missed && { tries: missed })
        })
      );
      const problem = placeCall(number, { name: botName(), audible: false });
      id();
      if (problem) return { retryIn: 5 * MINUTE };
      phoneTalks.set((s) => void (s.rang[numberKey(number)] = now));
    }),
    addSource({
      id: 'call',
      list: (pilot) => [
        ...phoneTalks
          .get()
          .talks.filter((t) => t.companyId === pilot.companyId && t.state === 'done' && isUnsettled(t))
          .slice(0, 20)
          .map(matterOf),
        ...missed(pilot)
      ],
      facts: ({ companyId }) => phoneFacts(companyId),
      starts: ({ companyId }) => [
        ringAct(
          companyId,
          ({ pick }) => ({ number: pick && numberNamed(pick) }),
          undefined,
          'rings somebody and talks for the person: "pick" is who (a company or person by name, or a number), "text" is what you want from the call and what you may agree to, in one or two sentences. When they ask you to call somebody, this is it.'
        )
      ],
      more: ({ actorId, theirs, id }, { companyId }) => {
        const actor = getActor(actorId ?? '');
        return actor?.simulatable && id.startsWith('talk:') && WANTS_CALL.test(theirs ?? '')
          ? [ringAct(companyId, () => ({ number: numberOf(actor) }), id)]
          : [];
      }
    })
  ];
  // The page was closed in the middle of a call: what was said till then still counts.
  for (const talk of phoneTalks.get().talks) {
    const { id, state } = talk;
    if (state === 'on' && droppedEarly(talk)) continue;
    if (state !== 'done') {
      changeTalk(id, { state: 'over' });
      schedule(
        'basics.bot.after',
        { id, tries: 0 },
        { at: clock.now() + 3 * SECOND, key: `bot.after:${id}` }
      );
    }
  }
  return stops;
}

/** Whoever was cut off before anything was settled rings again and starts anew. */
function droppedEarly({ id, direction, at, actorId, number, lines }: PhoneTalk): boolean {
  const entry = calls.get().log.find((e) => e.id === id);
  if (
    direction !== 'in' ||
    !actorId ||
    !entry?.situation ||
    lines.filter(({ by }) => by === 'bot').length > 1 ||
    clock.now() - at > HOUR
  )
    return false;
  changeTalk(id, { state: 'done', result: 'The line dropped' });
  schedule(
    'basics.bot.dropped',
    {
      input: {
        actorId,
        number,
        situation: `${entry.situation} They rang a minute ago and the line dropped before they had come to their point.`,
        ...(entry.matter && { matter: entry.matter })
      }
    },
    { at: clock.now() + 20 * SECOND, key: `bot.dropped:${id}` }
  );
  return true;
}

/** The call that is about to be dialled gets its purpose before anybody asks for it. */
function nextId(give: (call: Call) => void): () => void {
  let done = false;
  const before = line()?.id;
  return callNow.subscribe(() => {
    const call = line();
    if (done || !call || call.id === before) return;
    done = true;
    give(call);
  });
}

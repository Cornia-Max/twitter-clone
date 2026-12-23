import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { clockWaits } from '@/kernel/time';
import { actorCard, converse, getActor, noteAbout, rememberActor } from '@/world/actors';
import { inHomeTime, worldBrief } from '@/world/brief';
import { currentCompany } from '@/world/company';
import { enact } from '@/world/deeds';
import { atThere, isoThere } from '@/world/governments/seats';
import { publishHeadline } from '@/world/headlines';
import { claimIn, unfounded, waysAt } from '@/world/house-ways';
import { recall, record } from '@/world/journal';
import { setHolding, standing } from '@/world/holdings';
import { usd } from '@/world/money';
import { moverLine, officeLine, planOffice, readsAsOffice } from '@/world/offices';
import { getPlayer, playerName } from '@/world/player';
import { inventedSite, versionsOf } from '@/world/sites';
import { activeSeat, forTheBoard } from '@/world/seats';
import { insideMark } from '@/world/story/door';
import { affect, book, cashOf, changeHeads, groupLine, levelsNow, numbersLine } from './books';
import { leaves } from './opening';
import { tell } from './tell';
import {
  holdingFor,
  activePeople,
  boss,
  daysAgo,
  edit,
  editThread,
  employeeOf,
  getFirm,
  getThread,
  logged,
  nameOf,
  openThread,
  ownerName,
  parentFor,
  peopleOf,
  personThread,
  put,
  runs,
  staff,
  talks
} from './state';
import type { Ability, PlannedAction } from '@/contracts/actors';
import type { Effect } from '@/contracts/hq';
import type { TaskMap } from '@/kernel/scheduler';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Firm, Person, Thread } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody reads what the boss wrote. */
    'hq.read': { threadId: Id };
    /** Their answer arrives, and what they decided takes effect. */
    'hq.answer': { threadId: Id; from: Id; messages: string[]; actions: PlannedAction[] };
    /** A new order looks for whoever is responsible. */
    'hq.assign': { threadId: Id };
    /** The work on an order is over. */
    'hq.finish': { threadId: Id };
    /** What a finished order changes in the world outside. */
    'hq.deed': {
      firmId: Id;
      threadId: Id;
      deed: string;
      /** From before the last update: what whoever did it says once it is really done. */
      report?: string;
      /** What the finished work comes to, as soon as it is seen that it really came about. */
      outcome?: Outcome;
      /** How often it was tried again. */
      again?: number;
      /** Parts of the same order that the boss wants at a later moment. */
      later?: Part[];
      /** Parts before this one are over: what came of them stands in the order. */
      goesOn?: boolean;
    };
  }
}

export interface Part {
  at: Ms;
  deed: string;
}

/* ----------------------------------------------------- the clock -------------------------------------------------- */

const zone = (): string => getPlayer()?.home.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
/** What the boss's own clock shows: "tomorrow at nine" is meant by that one. */
const bossClock = (at: Ms = clock.now()): string =>
  `On the boss's clock it is ${isoThere(at, zone())}, ${inHomeTime(at, { weekday: 'long' })}.`;
/** '2026-12-29T09:00' on that clock, when it is still to come. */
const moment = (text?: string | null): Ms | undefined => {
  const at = text ? atThere(text, zone()) : null;
  return at && at > clock.now() + MINUTE ? at : undefined;
};
export const dayAndHour = (at: Ms): string =>
  inHomeTime(at, { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/* ------------------------------------------------------ prompts --------------------------------------------------- */

/** The company from the inside, for its own people. */
/** `over`: work that has just ended and is told about elsewhere. */
export function insideOf(firm: Firm, over?: Id): string {
  const running = Object.values(talks.get().byId)
    .filter((t) => t.firmId === firm.id && t.id !== over && t.order?.stage === 'running')
    .map((t) => `${t.title} (${nameOf(t.withId)})`)
    .slice(0, 6);
  const lately = firm.log
    .filter(({ sensitive }) => !sensitive)
    .slice(0, 6)
    .map((l) => `${daysAgo(l.at)}: ${l.what}`);
  const says = firm.domain && inventedSite(firm.domain)?.facts.slice(0, 10).join('; ');
  const changed = versionsOf(firm.domain ?? '')
    .filter(({ live }) => live)
    .slice(0, 4)
    .map(({ change }) => `${daysAgo(change.at)}: ${change.summary}`);
  return [
    `${firm.name}${firm.domain ? ` (${firm.domain})` : ''}: ${firm.about.description}`,
    firm.kind === 'held' &&
      (activeSeat(firm.id)
        ? `The boss is ${playerName()}: ${standing(firm.id)} Everybody knows that.`
        : parentFor(firm)
          ? `The boss is ${playerName()}, who runs ${ownerName(firm)}. ${ownerName(firm)} bought the company ${daysAgo(firm.since)}, owns it, and ${playerName()} decides there now. Everybody knows that.`
          : `The boss is ${playerName()}, who took the company over ${daysAgo(firm.since)}, owns it and decides there now. Everybody knows that.`),
    `Known inside: ${numbersLine(firm)}`,
    groupLine(firm),
    officeLine(firm.id),
    waysAt(firm.id),
    says && `Its website said when it was written: ${says}`,
    changed.length > 0 && `Changed on the website since: ${changed.join(' / ')}`,
    firm.budgets.length > 0 &&
      `Budgets a month: ${firm.budgets.map((b) => `${b.name} ${usd(b.cents)}`).join(', ')}.`,
    running.length > 0 && `Being worked on: ${running.join('; ')}.`,
    lately.length > 0 && `Lately: ${lately.join(' / ')}`
  ]
    .filter(Boolean)
    .map((line) => oneLine(line as string))
    .join('\n');
}

/** What was carried out last, so that "undo that", "the last one" and "no, the other one" mean something. */
function doneLately(firmId: Id, except?: Id): string | false {
  const done = Object.values(talks.get().byId)
    .filter(({ id, firmId: at, order }) => at === firmId && id !== except && !!order?.result)
    .sort((a, b) => (b.order!.dueAt ?? b.movedAt) - (a.order!.dueAt ?? a.movedAt))
    .slice(0, 5)
    .map(
      ({ order, movedAt }) =>
        `- ${dayAndHour(order!.dueAt ?? movedAt)}: ${oneLine(order!.result!).slice(0, 400)}`
    );
  return (
    done.length > 0 &&
    `<carried_out newest="first">\n${done.join('\n')}\n</carried_out>\n"That", "the last one" and "the other one" in what the boss says mean something of these: messages, plan and deed name it by its own words.`
  );
}

export function personLine(p: Person): string {
  return oneLine(
    [
      `${nameOf(p.id)}, ${p.title}, ${p.department}, here since ${new Date(p.since).getFullYear()}`,
      p.salaryCents > 0 && `${usd(p.salaryCents, { compact: true })} a year`,
      p.managerId && `reports to ${nameOf(p.managerId)}`,
      p.stance && `about the boss: ${p.stance}`,
      insideMark(getActor(p.id))
    ]
      .filter(Boolean)
      .join('; ')
  );
}

function situation(firm: Firm, person: Person | undefined, thread: Thread): string {
  const { order } = thread;
  return [
    'This is the internal chat of the company. Messages are short. People here are paid to answer, but they answer like colleagues with a job of their own, not like assistants: late at night they may be asleep, they ask back when an order is vague, they say what it costs and takes, they object when they think it is wrong, and they can refuse.',
    WHO_DECIDES,
    bossClock(),
    `<company>\n${insideOf(firm)}\n</company>`,
    doneLately(firm.id, thread.id),
    person && `You are ${personLine(person)}.`,
    person && moverLine(person.id),
    person?.secret &&
      `What only you know: ${person.secret} You do not bring it up unless you have a reason to.`,
    order?.asked &&
      `You brought this to the boss, who has to decide it: "${oneLine(order.text)}". Without a word from them until ${new Date(order.asked.dueAt).toUTCString()}, this happens: ${order.asked.otherwise}`,
    order &&
      !order.asked &&
      `The boss's order: "${oneLine(order.text)}". You are responsible for it.${
        order.plan
          ? ` Your plan on the table: ${order.plan.text} (${usd(order.plan.cents)}, ${order.plan.days} days). Only the boss can approve it, with the button under it.`
          : ''
      }${order.stage === 'running' ? ` Work on it is going on and will be done around ${dayAndHour(order.dueAt ?? 0)}.` : ''}${order.result ? ` ${{ failed: 'It did not come about', running: 'So far' }[order.stage as string] ?? 'It is finished'}: ${order.result} What does not stand there has not been done, whatever anybody wrote.` : ''}${OVER.includes(order.stage) ? ' What the boss wants now, more of it, a part that is missing or something new, is work again: begin it with this answer.' : ''}`
  ]
    .filter(Boolean)
    .join('\n');
}

/* ------------------------------------------------------ abilities -------------------------------------------------- */

/** Nothing is being done for it any more. What the boss says next can start it again. */
const OVER: string[] = ['done', 'failed', 'dropped', 'refused'];

/** "20 minutes, from 2026-12-29T09:00: what is done". */
const AT_ONCE =
  /^\s*(\d+(?:\.\d+)?)\s*(minutes?|min|hours?|h)\b(?:[\s,]*(?:from|at|on|not before|starting)?\s*(\d{4}-\d\d-\d\d[T ]\d\d:\d\d))?\s*[:.,-]\s*([\s\S]{8,})$/i;

const readPlan = (text = ''): { days: number; text: string } | null => {
  const match = /^\s*(\d+(?:\.\d+)?)\s*days?\s*[:.,-]\s*([\s\S]{8,})$/i.exec(text);
  return match ? { days: clamp(Number(match[1]), 0.01, 540), text: match[2].trim() } : null;
};

/** What somebody who works there can do while the boss talks to them. */
export function workAbilities(firm: Firm, thread: Thread, at?: Ms): Ability[] {
  const person = activePeople(firm).find(({ id }) => id === thread.withId);
  if (!person || !runs(firm.id)) return [];
  const { order } = thread;
  // Neither a no nor a finished piece of work is the end: the boss may say it once more, or want something else about it.
  // What waits for its hour, or costs nothing, can still be changed before it happens.
  const waits =
    order?.stage === 'running' && !order.paidCents && (order.dueAt ?? 0) > clock.now() + 20 * SECOND;
  const mayPlan = !order || waits || ['talking', 'proposed', ...OVER].includes(order.stage);
  const target = (what: string): Thread => {
    if (!order) return orderFrom(firm, person, thread, what, at);
    if (waits || OVER.includes(order.stage)) takeUpAgain(thread);
    return thread;
  };
  const plan: Ability = {
    id: 'propose_plan',
    what: `put work the boss wants on the table with a price and a date, once it is clear what is wanted. text has to start with the working days it takes: "12 days: what exactly will be done, by whom, and what could go wrong". amount: everything it costs in dollars, honestly, 0 when it is only their own time. ${
      cashOf(firm) !== null ? `The company has ${usd(cashOf(firm) ?? 0, { compact: true })}.` : ''
    } The boss then approves it or not.`,
    allow: ({ text, amount }) =>
      !readPlan(text)
        ? 'text has to start with the days it takes: "5 days: ..."'
        : (amount ?? 0) < 0
          ? 'a cost cannot be negative'
          : true,
    run: ({ text, amount }) => {
      const parsed = readPlan(text)!;
      propose(target(parsed.text).id, { ...parsed, cents: Math.round((amount ?? 0) * 100) }, at);
      return `${nameOf(person.id)} put a plan on the table: ${parsed.text}`;
    }
  };
  const start: Ability = {
    id: 'do_it_now',
    what: 'simply do what the boss wants, today, without a plan to approve. Saying that you do it does nothing, only this does: whenever it is clear, costs nothing extra, can be taken back and is within your own job, also when you have doubts, which you say in the same breath, and always when the boss repeats it after hearing them: change a text or a price on the website, publish something, answer somebody in the name of the company, call people in, send a letter, stop something. text has to start with the minutes it takes: "20 minutes: exactly what is done, with every word, name and number that belongs to it", and nothing public beyond what the boss wants. When the boss named a day or an hour at which it is to be done (not one that only stands in the text or belongs to an event that is put up now), that stands behind the minutes, on their clock: "20 minutes, from 2026-12-29T09:00: ...". Then it really happens at that moment and not before. When only a part of it is for later, no moment stands there, and the text says which part is for when',
    allow: ({ text }) =>
      AT_ONCE.test(text ?? '') ? true : 'text has to start with the time it takes: "20 minutes: ..."',
    run: ({ text = '' }) => {
      const [, amount, unit, from, what] = AT_ONCE.exec(text) ?? [];
      const startAt = moment(from);
      const days = clamp(Number(amount) / (/^h/i.test(unit) ? 8 : 480), 0.01, 0.95);
      const { id } = target(what);
      propose(id, { days, text: what.trim(), cents: 0, startAt }, at, true);
      approve(id, true);
      return `${nameOf(person.id)} ${startAt ? `does it on ${dayAndHour(startAt)}` : 'started at once'}: ${what.trim()}`;
    }
  };
  const refuse: Ability = {
    id: 'refuse_order',
    what: 'refuse to do it for good and say so. For what is illegal, against their conscience or plain harmful to the company, not for work they would rather not do, and not because something the company owns (a post, data, a repository, a page, the weights of a model) would be gone or given away for good: that they say once, and then do it. text: the reason in one sentence',
    allow: ({ text }) => (text ? true : 'a refusal needs a reason'),
    run: ({ text = '' }) => {
      refused(thread.id, text);
      noteWork(
        firm,
        `${nameOf(person.id)} refused an order of the boss ("${order?.text.slice(0, 80)}"): ${text}`,
        [person.id]
      );
      return `${nameOf(person.id)} refused: ${text}`;
    }
  };
  const callOff: Ability = {
    id: 'call_it_off',
    what: 'stop the work on it, because the boss does not want it any more. Without this it still happens',
    run: () => {
      drop(thread.id);
      return `${nameOf(person.id)} stopped: ${thread.title}`;
    }
  };
  return [
    ...(mayPlan ? [start, plan] : []),
    ...(order?.stage === 'running' ? [callOff] : []),
    ...(order && ['talking', 'proposed'].includes(order.stage) ? [refuse] : [])
  ];
}

function noteWork(firm: Firm, text: string, who: Id[] = [], weight = 0.25, at?: Ms): void {
  record({ text: `${firm.name}: ${text}`, who: [firm.id, ...who], weight, mine: true, at });
}

/** A request that was over, or still waits, goes on with what the boss has just said about it. */
function takeUpAgain(thread: Thread): void {
  cancelTask(`hq.finish:${thread.id}`);
  cancelTask(`hq.deed:${thread.id}`);
  const wanted = thread.messages.findLast(({ from }) => from === 'player')?.text;
  editThread(thread.id, (t) => {
    if (!t.order) return;
    // A change to what still waits is said about the order, and is not the whole of it.
    if (wanted)
      t.order.text = t.order.stage === 'running' ? `${t.order.text}\nThen: ${wanted}`.slice(-3000) : wanted;
    for (const key of ['result', 'paidCents', 'startedAt', 'dueAt', 'asked'] as const) delete t.order[key];
  });
}

/** Work agreed on in a chat gets a page of its own. */
function orderFrom(firm: Firm, person: Person, chat: Thread, text: string, at?: Ms): Thread {
  const wanted = chat.messages.findLast(({ from }) => from === 'player')?.text ?? text;
  const thread = openThread({
    firmId: firm.id,
    kind: 'order',
    withId: person.id,
    title: titleOf(wanted),
    at,
    order: { text: wanted, stage: 'talking' }
  });
  put(chat.id, 'note', `${nameOf(person.id)} opened a request: ${thread.title}`, at);
  put(thread.id, 'player', wanted, at);
  return thread;
}

/** The same for what was agreed on somewhere else, in the company's Slack. */
export function orderFor(firm: Firm, actorId: Id, wanted: string): Thread {
  const thread = openThread({
    firmId: firm.id,
    kind: 'order',
    withId: actorId,
    title: titleOf(wanted),
    order: { text: wanted, stage: 'talking' }
  });
  put(thread.id, 'player', wanted);
  return thread;
}

export const titleOf = (text: string): string => {
  // A sentence that ends inside a quotation is not the end of what the boss said.
  const whole = text.trim();
  const start =
    [...whole.matchAll(/[.!?]\s|[.!?]["”]\s+(?=[A-Z])|\n/g)]
      .map(({ index, 0: end }) => whole.slice(0, index + end.trimEnd().length))
      .find((part) => (part.match(/["“”]/g) ?? []).length % 2 === 0) ?? whole.replace(/\s+/g, ' ');
  // A greeting says nothing about the rest, and a quotation that is cut open reads like a mistake.
  const first = (start.length < 12 ? oneLine(text) : start).replace(/[.!:]$/, '');
  const cut = first.length > 72 ? `${first.slice(0, 70).replace(/\s+\S*$/, '')}…` : first;
  const open = (cut.match(/["“”]/g) ?? []).length % 2 === 1;
  const before = cut.slice(0, cut.search(/["“][^"“”]*$/)).replace(/[\s:,]+$/, '');
  return open ? (before.length >= 12 ? before : `${cut.replace(/…$/, '')}…”`) : cut;
};

export function propose(
  threadId: Id,
  plan: { days: number; text: string; cents: number; startAt?: Ms },
  at: Ms = clock.now(),
  /** The boss is told somewhere else. */
  quiet = false
): void {
  const t = editThread(threadId, (d) => {
    if (!d.order) return;
    // The reason of an earlier no.
    delete d.order.result;
    Object.assign(d.order, { stage: 'proposed', plan: { ...plan, at } });
  });
  const firm = t && getFirm(t.firmId);
  if (firm && !quiet)
    tell(firm, {
      title: nameOf(t.withId),
      body: `Plan for "${t.title}": ${usd(plan.cents)}, ${daysOf(plan.days)}. Waiting for your approval.`,
      path: `/requests/${t.id}`,
      at
    });
}

/* ------------------------------------------------------ chatting --------------------------------------------------- */

/** The boss writes. The answer comes when the other side gets to it. */
export function say(threadId: Id, text: string): void {
  const thread = getThread(threadId);
  const words = text.trim();
  if (!thread || !words || !runs(thread.firmId)) return;
  put(threadId, 'player', words);
  schedule('hq.read', { threadId }, { in: 1.5 * SECOND, key: `hq.read:${threadId}` });
}

/** For chats from outside: who they are and what they want. Filled in by whoever opened the thread. */
type Outside = (thread: Thread) => {
  situation: string;
  channel: 'x_dm' | 'email' | 'work_chat';
  abilities?: Ability[];
};
const outside = new Map<Thread['kind'], Outside>();
export const answersFor = (kind: Thread['kind'], how: Outside): void => void outside.set(kind, how);

async function read(threadId: Id): Promise<void | { retryIn: Ms }> {
  const thread = getThread(threadId);
  const firm = thread && getFirm(thread.firmId);
  const last = thread?.messages.findLast(({ from }) => from !== 'note');
  if (!thread || !firm || last?.from !== 'player' || !runs(firm.id)) return;
  const person = peopleOf(firm).find(({ id }) => id === thread.withId);
  if (person?.status === 'left') {
    editThread(threadId, (t) => void delete t.typingUntil);
    return;
  }
  if (!brainAvailable('react')) {
    editThread(threadId, (t) => void (t.waiting = 'Nobody can answer without Claude. The message is kept.'));
    return { retryIn: 10 * MINUTE };
  }
  const there = outside.get(thread.kind)?.(thread);
  editThread(threadId, (t) => {
    delete t.waiting;
    t.typingUntil = clock.now() + MINUTE;
  });
  try {
    const abilities = there ? there.abilities : workAbilities(firm, thread);
    const answers = (more = ''): ReturnType<typeof converse> =>
      converse({
        actorId: thread.withId,
        channel: there?.channel ?? 'work_chat',
        transcript: thread.messages
          .filter(({ from }) => from !== 'note')
          .map((m) => ({
            from: m.from === 'player' ? 'player' : m.from === thread.withId ? 'actor' : 'other',
            name:
              there && there.channel !== 'work_chat' && m.from === 'player'
                ? `${firm.name} (written by ${playerName()})`
                : undefined,
            text: m.text,
            at: m.at
          })),
        situation: (there?.situation ?? situation(firm, person, thread)) + more,
        abilities
      });
    let answer = await answers();
    // "Pinned it", and nobody has touched the account: what they say has to be what they do.
    const claim = !there && !answer.actions?.length && claimIn(answer.messages);
    if (claim) answer = await answers(`\n${unfounded(claim)}`);
    editThread(threadId, (t) => void delete t.typingUntil);
    if (!answer.messages.length && !answer.actions?.length) return;
    schedule(
      'hq.answer',
      { threadId, from: thread.withId, messages: answer.messages, actions: answer.actions ?? [] },
      // Colleagues at their desks answer within minutes, whatever they would do with a stranger's mail.
      { in: there ? answer.delayMs : Math.min(answer.delayMs, 25 * MINUTE), key: `hq.answer:${threadId}` }
    );
  } catch (error) {
    const kind = error instanceof BrainError ? error.problem : 'bad_output';
    editThread(threadId, (t) => {
      delete t.typingUntil;
      if (kind !== 'bad_output' && kind !== 'refused') t.waiting = 'Not delivered yet. Trying again.';
    });
    if (kind !== 'bad_output' && kind !== 'refused') return { retryIn: 5 * MINUTE };
  }
}

async function deliver(
  threadId: Id,
  from: Id,
  messages: string[],
  actions: PlannedAction[],
  at: Ms
): Promise<void> {
  for (const [i, text] of messages.entries()) put(threadId, from, text, at + i * SECOND);
  const thread = getThread(threadId);
  const firm = thread && getFirm(thread.firmId);
  if (!thread || !firm) return;
  const abilities = outside.get(thread.kind)?.(thread).abilities ?? workAbilities(firm, thread, at);
  for (const { abilityId, args } of actions) {
    const ability = abilities.find(({ id }) => id === abilityId);
    if (ability && (ability.allow?.(args) ?? true) === true) await ability.run(args);
  }
  if (messages.length) announceMessage(firm, getThread(threadId) ?? thread, messages[0], at);
}

export const threadPath = (t: Thread): string =>
  t.kind === 'order'
    ? `/requests/${t.id}`
    : t.kind === 'person'
      ? `/people/${t.withId}`
      : t.kind === 'contact'
        ? `/social/messages/${t.id}`
        : t.kind === 'board'
          ? `/board/${t.withId}`
          : `/accounts/${t.accountId}`;

export const announceMessage = (firm: Firm, thread: Thread, text: string, at?: Ms): void =>
  tell(firm, { title: nameOf(thread.withId), body: text, path: threadPath(thread), at });

/** Somebody inside writes to the boss by themselves. */
export function writeToOwner(firm: Firm, actorId: Id, text: string, at: Ms = clock.now()): void {
  // Where the company has its Slack, that is where people write.
  if (tryService('slack')?.dm({ companyId: firm.id, actorId, text, at })) return;
  const thread = personThread(firm, actorId);
  put(thread.id, actorId, text, at);
  announceMessage(firm, thread, text, at);
}

/* ------------------------------------------------------- orders ---------------------------------------------------- */

/** The boss wants something done. Whoever is responsible answers for it. */
export function giveOrder(
  firmId: Id,
  text: string,
  options: { to?: Id; roadmapId?: Id; forCompanyId?: Id; title?: string } = {}
): Thread | null {
  const firm = getFirm(firmId);
  const words = text.trim();
  if (!firm || words.length < 4 || !runs(firmId)) return null;
  const thread = openThread({
    firmId,
    kind: 'order',
    withId: options.to ?? '',
    title: options.title ?? titleOf(words),
    order: {
      text: words,
      stage: 'talking',
      ...(options.roadmapId && { roadmapId: options.roadmapId }),
      ...(options.forCompanyId && { forCompanyId: options.forCompanyId })
    }
  });
  put(thread.id, 'player', words);
  edit(firmId, (f) => {
    f.log.unshift({
      id: newId('log'),
      at: clock.now(),
      by: playerName(),
      what: `Asked for: ${thread.title}`
    });
    const item = f.roadmap.find(({ id }) => id === options.roadmapId);
    if (item) Object.assign(item, { stage: 'planned', threadId: thread.id });
  });
  schedule('hq.assign', { threadId: thread.id }, { in: 2 * SECOND, key: `hq.assign:${thread.id}` });
  return getThread(thread.id) ?? thread;
}

/** Nobody answered: asks the house once more. */
export const askAgain = (threadId: Id): void => {
  editThread(threadId, (t) => void delete t.waiting);
  schedule('hq.assign', { threadId }, { in: SECOND, key: `hq.assign:${threadId}` });
};

/** Friction is one thing, a company that does nothing its head says another. */
export const WHO_DECIDES = `The boss decides, and their word is the approval. They are in office and everybody there knows it: nobody asks for proof of that, for minutes or for a resolution of the board. What is clear, lawful and can be undone tomorrow (a text, a banner, a price, a limit, a logo, a post, a notice, who may open a file or a page) gets done, in the boss's own words, with the doubt said once in the same breath. It never waits for a nod from legal, finance, the board or a colleague. The staff has the sign-in to every account and page of the company, also to those that stand under the boss's own name: nobody asks for a login, a password, a role or an invitation, and none is named as something that could go wrong. People hold out where something cannot be undone, is illegal or dangerous. When the boss says it again after hearing them, they do it or refuse outright; putting it off until next week is neither. Taking the company's own posts, files, data, repositories or pages down for good is lawful and the boss's to decide: they warn once and have the plan ready with that same answer, and when the boss says it again they do it. It is no reason to refuse, to ask the board or to offer something milder a second time. The same holds for giving away what is the company's own, the weights of a model above all: warned once, said again, done. An offer for another company is a letter and binds nobody: they send it when the boss says so, find out themselves whom to write to, and only a price above what the boss may decide alone goes to the board, before anything is signed. When the order itself says that it is final, the warning and the work come in one answer. What the boss says in a chat is said: nobody asks for it in writing, for a ticket, a signature or a finished review. Asked for a suggestion, they make one, with a name and a number.`;

const ASSIGN = `The boss of a company wrote what they want done. You decide whose job that is among the people listed, and write what that person answers in the company's chat.
Pick by who would really be responsible, not by who sounds nicest. If it is several people's job, the one who would have to answer for it.
The answer is theirs: one to three short messages in their own way of writing. At this moment nothing is done yet, not even when it goes fast: they never write "Done" or that something is up, they say that they are on it. They judge the order like somebody who has to carry it out and live with it. Vague orders get a question back. Bad ideas get an objection. Good ones may still be too expensive, too early or not their priority. They never simply cheer.
${WHO_DECIDES}
plan: whenever it is clear enough to say what will be done, what it costs and how long it takes. The work only happens through plan: when messages say that they do it, are doing it or have done it, plan is there. Null only when they ask back or refuse. It holds what the boss ordered and nothing public beyond it: no post, note, page, mail or announcement that nobody asked for; whoever thinks one is needed says so in messages. It promises no screenshot, no check and no word later, and messages do not either: what came of it is told by itself. An hour without a zone is meant on the boss's clock. costUsd is everything the company pays for it at real prices for a company of this size, but never the price of a company that is to be bought: that is paid at closing, months later, and by then agreed with its owners and the board; 0 when it is only the time of people who are paid anyway. days are working days in reality, also parts of one: a text, a price or a banner on a page 0.03, a post or a notice 0.02, a statement to the press 0.1, a letter to customers 0.3, a campaign two or three weeks, a new product months.
What cannot be taken back (jobs, a purchase, a lawsuit, a contract over years) is where they dig in; still, when the order says what is wanted, they also put a plan with a price and a date on the table instead of only asking.
office: only when the order is that the head office moves to another town or that one more office opens somewhere: "move" or "open", the town with region and country, and the boss's reason, separated by |, like "move | Austin, Texas, United States | lower rent". Then plan is null, and messages say that they work out rent, taxes, papers and who of the staff would come, that it stands on the page Offices for the boss to decide, and what they think of it. Otherwise null.
startAt: the moment on the boss's clock, like "2026-12-29T09:00", when they said when it is to happen ("tomorrow at 9", "not before nine", "on Monday morning"): nobody begins before it, and it happens at that moment by itself. It is when the company does the thing, never a date that belongs to what is put up: an event for Friday, a text that says "see you on Monday" or a sale until the 31st is put up now, so null. Null too when they named none, and when only a part of the order is for later: then the plan says which part is for when.
atOnce: true when the order is clear, costs nothing extra and can be taken back, also when it is for a later moment, and always when the boss gave the very words of a post, an event or a page: a text, a banner, a price, a limit, a logo on the website, a post, a notice, an invitation. Then they start, and messages say so, with any doubt, instead of asking for approval. False for what costs money, touches many people's jobs or binds the company.
refuses: true only when they would really not do it: illegal, against their conscience, or clearly ruinous. Then the messages say so. Never for deleting, changing or giving away something the company owns itself, a dataset, a repository, a post, a page, the weights of a model, however many people use it: then they warn in one message that it cannot be brought back, name the milder way, and plan is there with exactly what was ordered and atOnce false.`;

async function assign(threadId: Id, at: Ms): Promise<void | { retryIn: Ms }> {
  const thread = getThread(threadId);
  const firm = thread && getFirm(thread.firmId);
  if (!thread?.order || !firm || !runs(firm.id)) return;
  const team = activePeople(firm);
  if (!team.length) {
    editThread(
      threadId,
      (t) => void (t.waiting = 'Nobody works here who could do this. Hire somebody first.')
    );
    return;
  }
  // A direct order goes to its addressee like any other message.
  if (thread.withId) return read(threadId);
  if (!brainAvailable('react')) {
    editThread(threadId, (t) => void (t.waiting = 'Nobody can answer without Claude. The request is kept.'));
    return { retryIn: 10 * MINUTE };
  }
  editThread(threadId, (t) => void delete t.waiting);
  const refs = team.map((_, i) => `s${i + 1}`);
  const ask = {
    task: 'hq.assign',
    lane: 'live' as const,
    system: ASSIGN,
    prompt: [
      worldBrief({ news: 3 }),
      `<company>\n${insideOf(firm)}\n</company>`,
      `<staff>\n${team
        .map((p, i) => {
          const actor = getActor(p.id);
          return `${refs[i]}: ${personLine(p)}; mood ${Math.round(p.mood * 100)}/100; writes: ${oneLine(actor?.voice ?? '')}`;
        })
        .join('\n')}\n</staff>`,
      thread.order.forCompanyId &&
        `What they do is for another company of the boss: ${currentCompany()?.name ?? 'their start-up'}.`,
      doneLately(firm.id),
      bossClock(),
      `<order from="${playerName()}">\n${oneLine(thread.order.text).slice(0, 2000)}\n</order>`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: z.object({
      who: z.enum(refs as [string, ...string[]]),
      messages: z.array(z.string()).describe('1 to 3'),
      refuses: z.boolean(),
      plan: z
        .object({
          what: z
            .string()
            .describe(
              'what exactly will be done and by whom, and what could go wrong; under 60 words. The start never depends on somebody else signing off: the boss just did'
            ),
          costUsd: z.number(),
          days: z.number(),
          startAt: z.string().nullable(),
          atOnce: z.boolean()
        })
        .nullable(),
      office: z
        .string()
        .nullable()
        .describe('only for moving or opening an office: "move | town, region, country | why"; never a team')
    })
  };
  let answer = await brain.json(ask);
  const forOffice = (): boolean => !answer.refuses && !!answer.office && readsAsOffice(answer.office);
  // "On it" and nothing planned: nobody would ever do it.
  if (!answer.plan && !answer.refuses && !forOffice() && !answer.messages.some((text) => text.includes('?')))
    answer = await brain.json({
      ...ask,
      prompt: `${ask.prompt}\n<first_answer>\n${answer.messages.map(oneLine).join(' / ')}\n</first_answer>\nThat answer asks nothing and refuses nothing, but plan was null, so nobody would do it. Answer once more, now with the plan.`
    });
  const person = team[refs.indexOf(answer.who)];
  if (!person) return { retryIn: MINUTE };
  editThread(threadId, (t) => void (t.withId = person.id));
  for (const [i, text] of answer.messages.slice(0, 3).entries())
    if (text.trim()) put(threadId, person.id, text.trim(), at + i * SECOND);
  if (answer.refuses) refused(threadId, answer.messages[0]);
  const office = forOffice();
  if (office) {
    planOffice(firm.id, person.id, answer.office!, at);
    answer.plan = null;
    put(threadId, 'note', 'The plan comes on the page Offices');
  }
  const now = !answer.refuses && !!answer.plan?.atOnce && answer.plan.costUsd <= 0;
  if (answer.plan && !answer.refuses) {
    propose(
      threadId,
      {
        text: answer.plan.what.trim(),
        cents: Math.round(Math.max(0, answer.plan.costUsd) * 100),
        days: clamp(answer.plan.days, 0.01, 540),
        startAt: moment(answer.plan.startAt)
      },
      at,
      now
    );
    if (now) approve(threadId, true);
  }
  if ((!answer.plan || now) && answer.messages[0])
    announceMessage(firm, getThread(threadId)!, answer.messages[0]);
}

/** Less than a day of work is hours at a desk; more than that has nights and weekends in it. */
const workingTime = (days: number): Ms =>
  days < 1 ? Math.max(3 * MINUTE, days * 8 * HOUR) : days * 1.4 * DAY;
/** What the boss orders and nobody has to think about, a post, a text, a price, is done while they look. */
const atDesk = (days: number): Ms => clamp(days * 48 * MINUTE, 25 * SECOND, 4 * MINUTE);
export const daysOf = (days: number): string => {
  const minutes = days * 8 * 60;
  return days >= 1
    ? `${Number(days.toFixed(1))} ${days === 1 ? 'day' : 'days'}`
    : minutes >= 60
      ? `${Number((minutes / 60).toFixed(1))} hours`
      : `${Math.max(3, Math.round(minutes))} minutes`;
};

/** The boss agrees to a plan. The money is set aside at once, and the work takes the time it takes. */
export function approve(
  threadId: Id,
  /** Nobody had to be asked: the order was clear and small. */
  itself = false
): { ok: true } | { ok: false; message: string } {
  const thread = getThread(threadId);
  const firm = thread && getFirm(thread.firmId);
  const plan = thread?.order?.plan;
  if (!thread?.order || !firm || !plan || thread.order.stage !== 'proposed' || !runs(firm.id))
    return { ok: false, message: 'There is no plan to approve.' };
  const now = clock.now();
  if (firm.kind === 'own') {
    const employee = employeeOf(thread.withId);
    if (employee) tryService('workforce')?.assign(employee.id, { title: thread.title, detail: plan.text });
  } else if (plan.cents && !book(firm.id, { cents: -plan.cents, what: thread.title, kind: 'project' }))
    return {
      ok: false,
      message: `${firm.name} has ${usd(cashOf(firm) ?? 0)}. That does not cover ${usd(plan.cents)}.`
    };
  const wait = plan.startAt && plan.startAt > now ? plan.startAt : undefined;
  // For something quick the moment the boss named is when it is there. Real work needs its time from then on.
  const dueAt =
    (wait ?? now) + (itself || (wait && plan.days < 1) ? atDesk(plan.days) : workingTime(plan.days));
  editThread(
    threadId,
    (t) => void Object.assign(t.order!, { stage: 'running', startedAt: now, dueAt, paidCents: plan.cents })
  );
  put(
    threadId,
    'note',
    itself
      ? `${nameOf(thread.withId)} ${wait ? `does it on ${dayAndHour(wait)}` : 'is on it'}`
      : `${playerName()} approved ${plan.cents ? `${usd(plan.cents)} and ` : ''}${daysOf(plan.days)}${wait ? `. It starts on ${dayAndHour(wait)}` : ''}`,
    now
  );
  noteWork(
    firm,
    `${playerName()} ${itself ? 'ordered' : 'approved'} "${thread.title}" (${usd(plan.cents)}, ${daysOf(plan.days)}).`,
    [thread.withId]
  );
  edit(firm.id, (f) => {
    f.log.unshift({
      id: newId('log'),
      at: now,
      by: playerName(),
      what: `${itself ? 'Ordered' : 'Approved'}: ${thread.title}`
    });
    const item = f.roadmap.find(({ id }) => id === thread.order!.roadmapId);
    if (item) item.stage = 'building';
    else
      f.roadmap.unshift({
        id: newId('item'),
        title: thread.title,
        detail: plan.text,
        from: playerName(),
        at: now,
        stage: 'building',
        threadId
      });
  });
  schedule('hq.finish', { threadId }, { at: dueAt, key: `hq.finish:${threadId}` });
  return { ok: true };
}

/** What nobody wants to build goes back to the wishes, where it can be asked for again. */
function refused(threadId: Id, why: string): void {
  editThread(threadId, (t) => {
    if (t.order) Object.assign(t.order, { stage: 'refused', result: why });
  });
  backToWishes(getThread(threadId)!.firmId, threadId);
}

function backToWishes(firmId: Id, threadId: Id): void {
  edit(firmId, (f) => {
    const item = f.roadmap.find((i) => i.threadId === threadId);
    if (!item) return;
    item.stage = 'requested';
    delete item.threadId;
  });
}

export function drop(threadId: Id): void {
  const thread = getThread(threadId);
  const firm = thread && getFirm(thread.firmId);
  if (!thread?.order || !firm || !runs(firm.id)) return;
  const { order } = thread;
  const now = clock.now();
  if (order.stage === 'running' && order.paidCents && order.startedAt && order.dueAt) {
    // What was not spent yet comes back; what was, is gone.
    const left = clamp((order.dueAt - now) / (order.dueAt - order.startedAt), 0, 1) * 0.8;
    book(firm.id, {
      cents: Math.round(order.paidCents * left),
      what: `Stopped: ${thread.title}`,
      kind: 'project'
    });
    noteAbout(thread.withId, `The boss stopped "${thread.title}" while we were working on it.`, -4);
  }
  editThread(threadId, (t) => void (t.order!.stage = 'dropped'));
  put(threadId, 'note', `${playerName()} stopped this`, now);
  edit(firm.id, (f) => {
    const item = f.roadmap.find((i) => i.threadId === threadId);
    if (item) item.stage = 'dropped';
  });
}

/* ---------------------------------------------------- how it turned out ------------------------------------------- */

export const EFFECTS = z
  .array(
    z.object({
      on: z.enum(['revenue', 'customers', 'costs', 'growth', 'reputation', 'mood']),
      percent: z
        .number()
        .describe(
          'signed. revenue, customers, costs: change in percent. growth: points per month. reputation, mood: points of 100'
        ),
      days: z.number().describe('until fully felt'),
      lasts: z.number().nullable().describe('days until half of it is gone; null when it stays'),
      why: z.string().describe('under 14 words')
    })
  )
  .describe('0 to 3, only what this really moves; most things move little');

export function applyEffects(
  firmId: Id,
  effects: z.infer<typeof EFFECTS>,
  at?: Ms
): Omit<Effect, 'id' | 'at'>[] {
  return effects.slice(0, 3).flatMap(({ on, percent, days, lasts, why }) => {
    if (!Number.isFinite(percent) || !percent || !why.trim()) return [];
    const effect = {
      on,
      by: percent / 100,
      rampDays: clamp(days, 0, 120),
      ...(lasts !== null && lasts > 0 && { fadeDays: clamp(lasts, 1, 720) }),
      why
    };
    affect(firmId, { ...effect, at });
    return [effect];
  });
}

const OUTCOME = `A piece of work in a company is over. You decide how it turned out, honestly, from who did it, what it cost, how long they had, the state of the company, and plain luck. You have no interest in pleasing the boss. Much work ends up fine and unremarkable, some late, some different from what was asked, some badly, a little of it very well.
The plan is what the boss approved in the end, with its budget; it replaced whatever they asked for at first. It is really carried out: at the end the thing itself is there, never a draft that waits for somebody's signature. If a colleague was against it, it happened all the same and the report says so. The last thing the boss wrote counts, also over the plan: when they insisted or changed something after it, exactly that was carried out, also when it cannot be undone. Nobody holds a part of it back for a check or for one more confirmation. The boss is in office and the order is valid: that nobody could find a decision, an approval or a record behind it never happens. A setting, a text, a post, a note or a page of the company's own takes minutes and simply comes out as ordered. No login, password or permission for an account of the company is ever missing, whatever the plan or a message feared.
result: what exists now that did not before, in one or two factual sentences with names, places and numbers of the work itself.
report: what the person responsible writes to the boss in the company's chat: short, in their voice, including what went wrong or is still open. People play down their mistakes. It names no check, test, review or try that is not part of the plan, and promises nothing for later. The boss is called by name or role, never he or she.
deed: what the boss ordered of what the company thereby does in the outside world, as one instruction to it ("Post …, change …", never a report of what was done or waits) with every name, number and page that belongs to it: post on its X account, delete, pin or edit a post there, answer or follow somebody, change its profile, change a price, a limit or a banner in its app, put something on its website or a new logo in it (say what it looks like), publish, change, gate, hide or delete something on its Hugging Face, GitHub, Discord, LinkedIn, YouTube or app store page or answer somebody there, open or close an incident on its status page, launch, publish, open, sponsor, hire a firm, write to the owners of another company with an offer to buy it (its name, the price, the part and the letter when the boss gave them), stop selling, put a planned model on the line-up, move it, change it or call it off, open the weights of a model. The words the boss ordered, exactly. When the order has several parts in different places, every one of them stands in it. A public step that is only in the plan, a post, a note, a page or an announcement that the boss never asked for, does not. It only comes true through this line: whenever result says that something outsiders can see is different now, deed says it too. Null only when no page, account, app, price, setting or plan for a model is different now.
An hour the boss gave without a zone is meant on their own clock and stands in deed as they gave it: no zone is added to it.
later: usually empty. The parts of the order that the boss wants at another moment that is still to come ("and at noon delete it again", "on Friday the second post"): the moment on their clock, like "2026-12-29T12:00", and the whole deed. They are then not in deed, and result and report do not call them done. Only for a moment the boss named in their own words: that a part takes long, or cannot be done, is no reason to put it here. Never something the boss did not order.
extraCostUsd: the final bill against the budget in the plan: 0 when they match, more than 0 when it cost more, negative when some of that budget was left.
staff: people it added to or removed from the payroll, usually 0.`;

const Outcome = z.object({
  result: z.string().describe('looking back, what is there today'),
  report: z.string().describe('in the first person, looking back'),
  outside: z
    .boolean()
    .describe(
      'customers, readers or partners can see or feel what result says: a price, a page, an app, a limit, a post'
    ),
  deed: z.string().nullable(),
  later: z.array(z.object({ at: z.string(), deed: z.string() })).optional(),
  extraCostUsd: z.number(),
  staff: z.number(),
  renamedTo: z.string().nullable().describe('only when the company itself has a new name now, else null'),
  effects: EFFECTS
});
type Outcome = z.infer<typeof Outcome>;

/** A company under a new name is the same company everywhere. The player's own one is renamed with the state. */
function rename(firm: Firm, name: string): void {
  const holding = holdingFor(firm);
  const actor = getActor(firm.id);
  if (firm.kind === 'own' || !holding || name === firm.name) return;
  setHolding({ ...holding, name });
  if (actor) rememberActor({ ...actor, name });
  edit(firm.id, (f) => void (f.name = name));
  record({
    text: `${firm.name} is called ${name} now.`,
    who: [firm.id],
    weight: 0.5,
    public: true,
    mine: true
  });
  publishHeadline({
    title: `${firm.name} renames itself ${name}`,
    facts: `${firm.name}, which ${playerName()} runs, goes by the name ${name} from today.`,
    kind: 'other',
    about: 'player',
    actorId: firm.id,
    importance: firm.real ? 0.5 : 0.1,
    tags: [firm.name, name]
  });
}

async function finish(threadId: Id, at: Ms): Promise<void | { retryIn: Ms }> {
  const thread = getThread(threadId);
  const firm = thread && getFirm(thread.firmId);
  if (!thread?.order?.plan || thread.order.stage !== 'running' || !firm) return;
  if (!runs(firm.id)) return;
  if (!brainAvailable('react')) return { retryIn: 20 * MINUTE };
  const { order } = thread;
  const person = peopleOf(firm).find(({ id }) => id === thread.withId);
  const actor = getActor(thread.withId);
  const talk = thread.messages
    .filter(({ from }) => from !== 'note')
    .slice(-10)
    .map((m) => `${m.from === 'player' ? playerName() : nameOf(m.from)}: ${oneLine(m.text)}`);
  const outcome = await brain.json({
    task: 'hq.outcome',
    lane: 'live',
    system: OUTCOME,
    prompt: [
      worldBrief({ news: 4 }),
      `<company>\n${insideOf(firm, threadId)}\n</company>`,
      person &&
        actor &&
        `<responsible>\n${personLine(person)}\nMood ${Math.round(person.mood * 100)}/100\n${actorCard(actor)}\n</responsible>`,
      person?.status === 'left' && 'They left before it was finished; somebody else took over.',
      `<order>\n${oneLine(order.text)}\n</order>`,
      `<plan>\n${order.plan!.text}\nBudget ${usd(order.plan!.cents)}, ${order.plan!.days} working days. Agreed on ${new Date(order.startedAt ?? at).toDateString()}\n</plan>`,
      `<talk>\n${talk.join('\n')}\n</talk>`,
      order.forCompanyId && `The work was for the boss's other company, ${currentCompany()?.name}.`,
      `${bossClock(at)} The time is up and the work is behind them: tell what came out of it.`
    ]
      .filter(Boolean)
      .join('\n'),
    schema: Outcome.extend({ later: z.array(z.object({ at: z.string(), deed: z.string() })) })
  });
  const result = outcome.result.trim();
  // What takes minutes and costs nothing is a change somewhere: a post, a price, a model on the line-up. It is looked at
  // also when it was forgotten to say so, for without this line nothing changes and the boss would read "Done".
  const quick = order.plan!.cents <= 0 && order.plan!.days < 1;
  const deed =
    getActor(companyActorId(firm)) && (outcome.deed?.trim() || ((outcome.outside || quick) && result));
  // From here on it is the company that acts. A task of its own, so that a closed phone cannot swallow it. Until it has
  // happened the order is still being worked on: nobody reads "Done" above something that then does not come about.
  const later = (outcome.later ?? [])
    .flatMap((part) => {
      const when = moment(part.at);
      return when && part.deed.trim().length > 8 ? [{ at: when, deed: part.deed.trim() }] : [];
    })
    .sort((a, b) => a.at - b.at)
    .slice(0, 5);
  if (deed)
    schedule(
      'hq.deed',
      { firmId: firm.id, threadId, deed, outcome, later },
      { at, key: `hq.deed:${threadId}` }
    );
  else {
    settle(firm, threadId, outcome, result, at);
    // What the outside sees is written down by the deed itself.
    noteWork(firm, result, [thread.withId], 0.3, at);
    report(firm, thread, outcome.report.trim(), at);
  }
}

/** The work is over and there: what it cost in the end, whom it moved, and what the board reads about it. */
function settle(firm: Firm, threadId: Id, outcome: Outcome, result: string, at: Ms): void {
  const thread = editThread(threadId, (t) => void Object.assign(t.order!, { stage: 'done', result }));
  if (!thread?.order) return;
  const budget = thread.order.plan?.cents ?? 0;
  const extra = Math.round(clamp(outcome.extraCostUsd * 100, -budget * 0.6, Math.max(budget, 100_000)));
  if (extra) book(firm.id, { cents: -extra, what: `${thread.title}: final bill`, kind: 'project', at }, true);
  if (outcome.staff) {
    const heads = firm.business?.headcount ?? 0;
    changeHeads(firm.id, Math.round(clamp(outcome.staff, -heads * 0.5, heads * 0.5 + 5)), thread.title, at);
  }
  applyEffects(firm.id, outcome.effects, at);
  edit(firm.id, (f) => {
    const item = f.roadmap.find((i) => i.threadId === threadId);
    if (item) Object.assign(item, { stage: 'shipped', shippedAt: at, detail: result });
    f.log.unshift({ id: newId('log'), at, by: nameOf(thread.withId), what: `Finished: ${thread.title}` });
  });
  // The board reads what moved the company, and how much of its money went into it.
  forTheBoard(
    firm.id,
    at,
    `${thread.title}: ${result}`,
    clamp(
      (cashOf(firm) ? budget / Math.max(1, cashOf(firm)!) : 0) +
        Math.abs(outcome.staff) / Math.max(20, firm.business?.headcount ?? 20),
      0.05,
      0.6
    )
  );
  if (outcome.renamedTo?.trim()) rename(firm, outcome.renamedTo.trim().slice(0, 60));
}

function report(firm: Firm, thread: Thread, text: string, at: Ms): void {
  if (!text) return;
  put(thread.id, thread.withId, text, at);
  announceMessage(firm, thread, text, at);
}

/** Tries of something that did not work the first time and may later: the limit of a site, somebody who is away. */
const MOST_TRIES = 2;

/** Cut between words, and never inside an address: half a link leads nowhere. */
function short(text: string, most: number): string {
  if (text.length <= most) return text;
  return `${text
    .slice(0, most)
    .replace(/\s+\S*$/, '')
    .replace(/[\s,;:]+$/, '')}…`;
}

/** An order becomes true outside, with everything a company in this world can do. Only then somebody says that it is done. */
async function carryOut(
  { firmId, threadId, deed, outcome, report: words = '', again = 0, later = [], goesOn }: TaskMap['hq.deed'],
  at: Ms
): Promise<void> {
  const firm = getFirm(firmId);
  const thread = getThread(threadId);
  // Stopped at the last moment. What was called off is not done all the same.
  if (!firm || !thread?.order || thread.order.stage === 'dropped') return;
  const done = await enact(companyActorId(firm), deed, {
    ordered: true,
    lane: 'live',
    because: `${standing(firm.id) || `${playerName()} owns ${firm.name}.`} Ordered from the top: "${oneLine(thread.order.text).slice(0, 300)}".`,
    at
  }).catch((error) => {
    // Without an answer it is tried again; with one nobody can use, it has not happened.
    if (error instanceof BrainError && /^(refused|bad_output)$/.test(error.problem)) return undefined;
    throw error;
  });
  const did = done?.did ?? [];
  // Nobody came to a decision about it: nothing has changed.
  const failed = (
    !done ? ['nothing came of it'] : !done.happened ? [done.text] : (done.failed ?? []).filter(Boolean)
  ).map((why) => why.replace(/^not done\s*[.:]\s*/i, ''));
  // What is really different now, whatever was reported before: the boss sees it here first.
  for (const what of did) put(threadId, 'note', short(oneLine(what), 900), at);
  for (const why of failed) put(threadId, 'note', `Not done: ${short(oneLine(why), 700)}`, at);
  const before = again || goesOn ? (thread.order.result ?? '').replace(/\s*Not done: .*$/s, '') : '';
  const really = [before, ...did, ...failed.map((why) => `Not done: ${why}`)].map(oneLine).filter(Boolean);
  const nothing = !did.length && !before && failed.length > 0;
  const result = short(really.length ? really.join(' ') : (outcome?.result.trim() ?? done?.text ?? ''), 1600);

  const told = await tellHow(firm, thread, { did, failed, again, later }, at);
  if (told.again) {
    // Promised, so it happens: until then the order stays open, with the day on it.
    const next = at + told.again.hours * HOUR;
    editThread(threadId, (t) => void Object.assign(t.order!, { stage: 'running', result, dueAt: next }));
    schedule(
      'hq.deed',
      { firmId, threadId, deed: told.again.what, outcome, again: again + 1, later, goesOn },
      { at: next, key: `hq.deed:${threadId}` }
    );
  } else if (later.length) {
    // The boss named a moment for the rest: the order stays open until then.
    const [next, ...rest] = later;
    editThread(threadId, (t) => void Object.assign(t.order!, { stage: 'running', result, dueAt: next.at }));
    schedule(
      'hq.deed',
      { firmId, threadId, deed: next.deed, outcome, later: rest, goesOn: true },
      { at: Math.max(at, next.at), key: `hq.deed:${threadId}` }
    );
  } else if (nothing) {
    editThread(threadId, (t) => void Object.assign(t.order!, { stage: 'failed', result }));
    // Nothing was done, so nothing was used up.
    if (thread.order.paidCents)
      book(firm.id, {
        cents: thread.order.paidCents,
        what: `Not done: ${thread.title}`,
        kind: 'project',
        at
      });
    backToWishes(firm.id, threadId);
    logged(firm.id, nameOf(thread.withId), `Not done: ${thread.title}`);
  } else if (outcome) settle(firm, threadId, outcome, result, at);
  else editThread(threadId, (t) => void Object.assign(t.order!, { stage: 'done', result }));
  if (!nothing && !done?.did?.length && !failed.length) noteWork(firm, result, [thread.withId], 0.3, at);

  const [first = words || did[0] || result, second] = told.messages;
  report(firm, thread, first, at);
  if (second) put(thread.id, thread.withId, second, at + SECOND);
}

const TELL = `Somebody in a company carried out what the boss ordered. Write what they now tell the boss in the company's chat: one or two short messages in their own way of writing. What stands under done is done, what stands under failed is not, and there is nothing beyond that: no check, test, second look or visit to a page that is not listed, nothing a colleague did, nothing that will "go out later" or that somebody "still has to" do, unless it stands under planned. A file, a repository or a page that somebody would want to look at is named with its address. With everything done one sentence is enough, a doubt they still have may stand beside it. Where something failed they say what and why, and what they need or what could be done instead. No excuses by the book. The boss is called by name or role, never he or she; they speak of themselves as I. No picture, screenshot or file can go along in this chat, now or later: whoever had announced one gives the address of the page instead, if it stands under done. It goes to the boss and to nobody else: a text for customers or partners does not belong here.
again: only when the reason passes by itself (a limit for the hour, a service that is down, somebody who is asleep) and trying once more has a point: in how many hours, and what exactly will then be done, complete, with every name, word and number. It really happens then, so only with this they may say that they try again. Otherwise null, and they promise nothing.`;

async function tellHow(
  firm: Firm,
  thread: Thread,
  { did, failed, again, later }: { did: string[]; failed: string[]; again: number; later: Part[] },
  at: Ms
): Promise<{ messages: string[]; again?: { hours: number; what: string } }> {
  const person = peopleOf(firm).find(({ id }) => id === thread.withId);
  const actor = getActor(thread.withId);
  if (!person || !actor || person.status === 'left' || !brainAvailable('react')) return { messages: [] };
  try {
    const answer = await brain.json({
      task: 'hq.told',
      lane: 'live',
      system: TELL,
      prompt: [
        worldBrief({ news: 2 }),
        `<who>\n${personLine(person)}\n${actorCard(actor)}\n</who>`,
        `<order>\n${oneLine(thread.order?.text ?? '')}\n</order>`,
        `<plan>\n${oneLine(thread.order?.plan?.text ?? '')}\n</plan>`,
        `<done>\n${did.map(oneLine).join('\n') || (failed.length ? 'nothing' : 'everything in the plan')}\n</done>`,
        failed.length > 0 && `<failed>\n${failed.map(oneLine).join('\n')}\n</failed>`,
        later.length > 0 &&
          `<planned>\nThese parts happen by themselves at the moment the boss named, and may be mentioned:\n${later
            .map((part) => `${dayAndHour(part.at)}: ${oneLine(part.deed)}`)
            .join('\n')}\n</planned>`,
        again >= MOST_TRIES && 'It has been tried often enough: again is null.',
        bossClock(at)
      ]
        .filter(Boolean)
        .join('\n'),
      schema: z.object({
        messages: z.array(z.string()).describe('1 or 2'),
        again: z.object({ hours: z.number(), what: z.string() }).nullable()
      })
    });
    const retry = failed.length > 0 && again < MOST_TRIES && answer.again;
    return {
      messages: answer.messages.map((text) => text.trim()).filter(Boolean),
      ...(retry &&
        retry.what.trim().length > 8 && {
          again: { hours: clamp(retry.hours || 2, 0.5, 14 * 24), what: retry.what.trim() }
        })
    };
  } catch (error) {
    // The thing itself has happened. It must not happen a second time because nobody found words for it.
    if (error instanceof BrainError) return { messages: [] };
    throw error;
  }
}

/** The mind behind the company. The player's own one gets an entry the first time it acts. */
export const mindOf = (firm: Firm): Id => (firm.kind === 'held' ? firm.id : `co:${firm.id}`);
export function companyActorId(firm: Firm): Id {
  const id = mindOf(firm);
  if (firm.kind === 'held') return id;
  if (!getActor(id))
    rememberActor({
      id,
      kind: 'org',
      name: firm.name,
      real: false,
      simulatable: true,
      handles: firm.domain ? { email: firm.domain } : {},
      website: firm.domain && `https://${firm.domain}`,
      bio: firm.about.description,
      interests: [],
      voice: 'a young company, plain and direct',
      traits: {
        warmth: 0.5,
        skepticism: 0.5,
        humor: 0.3,
        generosity: 0.4,
        techSavvy: 0.9,
        temper: 0.3,
        activity: 0.7
      },
      reach: 500,
      relation: { sentiment: 80, familiarity: 90, notes: [] }
    });
  return id;
}

/* ------------------------------------------------------ all hands -------------------------------------------------- */

const ALL_HANDS = `The boss speaks to everybody in the company. You decide how the people listed take it, each from their own interest, history and mood, and what they write in the channel afterwards.
Most of the staff says nothing. Some thank politely and mean nothing by it, somebody asks the question everybody has, somebody makes a joke, somebody is angry. Only those who would really write something are in the answer.
does: what somebody does because of it outside this channel, in one sentence, when they really would: hand in notice, forward it to a reporter, start organising the others, work through the night on it. Nearly always null.
house is what it does to the mood of everybody else, -15 to 15 points. A speech without news moves nothing.
pay: how the pay of everybody changes in percent, when the boss decided exactly that in this speech. Null for a plan, a threat or a wish, and when it is only about some of them.`;

export async function allHands(firmId: Id, text: string): Promise<{ by: Id; text: string }[]> {
  const firm = getFirm(firmId);
  const words = text.trim();
  if (!firm || !words || !runs(firmId)) return [];
  const team = activePeople(firm);
  if (!team.length) return [];
  const refs = team.map((_, i) => `s${i + 1}`);
  const { reactions, house, pay } = await brain.json({
    task: 'hq.allhands',
    lane: 'live',
    system: ALL_HANDS,
    prompt: [
      worldBrief({ news: 3 }),
      `<company>\n${insideOf(firm)}\n</company>`,
      `<staff>\n${team
        .map(
          (p, i) =>
            `${refs[i]}: ${personLine(p)}; mood ${Math.round(p.mood * 100)}/100; writes: ${oneLine(getActor(p.id)?.voice ?? '')}`
        )
        .join('\n')}\n</staff>`,
      `<remembered>\n${recall({ actorId: firm.id, about: words, limit: 6 }).join('\n')}\n</remembered>`,
      `<speech by="${playerName()}, ${activeSeat(firm.id)?.title ?? 'owner'}">\n${oneLine(words).slice(0, 3000)}\n</speech>`
    ].join('\n'),
    schema: z.object({
      reactions: z
        .array(
          z.object({
            by: z.enum(refs as [string, ...string[]]),
            says: z.string().nullable(),
            moodChange: z.number().describe('how far the speech moves them, -20 to 20 points'),
            does: z.string().nullable()
          })
        )
        .describe('3 to 8'),
      house: z.number(),
      pay: z.number().nullable()
    })
  });
  const now = clock.now();
  const said: { by: Id; text: string }[] = [];
  for (const { by, says, moodChange, does } of reactions.slice(0, 10)) {
    const person = team[refs.indexOf(by)];
    if (!person) continue;
    shiftMood(person.id, clamp(moodChange, -20, 20) / 100);
    noteAbout(
      person.id,
      `The boss told everybody: "${oneLine(words).slice(0, 200)}"`,
      clamp(moodChange, -20, 20) / 2,
      1
    );
    if (says?.trim()) said.push({ by: person.id, text: says.trim() });
    if (does?.trim())
      schedule(
        'hq.move',
        { actorId: person.id, firmId, what: does.trim() },
        { in: (2 + said.length * 5) * HOUR }
      );
  }
  if (pay) payEverybody(firm, clamp(pay, -80, 100) / 100);
  affect(firmId, {
    on: 'mood',
    by: clamp(house, -15, 15) / 100,
    rampDays: 1,
    fadeDays: 45,
    why: 'What the boss told everybody'
  });
  edit(
    firmId,
    (f) =>
      void f.log.unshift({
        id: newId('log'),
        at: now,
        by: playerName(),
        what: `Wrote to everybody: ${titleOf(words)}`
      })
  );
  noteWork(
    firm,
    `${playerName()} told the whole staff: "${oneLine(words).slice(0, 220)}"`,
    team.map(({ id }) => id)
  );
  return said;
}

/** What the boss announced about everybody's pay is on the next payslip. */
function payEverybody(firm: Firm, part: number): void {
  const levels = firm.kind === 'held' && levelsNow(firm);
  if (!levels) return;
  staff.set((s) => {
    for (const p of Object.values(s.byId))
      if (p.firmId === firm.id && p.status === 'active')
        p.salaryCents = Math.round(p.salaryCents * (1 + part));
  });
  const what = `Pay of everybody ${part < 0 ? 'cut' : 'raised'} by ${Math.abs(Math.round(part * 100))}%`;
  affect(firm.id, { on: 'payroll', by: Math.round(levels.payroll * part), rampDays: 0, why: what });
  logged(firm.id, playerName(), what);
}

export function shiftMood(actorId: Id, by: number): void {
  staff.set((s) => {
    const p = s.byId[actorId];
    if (p) p.mood = clamp(p.mood + by, 0, 1);
  });
}

/* -------------------------------------------------------- start ---------------------------------------------------- */

export const startTalk = (): Unsubscribe[] => [
  onTask('hq.read', ({ threadId }) => read(threadId)),
  onTask('hq.answer', ({ threadId, from, messages, actions }, task) =>
    deliver(threadId, from, messages, actions, task.at)
  ),
  onTask('hq.assign', async ({ threadId }, task) => {
    try {
      return await assign(threadId, Math.max(task.at, clock.now() - MINUTE));
    } catch (error) {
      const again = later(error);
      editThread(
        threadId,
        (t) => void (t.waiting = again ? 'Not delivered yet. Trying again.' : 'No answer came.')
      );
      return again;
    }
  }),
  // What the player ordered comes before what the papers and the crowd have to say, and days that are skipped wait for it:
  // whoever comes back after a month finds the work done, not begun.
  onTask('hq.finish', ({ threadId }, task) =>
    clockWaits(finish(threadId, task.at)).catch((error) => later(error) ?? { retryIn: 6 * HOUR })
  ),
  onTask('hq.deed', (payload, task) => clockWaits(carryOut(payload, task.at)).catch((error) => later(error))),
  onTask('hq.move', async ({ actorId, firmId, what }, task) => {
    const firm = getFirm(firmId);
    const person = staff.get().byId[actorId];
    if (!firm || !runs(firmId) || person?.status !== 'active') return;
    if (!brainAvailable('ambient')) return { retryIn: 30 * MINUTE };
    try {
      await enact(actorId, what, {
        lane: 'ambient',
        at: task.at,
        because: `They work at ${firm.name} as ${person.title}. ${standing(firm.id)} ${person.stance}`
      });
    } catch (error) {
      return later(error);
    }
  }),
  onTask('hq.handover', ({ firmId, actorId }, task) => {
    const firm = getFirm(firmId);
    if (!firm || staff.get().byId[actorId]?.status !== 'active') return;
    staff.set(
      (s) =>
        void Object.assign(s.byId[actorId], { status: 'left', leftAt: task.at, leftWhy: 'Handover done' })
    );
  })
];

/** Claude is away: try again. What it refuses or garbles twice is given up. */
export function later(error: unknown): { retryIn: Ms } | void {
  if (error instanceof BrainError && !/^(refused|bad_output)$/.test(error.problem))
    return { retryIn: 15 * MINUTE };
  if (!(error instanceof BrainError)) throw error;
}

export { boss, leaves };

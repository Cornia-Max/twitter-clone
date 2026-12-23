import { brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { findActor, getActor } from '@/world/actors';
import { contributeBrief } from '@/world/brief';
import { notify } from '@/world/comms';
import { activeEmployees, companies, endEmployment, saveCompany } from '@/world/company';
import { leaderOf } from '@/world/governments';
import { sameTown, townName } from '@/world/head-office';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { charge, credit, money, usd } from '@/world/money';
import { playerName } from '@/world/player';
import { grantPowers, NOT_DONE } from '@/world/powers';
import { activeSeat, editSeat, forTheBoard } from '@/world/seats';
import { planMove, subjectOf, townOf } from './plan';
import {
  editEntry,
  entryOf,
  headingOf,
  headOffice,
  movesOf,
  officeKnown,
  officeLine,
  offices,
  placeText,
  saveDraft,
  underWay
} from './state';
import type { Actor } from '@/contracts/actors';
import type { Cents, GeoPlace, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { Power } from '@/world/powers';
import type { Move, MoveKind, MovePlan } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'offices.public': { moveId: Id };
    'offices.day': { moveId: Id };
    'offices.draft': { companyId: Id; by: Id; kind: 'move' | 'open'; town: string; why: string };
  }
}
declare module '@/kernel/bus' {
  interface WorldEvents {
    /** The boxes are there. `leave`: who works there and did not come along. */
    'office.moved': { companyId: Id; move: Move; leave: { actorId: Id; why: string }[]; at: Ms };
  }
}

export type Result<T> = ({ ok: true } & T) | { ok: false; message: string };

const patch = (id: Id, recipe: (move: Move) => void): void =>
  offices.set((s) => {
    const move = s.moves.find((one) => one.id === id);
    if (move) recipe(move);
  });
const moveOf = (id: Id): Move | undefined => offices.get().moves.find((one) => one.id === id);

const runsIt = (companyId: Id): boolean =>
  !!companies.get().items[companyId] ||
  !!tryService('hq')
    ?.firms()
    .some(({ id }) => id === companyId);

/** The company that somebody speaks for: the console knows its own, everybody else is their own. */
const companyBehind = (actor: Actor): Id =>
  tryService('hq')
    ?.firms()
    .find(({ id }) => id === actor.id || tryService('hq')?.mind(id) === actor.id)?.id ?? actor.id;

const businessAccount = (cents: Cents): PaySource | undefined => {
  const account = Object.values(money.get().accounts)
    .filter(({ owner, status, kind }) => owner === 'business' && status === 'active' && kind !== 'loan')
    .sort((a, b) => b.balanceCents - a.balanceCents)[0];
  return account && account.balanceCents >= cents ? { accountId: account.id } : undefined;
};

/** Money leaves the books it belongs to: a bank account of the player's own company, the ledger of one they run. */
function pay(companyId: Id, cents: Cents, what: string, source?: PaySource): Result<{ txnId?: Id }> {
  if (cents <= 0) return { ok: true };
  if (companies.get().items[companyId]) {
    const from = source ?? businessAccount(cents);
    if (!from) return { ok: false, message: `There is no business account with ${usd(cents)} in it.` };
    const paid = charge({
      source: from,
      amountCents: cents,
      merchant: what.slice(0, 60),
      memo: what,
      category: 'other',
      ref: 'offices:move'
    });
    return paid.ok ? { ok: true, txnId: paid.txn.id } : { ok: false, message: paid.message };
  }
  return tryService('hq')?.book({ companyId, cents: -cents, what, kind: 'project' })
    ? { ok: true }
    : { ok: false, message: `The company does not have ${usd(cents)} for this.` };
}

export interface Order {
  companyId: Id;
  kind: MoveKind;
  plan: MovePlan;
  why: string;
  by: Move['by'];
  dayAt?: Ms;
  source?: PaySource;
  /** The money was already set aside with the order. */
  paid?: boolean;
  at?: Ms;
}

/** It is decided. From here on everything runs by the calendar, whether or not anybody looks. */
export function startMove(order: Order): Result<{ move: Move }> {
  const { companyId, kind, plan, by } = order;
  const subject = subjectOf(companyId);
  if (!subject) return { ok: false, message: 'Nobody knows this company.' };
  if (kind === 'move' && underWay(companyId)?.kind === 'move')
    return { ok: false, message: `${subject.name} is already moving. Call that off first.` };
  const now = order.at ?? clock.now();
  const known = officeKnown(companyId);
  const from = known?.place ?? plan.from ?? null;
  if (kind === 'move' && from && sameTown(from, plan.to))
    return { ok: false, message: `${subject.name} is already in ${townName(plan.to)}.` };
  const text = headingOf({ kind, to: plan.to, from });
  if (by === 'player' && !order.paid) {
    const paid = pay(companyId, plan.totalCents, `${subject.name} ${text}`, order.source);
    if (!paid.ok) return paid;
  }
  const actorId = tryService('hq')?.mind(companyId) ?? companyId;
  const move: Move = {
    ...plan,
    id: newId('move'),
    companyId,
    actorId,
    name: subject.name,
    kind,
    from,
    why: order.why.trim().slice(0, 400),
    by,
    decidedAt: now,
    // The staff hears it first, and staff talks.
    publicAt: by === 'player' && subject.heads > 3 ? now + 5 * HOUR : now,
    dayAt: Math.max(order.dayAt ?? 0, now + earliest(plan)),
    status: 'under_way',
    log: [{ at: now, text: by === 'player' ? 'You gave the order.' : 'Decided by its leadership.' }]
  };
  offices.set((s) => void s.moves.unshift(move));
  if (by === 'player') saveDraft(companyId, null);
  schedule('offices.day', { moveId: move.id }, { at: move.dayAt, key: `offices.day:${move.id}` });
  if (move.publicAt <= now) goPublic(move, now);
  else
    schedule('offices.public', { moveId: move.id }, { at: move.publicAt, key: `offices.public:${move.id}` });
  if (by === 'player') {
    record({
      text: `${playerName()} decided that ${subject.name} ${text}. ${move.why}`,
      who: [actorId, ...plan.staff.flatMap(({ actorId: id }) => (id ? [id] : []))],
      weight: 0.45,
      mine: true,
      at: now
    });
    forTheBoard(companyId, now, `The company ${text} for ${usd(plan.totalCents, { compact: true })}.`, 0.4);
  }
  return { ok: true, move };
}

/** With enough people on it a move goes faster than usual, but not overnight. */
export const earliest = (plan: Pick<MovePlan, 'weeks'>): Ms => Math.max(3, (plan.weeks * 7) / 2) * DAY;
export const usual = (plan: Pick<MovePlan, 'weeks'>): Ms => plan.weeks * 7 * DAY;

const weightOf = (move: Move): number => {
  const heads = subjectOf(move.companyId)?.heads ?? move.desks;
  const loud = clamp((getActor(move.actorId)?.reach ?? 0) / 8_000_000, 0, 0.25);
  return clamp(0.02 + Math.log10(heads + 1) * 0.13 + loud, 0.02, 0.8) * (move.kind === 'move' ? 1 : 0.5);
};

function goPublic(move: Move, at: Ms): void {
  const text = headingOf(move);
  const goes = move.staff.filter(({ comes }) => comes).length;
  publishHeadline({
    title: `${move.name} ${text}`,
    facts: [
      `${move.name} ${text}, planned for ${dayText(move.dayAt)}. Reason given: ${move.why}`,
      `Cost: ${usd(move.totalCents, { compact: true })}.`,
      move.kind === 'move' &&
        `About ${Math.round((1 - move.share) * 100)} percent of the staff are not expected to come${move.staff.length ? `; of ${move.staff.length} asked by name ${goes} said yes` : ''}.`,
      move.welcome.says && `${move.welcome.who}: "${move.welcome.says}"`,
      move.farewell.says && `${move.farewell.who}: "${move.farewell.says}"`
    ]
      .filter(Boolean)
      .join(' '),
    kind: 'other',
    about: move.by === 'player' ? 'player' : 'world',
    actorId: move.actorId,
    importance: weightOf(move),
    tags: ['head office', townName(move.to), ...(move.from ? [townName(move.from)] : [])],
    at
  });
  patch(move.id, (m) => void m.log.push({ at, text: 'It is public.' }));
  // Across a border it is a matter for those who govern: they read of it and decide themselves whether to say a word.
  if (move.kind === 'move' && move.from && move.from.countryCode !== move.to.countryCode) {
    const leaders = [move.from, move.to].flatMap(({ countryCode }) => {
      const handle = leaderOf(countryCode)?.handle;
      const actor = handle ? findActor('x', handle) : undefined;
      return actor ? [actor.id] : [];
    });
    if (leaders.length && weightOf(move) > 0.3)
      tryService('agency')?.stir({ actorIds: leaders, about: `${move.name} ${text}. ${move.why}` });
  }
}

/** The day itself: the new address counts from now on, everywhere. */
function moveIn(move: Move, at: Ms): void {
  const { companyId, actorId, to } = move;
  const street = [move.address, to.city, to.region !== to.city && to.region, to.country]
    .filter(Boolean)
    .join(', ');
  editEntry(companyId, actorId, (entry) => {
    if (move.kind === 'move')
      entry.seat = {
        place: to,
        ...(move.address && { address: move.address }),
        ...(move.spot && { spot: move.spot }),
        since: at,
        from: 'Decided in this world'
      };
    else if (move.kind === 'open')
      entry.others.push({
        id: newId('office'),
        place: to,
        ...(move.address && { address: move.address }),
        since: at
      });
    else {
      entry.others = entry.others.filter(({ place }) => !sameTown(place, to));
      entry.closed.push(townName(to));
    }
    if (move.kind !== 'close') entry.closed = entry.closed.filter((town) => town !== townName(to));
  });
  patch(move.id, (m) => {
    m.status = 'done';
    m.log.push({ at, text: move.kind === 'close' ? 'Closed.' : 'Moved in.' });
  });

  const leave =
    move.kind === 'move'
      ? move.staff.flatMap(({ actorId: id, comes, says }) =>
          id && !comes ? [{ actorId: id, why: says }] : []
        )
      : [];
  const own = companies.get().items[companyId];
  if (own) {
    if (move.kind === 'move') saveCompany({ ...own, address: street });
    for (const { actorId: id, why } of leave) {
      const employee = activeEmployees().find((one) => one.actorId === id);
      if (employee) endEmployment(employee.id, 'resigned', `Did not come along to ${townName(to)}: ${why}`);
    }
  } else if (move.kind === 'move' && runsIt(companyId)) {
    const hq = tryService('hq');
    const others = Math.max(0, move.desks - move.staff.length - 1) * (1 - move.share);
    // Part of those who stay behind keep working from where they are; the others are gone.
    if (others >= 1)
      hq?.affect(companyId, {
        on: 'people',
        by: -Math.round(others * 0.6),
        rampDays: 30,
        why: `They did not come along to ${townName(to)}`,
        at
      });
    hq?.affect(companyId, {
      on: 'spend',
      by: (move.deskCents - move.deskNowCents) * move.desks,
      rampDays: 1,
      why: `Rent in ${townName(to)}`,
      at
    });
    hq?.affect(companyId, {
      on: 'mood',
      by: -0.12 * (1 - move.share),
      rampDays: 7,
      fadeDays: 60,
      why: `The move to ${townName(to)}`,
      at
    });
  }
  // Whoever runs it from another town is asked again whether they will live where it is.
  if (activeSeat(companyId) && move.kind === 'move') editSeat(companyId, (seat) => void delete seat.home);
  bus.emit('office.moved', { companyId, move: moveOf(move.id) ?? move, leave, at });

  const done =
    move.kind === 'move'
      ? `${move.name} has moved to ${townName(to)}`
      : move.kind === 'open'
        ? `${move.name} has opened its office in ${townName(to)}`
        : `${move.name} has closed its office in ${townName(to)}`;
  record({
    text: `${done}${move.address ? `, ${move.address}` : ''}. ${move.left}`,
    who: [actorId],
    weight: 0.4,
    public: true,
    ...(move.by === 'player' && { mine: true }),
    at
  });
  if (move.kind === 'move')
    publishHeadline({
      title: done,
      facts: `The new head office is ${street}. ${move.left}`,
      kind: 'other',
      about: move.by === 'player' ? 'player' : 'world',
      actorId,
      importance: weightOf(move) * 0.7,
      tags: ['head office', townName(to)],
      at
    });
  if (runsIt(companyId))
    openOffices(
      companyId,
      done,
      [move.address ?? townName(to), leave.length && `${leave.length} of your people did not come.`]
        .filter(Boolean)
        .join(' · '),
      at
    );
}

/** Until the day it can be stopped. The deposit and the papers are lost. */
export function callOff(moveId: Id): Result<{ backCents: Cents }> {
  const move = moveOf(moveId);
  if (move?.status !== 'under_way') return { ok: false, message: 'This is over already.' };
  const now = clock.now();
  const passed = clamp((now - move.decidedAt) / Math.max(1, move.dayAt - move.decidedAt), 0, 1);
  const backCents = Math.round(move.totalCents * 0.7 * (1 - passed));
  cancelTask(`offices.day:${moveId}`);
  cancelTask(`offices.public:${moveId}`);
  patch(moveId, (m) => {
    m.status = 'called_off';
    m.log.push({ at: now, text: 'Called off.' });
  });
  const what = `Money back from the move to ${townName(move.to)}`;
  if (move.by === 'player' && backCents > 0) {
    const account = Object.values(money.get().accounts).find(
      ({ owner, status, kind }) => owner === 'business' && status === 'active' && kind !== 'loan'
    );
    if (!companies.get().items[move.companyId])
      tryService('hq')?.book({ companyId: move.companyId, cents: backCents, what, kind: 'project' });
    else if (account)
      credit({
        accountId: account.id,
        amountCents: backCents,
        merchant: 'Office lease',
        memo: what,
        category: 'refund'
      });
  }
  const text = `${move.name} called off its plan: it no longer ${headingOf(move)}.`;
  record({
    text,
    who: [move.actorId],
    weight: 0.35,
    public: now >= move.publicAt,
    ...(move.by === 'player' && { mine: true })
  });
  if (now >= move.publicAt)
    publishHeadline({
      title: `${move.name} stays${move.from ? ` in ${townName(move.from)}` : ' where it is'} after all`,
      facts: `${text} ${move.welcome.who} had counted on it.`,
      kind: 'other',
      about: move.by === 'player' ? 'player' : 'world',
      actorId: move.actorId,
      importance: weightOf(move) * 0.7,
      tags: ['head office']
    });
  return { ok: true, backCents };
}

/** What has happened and what is still to come, by the calendar. */
export function timeline(move: Move): { at: Ms; text: string; planned?: boolean }[] {
  const between = (share: number): Ms => move.decidedAt + (move.dayAt - move.decidedAt) * share;
  const steps =
    move.kind === 'close' || move.status === 'called_off'
      ? []
      : [
          { at: between(0.12), text: `Lease signed${move.address ? ` for ${move.address}` : ''}.` },
          ...move.papers.map((paper, i) => ({
            at: between(0.2 + (0.5 * (i + 1)) / (move.papers.length + 1)),
            text: paper.replace(/\.?$/, '.')
          })),
          ...(move.kind === 'move' && move.from
            ? [{ at: between(0.8), text: `Old building handed back. ${move.landlord}` }]
            : [])
        ];
  const day =
    move.status === 'under_way'
      ? [
          { at: move.publicAt, text: 'It becomes public.' },
          { at: move.dayAt, text: move.kind === 'close' ? 'The doors close.' : 'Moving day.' }
        ].filter(({ at }) => at > clock.now())
      : [];
  return [...move.log, ...steps, ...day].sort((a, b) => a.at - b.at);
}

/* ------------------------------------------------- by their own choice --------------------------------------------- */

/** 'Austin, Texas, United States | why' */
function readOrder(text = ''): { town: string; why: string } | null {
  const [town = '', ...rest] = text.split('|').map((part) => part.trim());
  return town.length > 1 ? { town: town.slice(0, 80), why: rest.join(' ').trim() } : null;
}

const YEAR = 365 * DAY;
/** An organisation thinks about where it sits on a few days of the year, and on few of those does anything come of it. */
const thinksOfIt = (id: Id, now: Ms): boolean =>
  rng(`offices:${id}:${Math.floor(now / (3 * DAY))}`).chance(0.05);

/** On the word of the boss: at once when they have seen what it means, else that comes first. */
function onOrder(
  companyId: Id,
  actor: Actor,
  kind: 'move' | 'open',
  town: GeoPlace,
  text: string,
  at: Ms
): string {
  const draft = offices.get().drafts[companyId];
  if (!draft || draft.kind !== kind || !sameTown(draft.plan.to, town)) {
    planOffice(companyId, actor.id, `${kind} | ${text}`, at);
    return `${NOT_DONE}the boss has not seen yet what it means. Rent, taxes, papers and who would come are being worked out now; in a few minutes that is on the page Offices of the console, where the boss decides and names the day`;
  }
  const done = startMove({
    companyId,
    kind,
    plan: draft.plan,
    why: draft.why || 'It is better for the company.',
    by: 'player',
    dayAt: at + usual(draft.plan),
    at
  });
  return done.ok
    ? `${done.move.name} ${headingOf(done.move)} on ${dayText(done.move.dayAt)}. It costs ${usd(draft.plan.totalCents, { compact: true })}.`
    : `${NOT_DONE}${done.message}`;
}
const dayText = (at: Ms): string =>
  new Date(at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

async function decided(actor: Actor, kind: 'move' | 'open', text: string, at: Ms): Promise<string> {
  const companyId = companyBehind(actor);
  const mine = runsIt(companyId);
  const wanted = readOrder(text);
  const town = wanted && (await townOf(wanted.town));
  if (!wanted || !town) return `${NOT_DONE}nobody knows a town called "${wanted?.town ?? ''}"`;
  if (mine) return onOrder(companyId, actor, kind, town, text, at);
  if (!brainAvailable('ambient')) return `${NOT_DONE}nobody could work out a plan now`;
  try {
    const plan = await planMove(companyId, town, kind, { why: wanted.why, lane: 'ambient' });
    const done = startMove({
      companyId,
      kind,
      plan,
      why: wanted.why || 'No reason was given.',
      by: 'themselves',
      dayAt: at + usual(plan),
      at
    });
    if (!done.ok) return `${NOT_DONE}${done.message}`;
    const { move } = done;
    return `${move.name} ${headingOf(move)} on ${dayText(move.dayAt)}. ${move.why} Cost: ${usd(plan.totalCents, { compact: true })}.`;
  } catch (error) {
    if (error instanceof BrainError) return `${NOT_DONE}nobody could work out a plan now`;
    throw error;
  }
}

export function officePowers(actor: Actor): Power[] {
  if (
    actor.kind !== 'org' &&
    !tryService('hq')
      ?.firms()
      .some(({ id }) => tryService('hq')?.mind(id) === actor.id)
  )
    return [];
  const now = clock.now();
  const companyId = companyBehind(actor);
  const mine = runsIt(companyId);
  const busy = underWay(companyId);
  const lately = movesOf(companyId).some(({ decidedAt }) => now - decidedAt < 2 * YEAR);
  // Nobody moves because the player looks: a day in the calendar decides who thinks about it at all.
  if (!mine && (busy || lately || !thinksOfIt(actor.id, now))) return [];
  const seat = officeKnown(companyId);
  const here = seat ? ` It is in ${townName(seat.place)} now.` : '';
  const list: Power[] = [];
  const form = 'text: "City, region, country | the honest reason in one sentence".';
  const allow: Power['allow'] = ({ text }) =>
    readOrder(text) ? true : 'name the town first, then | and the reason';
  if (busy?.kind !== 'move')
    list.push({
      id: 'move_head_office',
      when: mine ? 'ordered' : 'alone',
      public: true,
      weight: 0.5,
      what: `move the head office of the organisation to another town for good.${here} ${mine ? 'The boss has the last word: when they have not seen yet what it means, that is worked out first and shown to them.' : 'Extremely rare and expensive: only for a hard reason of its own, such as rent, taxes, a new law, a quarrel with a governor, people it cannot get, a merger or money running out.'} It takes weeks or months, and part of the staff will not come. ${form}`,
      allow,
      run: ({ text = '' }, moment) => decided(actor, 'move', text, moment?.at ?? clock.now())
    });
  list.push({
    id: 'open_office',
    when: mine ? 'ordered' : 'alone',
    public: true,
    weight: 0.35,
    what: `open one more office in another town, for the people and customers there; the head office stays.${mine ? '' : ' Rare, and only with a reason of its own.'} ${form}`,
    allow,
    run: ({ text = '' }, moment) => decided(actor, 'open', text, moment?.at ?? clock.now())
  });
  const others = entryOf(companyId)?.others ?? [];
  if (others.length)
    list.push({
      id: 'close_office',
      when: mine ? 'ordered' : 'alone',
      public: true,
      weight: 0.35,
      what: `close one of its other offices: ${others.map(({ place }) => townName(place)).join(', ')}. text: "town | the reason".`,
      allow: ({ text = '' }) =>
        others.some(({ place }) => text.toLowerCase().includes(townName(place).toLowerCase()))
          ? true
          : 'there is no such office',
      run: ({ text = '' }, moment) => {
        const office = others.find(({ place }) => text.toLowerCase().includes(townName(place).toLowerCase()));
        return office ? closeOffice(companyId, office.place, readOrder(text)?.why ?? '', moment?.at) : '';
      }
    });
  return list;
}

/**
 * Whoever works there is told "we move to Austin". They do not carry the boxes themselves: they find out what it means and
 * put it on the desk, where the boss says yes or no.
 */
/** Written like "move | Austin, Texas, United States | lower rent". */
export const readsAsOffice = (text: string): boolean => /^\s*(move|open)\s*\|\s*\S/i.test(text);

/** Somebody who works there finds out what it would mean, and puts it on the page Offices of the console. */
export function planOffice(
  companyId: Id,
  by: Id,
  text: string,
  at: Ms = clock.now()
): { kind: 'move' | 'open'; town: string } {
  const [how, town = '', ...why] = text.split('|').map((part) => part.trim());
  const kind = /^open/i.test(how) ? 'open' : 'move';
  schedule(
    'offices.draft',
    { companyId, by, kind, town: town.slice(0, 80), why: why.join(' ').slice(0, 300) },
    { at: at + 20 * SECOND, key: `offices.draft:${companyId}` }
  );
  return { kind, town };
}

function staffPowers(actor: Actor): Power[] {
  const hq = tryService('hq');
  const firm = hq?.firms().find(({ id }) => hq.staff(id).some(({ actorId }) => actorId === actor.id));
  if (!firm || underWay(firm.id)?.kind === 'move') return [];
  return [
    {
      id: 'plan_an_office_move',
      when: 'talk',
      weight: 0.3,
      what: `the boss wants the head office of ${firm.name} moved to another town, or one more office somewhere: find out what it really means (rent, taxes, papers, who of the staff would come) and put it on the page Offices in the console, where the boss decides. Use this and NOT a plan of your own (propose_plan) or do_it_now, also when you are against it, which you say in the same breath. It is ready a few minutes later. text: "move" or "open", then the town with region and country, then the boss's reason, separated by |, like "move | Austin, Texas, United States | lower rent".`,
      allow: ({ text = '' }) =>
        readsAsOffice(text) ? true : 'text has to be written like "move | town | reason"',
      run: ({ text = '' }, moment) => {
        const { kind, town } = planOffice(firm.id, actor.id, text, moment?.at);
        return `${actor.name} works out what it means to ${kind === 'open' ? 'open an office in' : 'move to'} ${town}.`;
      }
    }
  ];
}

const openOffices = (companyId: Id, title: string, body: string, at: Ms): void => {
  const url = tryService('hq')
    ?.firms()
    .find(({ id }) => id === companyId)?.url;
  notify({
    appId: url ? 'chrome' : 'outside',
    title,
    body,
    path: url ? `${url.replace(/\/$/, '')}/offices` : '/',
    group: `offices:${companyId}`,
    at
  });
};

/** Closing takes a month and little else: the lease ends, the people are asked. */
export function closeOffice(companyId: Id, place: GeoPlace, why: string, at: Ms = clock.now()): string {
  const nobody = { who: '', says: '' };
  const done = startMove({
    companyId,
    kind: 'close',
    plan: {
      to: place,
      deskCents: 0,
      deskNowCents: 0,
      desks: 0,
      costs: [],
      totalCents: 0,
      weeks: 5,
      taxes: '',
      law: '',
      papers: [],
      staff: [],
      share: 0,
      welcome: nobody,
      farewell: nobody,
      landlord: '',
      left: ''
    },
    why: why || 'It is no longer needed.',
    by: runsIt(companyId) ? 'player' : 'themselves',
    dayAt: at + 35 * DAY,
    paid: true,
    at
  });
  return done.ok
    ? `${done.move.name} ${headingOf(done.move)}. ${done.move.why}`
    : `${NOT_DONE}${done.message}`;
}

/** Everybody hears of a move the moment it is public, and speaks of the new place once it is there. */
const brief = (): string[] =>
  Object.keys(offices.get().byId)
    .concat(offices.get().moves.map(({ companyId }) => companyId))
    .filter((id, i, all) => all.indexOf(id) === i)
    .flatMap((id) => officeLine(id) ?? [])
    .slice(0, 6);

export function startOffices(): Unsubscribe[] {
  contributeBrief('offices', brief);
  return [
    grantPowers('offices', (actor) => [...officePowers(actor), ...staffPowers(actor)], { always: true }),
    onTask('offices.draft', async ({ companyId, by, kind, town, why }, task) => {
      if (!runsIt(companyId)) return;
      if (!brainAvailable('react')) return { retryIn: 10 * MINUTE };
      const to = await townOf(town);
      if (!to)
        return openOffices(
          companyId,
          `No town called ${town}`,
          'Choose it on the map in the console.',
          task.at
        );
      try {
        const plan = await planMove(companyId, to, kind, { why, lane: 'react' });
        saveDraft(companyId, { kind, plan, why, at: clock.now(), by });
        openOffices(
          companyId,
          `${kind === 'move' ? 'Moving to' : 'An office in'} ${townName(to)}: the plan is ready`,
          `${usd(plan.totalCents, { compact: true })}, ${plan.weeks} weeks${plan.staff.length ? `, ${plan.staff.filter(({ comes }) => comes).length} of ${plan.staff.length} asked would come` : ''}. You decide.`,
          Math.max(task.at, clock.now() - MINUTE)
        );
      } catch (error) {
        if (error instanceof BrainError) return { retryIn: 5 * MINUTE };
        throw error;
      }
    }),
    onTask('offices.public', ({ moveId }, task) => {
      const move = moveOf(moveId);
      if (move?.status === 'under_way') goPublic(move, task.at);
    }),
    onTask('offices.day', ({ moveId }, task) => {
      const move = moveOf(moveId);
      if (move?.status === 'under_way') moveIn(move, task.at);
    })
  ];
}

export { headOffice, placeText };

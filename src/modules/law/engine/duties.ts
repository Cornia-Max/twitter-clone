import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { rememberActor } from '@/world/actors';
import { localName } from '@/world/local-names';
import { fullName } from '@/world/personas';
import { byTheirName, playerName } from '@/world/player';
import { homeOf } from './cast';
import { change, courtDay, enter, meet } from './docket';
import { maybeClose } from './judgment';
import { levy } from './money';
import { markDone } from './orders';
import { postNotice } from './post';
import { allCases, caseOf } from './state';
import { plan, planned } from './steps';
import type {} from '@/contracts/justice';
import type { Ability } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Duty, LegalCase, NewCase } from '@/contracts/law';
import type { Direction, Place, SceneSoFar, Visit } from '@/contracts/outside';

/*
 * What somebody has to do after the decision, or until the hearing: work for the community, see a probation officer,
 * sign at the station, stay out of trouble. There is a place to go to and a person who notices when nobody comes.
 */

export const DUTY = 'law.duty';

/** Work is signed for in at most four rounds: the point is to go there, not to play forty mornings. */
const ROUNDS = 4;
const MEETINGS = 6;

const NAMES: Record<Exclude<Duty['kind'], 'suspended'>, string> = {
  service: 'Community service',
  probation: 'Meeting with the probation officer',
  bail: 'Sign in at the police station'
};

export function dutyFrom(result: string, amount: number, at: Ms): Duty | undefined {
  const all = Math.round(amount);
  const nothing = { done: 0, missed: 0 };
  switch (result) {
    case 'community_service':
      return { ...nothing, kind: 'service', total: all, until: at + 120 * DAY };
    case 'probation':
      return {
        ...nothing,
        kind: 'probation',
        total: Math.max(1, Math.min(MEETINGS, Math.ceil(all / 2))),
        until: at + all * 30 * DAY
      };
    case 'suspended':
      return { ...nothing, kind: 'suspended', total: all, until: at + 365 * DAY };
    default:
      return undefined;
  }
}

/** Decisions of older versions say it in words only. */
function readFrom(file: LegalCase): Duty | undefined {
  const { sentence = '', at = 0 } = file.judgment ?? {};
  const [, count, unit] =
    /(\d+) (hours of community|months of probation|days of prison, suspended)/.exec(sentence) ?? [];
  const result = unit?.startsWith('hours')
    ? 'community_service'
    : unit?.startsWith('months')
      ? 'probation'
      : 'suspended';
  return count ? dutyFrom(result, Number(count), at) : undefined;
}

const dutyOf = (file: LegalCase): Duty | undefined => file.duty ?? readFrom(file);

export const isOpen = ({ kind, done, total, over }: Duty): boolean =>
  !over && (kind === 'suspended' || done < total);

/** The first appointment. Whoever has to work has a week to find boots. */
export function startDuty(caseId: Id, duty: Duty, at: Ms): void {
  change(caseId, (draft) => void (draft.duty = duty));
  if (duty.kind !== 'suspended')
    plan(caseId, 'duty', at + (duty.kind === 'bail' ? 0.2 : duty.kind === 'service' ? 2 : 6) * DAY);
}

const roundHours = ({ total, done }: Duty): number =>
  Math.min(total - done, Math.ceil(total / Math.min(ROUNDS, Math.ceil(total / 8))));

/** "At Austin" is no address: without a map only the name of the town comes back. */
const isExact = (place?: Place): place is Place => !!place && place.name !== place.city;

async function placeFor(duty: Duty, file: LegalCase): Promise<Place> {
  const outside = tryService('outside')!;
  const visits = outside.visits();
  // Where they have been before, the same supervisor waits again.
  const before = visits.find(({ id }) => id === duty.visitId)?.place;
  if (isExact(before)) return before;
  const home = outside.home?.() ?? outside.whereabouts().place;
  if (duty.kind === 'service') {
    const parks = await outside.find('[leisure=park]', home, 0.06, 6);
    if (parks.length) return rng(`duty:${file.id}`).pick(parks);
  }
  if (duty.kind === 'bail') {
    const [station] = await outside.find('[amenity=police]', home, 0.12, 1);
    if (station) return station;
  }
  const found = await outside.nearest('government');
  const court = visits.find(({ kind, ref }) => kind === 'law.hearing' && ref === file.id)?.place;
  const office = !isExact(found) && isExact(court) ? court : found;
  return duty.kind === 'probation' ? { ...office, name: 'Probation office' } : office;
}

/** The same person every time: they remember whether somebody came late last week. */
function whoWaits(file: LegalCase, duty: Duty, place: Place): Id {
  const seed = `duty:${file.id}:${duty.kind}`;
  const id = `duty_${rng(seed)
    .int(1, 2 ** 40)
    .toString(36)}`;
  const role = {
    service: 'supervisor for community service',
    probation: 'probation officer',
    bail: 'constable at the front desk',
    suspended: ''
  }[duty.kind];
  const character = rng(`${seed}:who`).pick([
    'strict to the minute, thaws when somebody really works, terrible jokes',
    'kind and overworked, forty people on the list, writes everything down by hand',
    'dry, has heard every excuse, respects whoever does not try one',
    'cheerful, talks about football and food, but signs for nothing that was not done',
    'close to retirement, patient, calls everybody by their first name, notices a lie at once'
  ]);
  rememberActor({
    id,
    kind: 'persona',
    name: localName(seed, place.countryCode)?.name ?? fullName(seed),
    real: false,
    simulatable: true,
    handles: {},
    headline: role,
    occupation: role,
    location: place.city,
    interests: [],
    voice: character,
    traits: {
      warmth: 0.5,
      skepticism: 0.6,
      humor: 0.4,
      generosity: 0.4,
      techSavvy: 0.3,
      temper: 0.4,
      activity: 0.5
    },
    reach: 0,
    relation: { sentiment: 0, familiarity: 0.2, notes: [] }
  });
  return id;
}

function wording(file: LegalCase, duty: Duty): { title: string; situation: string; note: string } {
  const late = duty.missed ? ' They did not come to an appointment before, and were warned in writing.' : '';
  const base = `${playerName()} was ${duty.kind === 'bail' ? 'let go until the hearing' : 'sentenced'} in ${file.title} (${file.cause}).${late}`;
  switch (duty.kind) {
    case 'service': {
      const hours = roundHours(duty);
      return {
        title: `Community service, ${hours} of ${duty.total} hours`,
        situation: `${base} The work is real work for this neighbourhood and fits the place: litter, leaves, a fence to paint, a kitchen. ${duty.done} of ${duty.total} hours are signed for; this round is ${hours} hours, over a few days. The scene is the first day: who is here, what is to be done, the vest and the gloves, a few of the others who have to be here too, work, a break, and at the end the supervisor looks at what was done and signs for the round.`,
        note: `${duty.done} of ${duty.total} hours are done. Come in clothes that may get dirty; you get a vest and tools there. If you stay away you are warned once. The second time it goes back to the court.`
      };
    }
    case 'probation':
      return {
        title: `${NAMES.probation}, ${duty.done + 1} of ${duty.total}`,
        situation: `${base} This is meeting ${duty.done + 1} of ${duty.total}. The probation officer wants to know how it really goes: where the player lives, what they live on, whether there was trouble, what they are doing about what brought them here; and gives one thing to do until next time. It is a talk of a quarter of an hour, not an interrogation.`,
        note: 'A talk of a quarter of an hour. If you stay away you are warned once. The second time it goes back to the court.'
      };
    default:
      return {
        title: NAMES.bail,
        situation: `${base} The condition: ${file.bail ?? 'to report here'}. The player signs the book at the front desk, says whether anything has changed, and is reminded of the day in court. It takes two minutes.`,
        note: `It is a condition of being free until the hearing: ${file.bail ?? 'to report here'}. It takes two minutes.`
      };
  }
}

/** Sends the player the next appointment. */
export async function arrangeDuty(file: LegalCase, now: Ms): Promise<void> {
  const outside = tryService('outside');
  const duty = dutyOf(file);
  if (!outside || !duty || !isOpen(duty) || duty.kind === 'suspended') return;
  if (duty.kind === 'bail' && (file.judgment || !file.hearingAt)) return;
  const known = outside.visits().find(({ id }) => id === duty.visitId);
  if (known && ['open', 'here'].includes(known.status)) return;
  if (file.stage === 'appeal') return plan(file.id, 'duty', now + 20 * DAY);
  const held = tryService('justice')?.held?.();
  if (held) return plan(file.id, 'duty', Math.max(now, held.until) + 2 * DAY);
  const place = await placeFor(duty, file);
  let at = courtDay(now + 2 * DAY, 9 + (duty.kind === 'probation' ? 2 : 0), homeOf().timezone);
  if (duty.kind === 'bail' && file.hearingAt && at > file.hearingAt - 12 * HOUR) return;
  if (at < now + 6 * HOUR) at += DAY;
  const visit = outside.arrange({
    kind: DUTY,
    ...wording(file, duty),
    place,
    at,
    // The front desk is open all day; a crew that has left with the van is gone.
    until: at + (duty.kind === 'bail' ? 9 : 1) * HOUR,
    withIds: [whoWaits(file, duty, place)],
    binding: true,
    ref: file.id
  });
  change(file.id, (draft) => void (draft.duty = { ...duty, visitId: visit.id }));
  const day = new Date(at).toLocaleDateString(homeOf().countryCode === 'US' ? 'en-US' : 'en-GB', {
    dateStyle: 'full',
    timeZone: homeOf().timezone
  });
  const entry = enter(file.id, {
    at: now,
    by: 'court',
    kind: 'notice',
    title: `${visit.title}: when and where`,
    text: `${day}, from ${timeAt(at)}, at ${place.name}${place.address ? `, ${place.address}` : ''}.\n\n${visit.note ?? ''}`
  });
  postNotice(caseOf(file.id) ?? file, entry, now, `${day}, from ${timeAt(at)}, at ${place.name}.`);
}

const timeAt = (at: Ms): string =>
  new Date(at).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: homeOf().timezone
  });

const sentHome = new Set<Id>();

function outcomes(visit: Visit): Ability[] {
  const file = caseOf(visit.ref);
  const duty = file?.duty;
  if (!file || !duty || duty.visitId !== visit.id) return [];
  return [
    {
      id: 'send_home',
      what: 'Only when the player refuses what they are here for, or is drunk or threatening, after one clear warning: this appointment does not count. text: why, one sentence.',
      allow: ({ text }) => (text?.trim() ? true : 'say why'),
      run: ({ text = '' }) => {
        sentHome.add(visit.id);
        return `${playerName()} was sent home from ${visit.title.toLowerCase()}: ${text}`;
      }
    }
  ];
}

function direction(visit: Visit, so: SceneSoFar): Direction | undefined {
  const duty = caseOf(visit.ref)?.duty;
  if (!duty) return undefined;
  const length = duty.kind === 'bail' ? 2 : 5;
  return {
    text: `This takes about ${length} exchanges, now it is number ${so.turns + 1}. ${so.turns + 1 >= length ? 'It is time to finish: the signature is put down and everybody goes home (over).' : 'It is an ordinary day here, with other people and their own worries.'} Everybody who came gets the signature in the end, whether they were charming or not. ${duty.kind === 'service' ? `The signature today is for the whole round of ${roundHours(duty)} hours; the days in between are not played.` : ''} The next appointment comes by letter: nobody names a day or an hour, asked for it they say that.`
  };
}

/** It was done, or it was not. */
function ended(visit: Visit, summary: string): void {
  const file = caseOf(visit.ref);
  const duty = file?.duty;
  if (visit.kind !== DUTY || !file || !duty || duty.visitId !== visit.id || visit.status === 'cancelled')
    return;
  const at = clock.now();
  const came = visit.status === 'done' && !sentHome.delete(visit.id);
  if (!came && tryService('justice')?.held?.()) return plan(file.id, 'duty', at + 2 * DAY);
  if (came) return signedFor(file, duty, visit, summary, at);
  missed(file, duty, visit, visit.status === 'missed' ? 'Nobody came.' : byTheirName(summary), at);
}

function signedFor(file: LegalCase, duty: Duty, visit: Visit, summary: string, at: Ms): void {
  const done = duty.kind === 'service' ? duty.done + roundHours(duty) : duty.done + 1;
  const finished = done >= duty.total;
  change(
    file.id,
    (draft) => void (draft.duty = { ...duty, done, ...(finished && { over: 'done' as const }) })
  );
  const entry = enter(file.id, {
    at,
    by: 'court',
    kind: 'minutes',
    title:
      duty.kind === 'service'
        ? `Community service: ${done} of ${duty.total} hours done`
        : `${visit.title}: attended`,
    text: byTheirName(summary)
  });
  if (!finished) return plan(file.id, 'duty', at + spacing(duty, at));
  if (duty.kind === 'bail') return;
  finishOrders(file, 'Done and signed for.', at);
  postNotice(caseOf(file.id) ?? file, entry, at, 'That was all of it. Nothing more has to be done.');
  maybeClose(file.id, at);
}

/** Service comes every other week, the talks are spread over the months that are left. */
const spacing = ({ kind, total, done, until }: Duty, at: Ms): Ms =>
  kind === 'service' ? 9 * DAY : Math.max(14 * DAY, (until - at) / Math.max(1, total - done) - 4 * DAY);

function finishOrders(file: LegalCase, how: string, at: Ms): void {
  for (const { id, doneAt } of file.orders)
    if (!doneAt) {
      markDone(file.id, id, how, at);
      meet(file.id, { kind: 'order', entryId: id }, at);
    }
}

function missed(file: LegalCase, duty: Duty, visit: Visit, what: string, at: Ms): void {
  const count = duty.missed + 1;
  const place = visit.place.name;
  const last = count > 1;
  change(
    file.id,
    (draft) => void (draft.duty = { ...duty, missed: count, ...(last && { over: 'broken' as const }) })
  );
  const follows = !last
    ? 'This is a written warning. A new appointment follows. If you cannot come, say so there and bring a proof; if nobody comes a second time, the court is told.'
    : duty.kind === 'bail'
      ? 'It is the second time. A condition of the release was broken. The police have been told to bring you in.'
      : 'It is the second time. The matter goes back to the court, which can put something harder in its place.';
  const entry = enter(file.id, {
    at,
    by: 'court',
    kind: 'notice',
    title: last ? `${NAMES[visitKind(duty)]}: report to the court` : `${NAMES[visitKind(duty)]}: warning`,
    text: `${visit.title}, ${place}. ${what}\n\n${follows}`
  });
  postNotice(caseOf(file.id) ?? file, entry, at, follows);
  if (!last) return plan(file.id, 'duty', at + DAY);
  if (duty.kind === 'bail') return brokeBail(file, at);
  finishOrders(file, 'Not done. It went back to the court.', at);
  tryService('law')?.open(breachOf(file, duty, at));
  maybeClose(file.id, at);
}

const visitKind = ({ kind }: Duty): keyof typeof NAMES => (kind === 'suspended' ? 'probation' : kind);

const breachOf = (file: LegalCase, duty: Duty, at: Ms): NewCase => ({
  kind: 'criminal',
  playerIs: 'defendant',
  actorId: file.plaintiff.actorId ?? '',
  cause:
    duty.kind === 'service' ? 'not doing the community service ordered' : 'breaking the terms of probation',
  facts: `In ${file.title} (${file.docket}) the court decided on ${new Date(file.judgment?.at ?? at).toLocaleDateString('en-US', { dateStyle: 'long' })}: ${file.judgment?.sentence}. ${duty.kind === 'service' ? `${duty.done} of ${duty.total} hours were done.` : `${duty.done} of ${duty.total} meetings were kept.`} ${playerName()} stayed away twice, the second time after a written warning.`,
  demandCents: 100_000,
  at
});

/** Somebody who runs loses what was put up for them. */
export function forfeitBail(file: LegalCase, at: Ms): string {
  const cents = file.bailCents ?? 0;
  if (cents <= 0) return '';
  const taken = levy(file, cents, at);
  change(file.id, (draft) => void (draft.bailCents = 0));
  const amount = (value: number): string => `$${(value / 100).toLocaleString('en-US')}`;
  return taken >= cents
    ? ` The bail of ${amount(cents)} is forfeited and was collected.`
    : ` The bail of ${amount(cents)} is forfeited; ${amount(taken)} could be collected.`;
}

function brokeBail(file: LegalCase, at: Ms): void {
  const lost = forfeitBail(file, at);
  if (lost) enter(file.id, { at, by: 'court', kind: 'order', title: 'Bail forfeited', text: lost.trim() });
  tryService('justice')?.want({
    why: `did not sign in at the station as ordered in ${file.title}`,
    caseId: file.id
  });
}

/** A sentence that hangs over somebody, for the judge of the next case. */
export function hanging(file: LegalCase, at: Ms): { file: LegalCase; duty: Duty } | undefined {
  for (const other of allCases()) {
    const duty =
      other.id !== file.id && other.kind === 'criminal' && other.judgment ? dutyOf(other) : undefined;
    if (duty && !duty.over && duty.until > at && ['suspended', 'probation'].includes(duty.kind))
      return { file: other, duty };
  }
  return undefined;
}

/** Guilty again: what was suspended is not suspended any longer. Returns the days it adds. */
export function activate(file: LegalCase, at: Ms): number {
  const old = hanging(file, at);
  if (old?.duty.kind !== 'suspended') return 0;
  change(old.file.id, (draft) => void (draft.duty = { ...old.duty, over: 'broken' }));
  const entry = enter(old.file.id, {
    at,
    by: 'court',
    kind: 'order',
    title: 'Suspended sentence takes effect',
    text: `${playerName()} was convicted again, in ${file.title}. The ${old.duty.total} days that were suspended have to be served now.`
  });
  postNotice(caseOf(old.file.id) ?? old.file, entry, at);
  return old.duty.total;
}

/** The time for it has run out. Undefined when the order has nothing to do with a duty. */
export function dutyDue(file: LegalCase, at: Ms): 'over' | 'goes_on' | undefined {
  const duty = file.duty;
  if (!duty || duty.kind === 'suspended' || duty.kind === 'bail') return undefined;
  if (!isOpen(duty) || (duty.kind === 'probation' && at >= duty.until - DAY)) return 'over';
  if (!planned(file.id, 'duty')) plan(file.id, 'duty', at);
  return 'goes_on';
}

/** Files from before there were duties: what was ordered then is to be done now. */
function catchUp(): void {
  const now = clock.now();
  for (const file of allCases()) {
    if (file.kind !== 'criminal' || file.duty || file.stage !== 'judgment') continue;
    const duty = readFrom(file);
    if (duty) startDuty(file.id, { ...duty, until: Math.max(duty.until, now + 60 * DAY) }, now);
  }
}

export function startDuties(): Unsubscribe[] {
  queueMicrotask(catchUp);
  const outside = tryService('outside');
  return [
    outside?.outcomes(DUTY, outcomes) ?? (() => undefined),
    outside?.direct?.(DUTY, direction) ?? (() => undefined),
    bus.on('visit.ended', ({ visit, summary }) => ended(visit, summary))
  ];
}

/** Nothing has to be done any more: a higher court said so. */
export function dropDuty(caseId: Id, at: Ms): void {
  const file = caseOf(caseId);
  if (!file?.duty) return;
  const outside = tryService('outside');
  const visit = outside?.visits().find(({ id }) => id === file.duty?.visitId);
  if (visit?.status === 'open') outside?.cancel(visit.id, 'The higher court has decided otherwise');
  change(caseId, (draft) => void delete draft.duty);
  finishOrders(file, 'Lifted on appeal.', at);
}

import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, WEEK } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { actors, getActor, noteAbout } from '@/world/actors';
import { endAgreement } from '@/world/agreements';
import { activeEmployees, companies, currentCompany, endEmployment } from '@/world/company';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { playerName } from '@/world/player';
import { forfeit } from './captable';
import { traction } from './facts';
import { mailFor, stateIn } from './folk';
import { moraleAt, restingMorale, settleMood } from './morale';
import { goingRate, skillOf } from './pay';
import {
  candidateOf,
  editEmployee,
  editFile,
  employeeById,
  fileOf,
  isEmployed,
  nameOf,
  payroll,
  staff,
  work
} from './state';
import {
  addDays,
  dayAt,
  dayKey,
  hoursBetween,
  isWorkday,
  momentOf,
  OPENS,
  parseDay,
  weekday,
  workdayFrom
} from './worktime';
import { usd } from './words';
import type { Employee } from '@/contracts/company';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Shock } from './morale';
import type { StaffFile, TimeOff } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** One morning at the office: moods, sick days, what people have on their minds. */
    'people.day': { day: string };
    'people.lastDay': { employeeId: Id };
    'people.backFromLeave': { employeeId: Id };
  }
}
declare module '@/kernel/bus' {
  interface WorldEvents {
    /** Somebody is away, or back: what they work on moves. */
    'people.away': { employeeId: Id; until: Ms };
    /** Final pay is due for somebody who leaves. */
    'people.leaving': { employee: Employee; severanceCents: Cents; at: Ms };
  }
}

/* ------------------------------------------------------- the file ------------------------------------------------- */

const main = (e: Employee): string => skillOf(e.title, e.department);
export const mainSkill = (e: Employee): number =>
  e.skills[main(e)] ?? Math.max(0.3, ...Object.values(e.skills), 0.3);
export const marketFor = (e: Employee): Cents =>
  Math.round((goingRate(e.title, e.department) * (0.78 + 0.42 * mainSkill(e))) / 100_000) * 100_000;

/** Address at the company's own domain: kim@tidepool.ai. */
function workAddress(actorId: Id): void {
  const actor = getActor(actorId);
  const domain = currentCompany()?.domain;
  if (!actor || !domain || actor.real || actor.handles.email?.endsWith(`@${domain}`)) return;
  const [first, ...rest] = actor.name
    .toLowerCase()
    .replace(/[^a-z ]/g, '')
    .split(' ');
  const taken = Object.values(actors.get().byId).some(
    ({ handles }) => handles.email === `${first}@${domain}`
  );
  const email = `${taken ? `${first}.${rest.at(-1) ?? 'team'}` : first}@${domain}`;
  actors.set((s) => void (s.byId[actorId].handles.email = email));
}

/** Starts the personnel file. People who came another way (a takeover, a contract) get theirs when they join. */
export function openFile(
  employee: Employee,
  known: Partial<Pick<StaffFile, 'state' | 'candidateId' | 'signingCents'>> & { at?: Ms } = {}
): StaffFile {
  const existing = fileOf(employee.id);
  if (existing) return existing;
  const actor = getActor(employee.actorId);
  const at = known.at ?? clock.now();
  const place = known.state ?? (actor?.location ? stateIn(actor.location) : 'CA');
  const own = actor?.handles.email;
  const file: StaffFile = {
    employeeId: employee.id,
    marketCents: marketFor(employee),
    state: place,
    contractor: place === '',
    mood: { level: employee.morale, at, shocks: [] },
    timeOff: [],
    reviews: [],
    raises: [],
    personalEmail:
      own && !own.endsWith(`@${currentCompany()?.domain}`)
        ? own
        : mailFor(nameOf(employee.actorId), employee.id),
    candidateId: known.candidateId,
    saves: Math.round(rng(`${employee.id}:saves`).float(0, 8)) / 100,
    ...(known.signingCents && { signingCents: known.signingCents })
  };
  staff.set((s) => void (s.files[employee.id] = file));
  return file;
}

function onJoined(employee: Employee): void {
  if (Object.keys(employee.skills).length === 0) {
    const r = rng(`${employee.id}:skill`);
    editEmployee(
      employee.id,
      (e) => void (e.skills = { [main(employee)]: clamp(r.gauss(0.6, 0.14), 0.3, 0.92) })
    );
  }
  const known = fileOf(employee.id);
  openFile(employeeById(employee.id) ?? employee);
  workAddress(employee.actorId);
  refreshMood(employee.id);
  // Colleagues notice that the team grows.
  if (!known?.candidateId) return;
  for (const e of activeEmployees())
    if (e.id !== employee.id) shock(e.id, 0.03, 6, `${nameOf(employee.actorId)} joined the team`);
}

/* --------------------------------------------------------- mood --------------------------------------------------- */

const unpaidRuns = (id: Id): number =>
  payroll.get().runs.filter((r) => r.owedSince && r.rows.some(({ employeeId }) => employeeId === id)).length;

const backlog = (id: Id, now: Ms): number =>
  work
    .get()
    .items.filter((w) => w.employeeId === id && w.status === 'doing')
    .reduce((sum, w) => sum + (w.startedAt ? hoursBetween(now, w.dueAt) : (w.hours ?? 4)), 0);

export function restingFor(e: Employee, now: Ms = clock.now(), months = traction(now).runwayMonths): number {
  const file = fileOf(e.id);
  return restingMorale({
    salaryCents: e.salaryCents,
    marketCents: file?.marketCents ?? marketFor(e),
    equityBps: e.equityBps,
    backlogHours: backlog(e.id, now),
    sentiment: getActor(e.actorId)?.relation.sentiment ?? 0,
    runwayMonths: months,
    healthInsurance: !!payroll.get().setup?.health,
    unpaid: unpaidRuns(e.id)
  });
}

export function refreshMood(id: Id, now: Ms = clock.now(), months?: number): number {
  const e = employeeById(id);
  const file = fileOf(id);
  if (!isEmployed(e) || !file) return e?.morale ?? 0;
  const resting = restingFor(e, now, months);
  const mood = settleMood(file.mood, resting, now);
  const morale = Math.round(moraleAt(mood, resting, now) * 1000) / 1000;
  editFile(id, (f) => void (f.mood = mood));
  if (Math.abs(morale - e.morale) > 0.004) editEmployee(id, (d) => void (d.morale = morale));
  return morale;
}

export function shock(id: Id, by: number, halfLife: number, why: string, at: Ms = clock.now()): void {
  const entry: Shock = { at, by, halfLife, why };
  editFile(id, (f) => void f.mood.shocks.push(entry));
  refreshMood(id, Math.max(at, clock.now()));
}
export const shockAll = (by: number, halfLife: number, why: string, except?: Id): void =>
  activeEmployees().forEach((e) => {
    if (e.id !== except) shock(e.id, by, halfLife, why);
  });

export const moodWord = (morale: number): string =>
  morale < 0.25
    ? 'Miserable'
    : morale < 0.42
      ? 'Unhappy'
      : morale < 0.6
        ? 'So-so'
        : morale < 0.8
          ? 'Good'
          : 'Great';

/* ----------------------------------------------------- what bosses do --------------------------------------------- */

export function changePay(id: Id, salaryCents: Cents, effect?: 'raise'): string {
  const e = employeeById(id);
  if (!isEmployed(e) || salaryCents === e.salaryCents) return '';
  const before = e.salaryCents;
  const change = salaryCents / before - 1;
  editEmployee(id, (d) => void (d.salaryCents = salaryCents));
  editFile(id, (f) => {
    f.raises.push({ at: clock.now(), fromCents: before, toCents: salaryCents });
    if (f.request && salaryCents >= f.request.cents * 0.97) delete f.request;
  });
  shock(
    id,
    change > 0 ? Math.min(0.28, 0.06 + change * 1.4) : Math.max(-0.6, change * 3 - 0.1),
    change > 0 ? 25 : 45,
    change > 0 ? `a raise to ${usd(salaryCents)}` : `a pay cut to ${usd(salaryCents)}`
  );
  noteAbout(
    e.actorId,
    `${change > 0 ? 'I got a raise' : 'They cut my salary'}: from ${usd(before)} to ${usd(salaryCents)} a year.`,
    change > 0 ? Math.min(15, change * 90) : -Math.min(45, -change * 160 + 8)
  );
  tryService('agency')?.stir({
    actorIds: [e.actorId],
    about: `${playerName()} changed their salary from ${usd(before)} to ${usd(salaryCents)} a year${effect ? ', as they had asked' : ''}.`,
    within: DAY
  });
  return `${nameOf(e.actorId)} earns ${usd(salaryCents)} a year from now on.`;
}

export function refuseRaise(id: Id): void {
  const e = employeeById(id);
  const request = fileOf(id)?.request;
  if (!isEmployed(e) || !request) return;
  editFile(id, (f) => void delete f.request);
  shock(id, -0.14, 20, `the raise to ${usd(request.cents)} was refused`);
  noteAbout(e.actorId, `I asked for ${usd(request.cents)} a year and ${playerName()} said no.`, -7);
  tryService('agency')?.stir({
    actorIds: [e.actorId],
    about: `${playerName()} refused the raise to ${usd(request.cents)} they had asked for.`,
    within: 2 * DAY
  });
}

export function giveReview(id: Id, text: string): void {
  const e = employeeById(id);
  const words = text.trim();
  if (!isEmployed(e) || !words) return;
  editFile(id, (f) => void f.reviews.push({ at: clock.now(), text: words }));
  noteAbout(e.actorId, `My performance review from ${playerName()}: "${words.slice(0, 300)}"`, 0, 4);
  tryService('agency')?.stir({
    actorIds: [e.actorId],
    about: `${playerName()} gave them this performance review: "${words.slice(0, 600)}"`,
    within: 6 * HOUR
  });
}

export function setManager(id: Id, managerId: Id | undefined): void {
  // Nobody reports to somebody who reports to them.
  for (let at = managerId; at; at = fileOf(at)?.managerId) if (at === id) return;
  editFile(id, (f) => void (f.managerId = managerId));
}
export function changeRole(id: Id, title: string, department: string): void {
  const e = employeeById(id);
  if (!isEmployed(e) || !title.trim()) return;
  const up = goingRate(title, department) > goingRate(e.title, e.department) * 1.05;
  editEmployee(id, (d) => {
    d.title = title.trim();
    d.department = department.trim() || d.department;
  });
  const now = employeeById(id)!;
  editFile(id, (f) => void (f.marketCents = marketFor(now)));
  if (up) shock(id, 0.12, 25, `the promotion to ${title.trim()}`);
  else refreshMood(id);
}

/* -------------------------------------------------------- leave --------------------------------------------------- */

/** Paid vacation and sick leave, in hours a year. */
export const ALLOWANCE = { vacation: 120, sick: 56, other: 24 } as const;
export const daysOff = (t: Pick<TimeOff, 'from' | 'to'>): number => {
  const [from, to] = [parseDay(t.from), parseDay(t.to)];
  if (!from || !to) return 0;
  let days = 0;
  for (let day = from, i = 0; i < 120 && dayKey(day) <= dayKey(to); day = addDays(day, 1), i++)
    if (isWorkday(day)) days++;
  return days;
};
export const usedHours = (file: StaffFile, kind: TimeOff['kind'], year: number): number =>
  file.timeOff
    .filter(
      (t) =>
        t.kind === kind && t.from.startsWith(`${year}-`) && (t.status === 'approved' || t.status === 'taken')
    )
    .reduce((sum, t) => sum + daysOff(t) * 8, 0);

/** Hours of approved leave in a pay period. */
export const leaveHoursIn = (file: StaffFile, from: string, to: string): number =>
  file.timeOff
    .filter((t) => t.status === 'approved' || t.status === 'taken')
    .reduce(
      (sum, t) =>
        t.to < from || t.from > to
          ? sum
          : sum + daysOff({ from: t.from > from ? t.from : from, to: t.to < to ? t.to : to }) * 8,
      0
    );

export function askForLeave(
  id: Id,
  request: { kind: TimeOff['kind']; from: string; to: string; note?: string },
  at: Ms = clock.now()
): TimeOff {
  const sick = request.kind === 'sick';
  const entry: TimeOff = {
    ...request,
    id: newId('off'),
    status: sick ? 'approved' : 'requested',
    askedAt: at
  };
  editFile(id, (f) => void f.timeOff.push(entry));
  if (sick) beginLeave(id, entry, at);
  return entry;
}
export function decideLeave(id: Id, leaveId: Id, approve: boolean): void {
  const e = employeeById(id);
  const entry = fileOf(id)?.timeOff.find((t) => t.id === leaveId);
  if (!isEmployed(e) || entry?.status !== 'requested') return;
  editFile(id, (f) => {
    f.timeOff.find((t) => t.id === leaveId)!.status = approve ? 'approved' : 'denied';
  });
  shock(
    id,
    approve ? 0.05 : -0.16,
    approve ? 8 : 15,
    approve ? 'the vacation was approved' : 'the vacation was refused'
  );
  noteAbout(
    e.actorId,
    `${playerName()} ${approve ? 'approved' : 'refused'} my time off from ${entry.from} to ${entry.to}.`,
    approve ? 2 : -7
  );
  if (approve) planLeave(id, entry);
}
function planLeave(id: Id, entry: TimeOff): void {
  const from = parseDay(entry.from);
  if (from && momentOf(from, OPENS) <= clock.now()) beginLeave(id, entry, clock.now());
}
function beginLeave(id: Id, entry: TimeOff, at: Ms): void {
  const to = parseDay(entry.to);
  if (!to) return;
  const until = momentOf(workdayFrom(addDays(to, 1)), OPENS);
  if (until <= at) return;
  editEmployee(id, (e) => void (e.status = 'on_leave'));
  editFile(id, (f) => {
    const own = f.timeOff.find((t) => t.id === entry.id);
    if (own) own.status = 'taken';
  });
  schedule('people.backFromLeave', { employeeId: id }, { at: until, key: `back:${id}` });
  bus.emit('people.away', { employeeId: id, until });
}

/* ------------------------------------------------------- leaving -------------------------------------------------- */

const monthsHere = (e: Employee, at: Ms): number => Math.max(0, (at - e.startsAt) / (30.44 * DAY));

function closeFile(e: Employee, at: Ms): void {
  cancelTask(`lastDay:${e.id}`);
  cancelTask(`back:${e.id}`);
  const company = currentCompany();
  if (company) {
    const holders = forfeit(company.holders, nameOf(e.actorId), monthsHere(e, at));
    if (
      holders.length !== company.holders.length ||
      holders.some((h, i) => h.shares !== company.holders[i].shares)
    ) {
      companies.set((s) => void (s.items[company.id].holders = holders));
      bus.emit('company.changed', { company: companies.get().items[company.id], event: 'updated' });
    }
  }
  const file = fileOf(e.id);
  const offer = file?.candidateId ? candidateOf(file.candidateId)?.offer : undefined;
  if (offer) endAgreement(offer.agreementId, 'terminated', 'The employment ended', at);
  const actor = getActor(e.actorId);
  if (actor && file && !actor.real)
    actors.set((s) => {
      s.byId[e.actorId].handles.email = file.personalEmail;
    });
}

/** `severanceWeeks` of pay soften it, for the person and for those who stay. */
export function letGo(id: Id, reason: string, severanceWeeks = 0): void {
  const e = employeeById(id);
  if (!isEmployed(e)) return;
  const now = clock.now();
  const name = nameOf(e.actorId);
  const soft = Math.min(1, severanceWeeks / 8);
  const recent = Object.values(companies.get().employees).filter(
    (o) => o.status === 'fired' && o.endedAt && now - o.endedAt < 3 * WEEK
  ).length;
  const severanceCents = Math.round((e.salaryCents / 52) * severanceWeeks);
  bus.emit('people.leaving', { employee: e, severanceCents, at: now });
  closeFile(e, now);
  endEmployment(id, 'fired', reason.trim() || undefined);
  noteAbout(
    e.actorId,
    `${playerName()} let me go from ${currentCompany()?.name}${reason.trim() ? `: "${reason.trim().slice(0, 200)}"` : ' without giving a reason'}. ${severanceWeeks ? `${severanceWeeks} weeks of severance.` : 'No severance.'}`,
    -45 + soft * 30
  );
  shockAll(-(0.16 + 0.05 * Math.min(4, recent)) * (1 - soft * 0.45), 24, `${name} was let go`, id);
  record({
    text: `${playerName()} let ${name}, ${e.title}, go from ${currentCompany()?.name}${reason.trim() ? ` (reason given: ${reason.trim().slice(0, 140)})` : ''}, ${severanceWeeks ? `with ${severanceWeeks} weeks of severance` : 'without severance'}.`,
    who: [e.actorId, ...activeEmployees().map((o) => o.actorId)],
    weight: 0.45,
    mine: true
  });
  if (recent >= 2)
    publishHeadline({
      title: `${currentCompany()?.name} lays off ${recent + 1} people`,
      facts: `${recent + 1} people were let go within three weeks. ${activeEmployees().length} remain.`,
      kind: 'layoff',
      about: 'player',
      importance: clamp(0.03 + recent * 0.02, 0, 0.3),
      tags: ['jobs', 'layoffs']
    });
  tryService('agency')?.stir({
    actorIds: [
      e.actorId,
      ...activeEmployees()
        .slice(0, 3)
        .map((o) => o.actorId)
    ],
    about: `${name} was let go from ${currentCompany()?.name} by ${playerName()} today${severanceWeeks ? ` with ${severanceWeeks} weeks of severance` : ' without severance'}.`,
    within: 2 * DAY
  });
}

/** Two weeks, as usual, unless they simply walk out. */
export function resign(e: Employee, reason: string, days: number, at: Ms = clock.now()): string {
  const name = nameOf(e.actorId);
  const why = reason.trim().slice(0, 300) || 'no reason given';
  if (days <= 0) {
    leave(e, why, at);
    return `${name} walked out of ${currentCompany()?.name}: ${why}`;
  }
  const until = momentOf(workdayFrom(addDays(dayAt(at), days)), 17);
  editFile(e.id, (f) => void (f.notice = { at, until, reason: why }));
  schedule('people.lastDay', { employeeId: e.id }, { at: until, key: `lastDay:${e.id}` });
  shockAll(-0.05, 12, `${name} has given notice`, e.id);
  return `${name}, ${e.title} at ${currentCompany()?.name}, gave notice: ${why}`;
}
export function stay(e: Employee): string {
  cancelTask(`lastDay:${e.id}`);
  editFile(e.id, (f) => void delete f.notice);
  shock(e.id, 0.12, 20, 'decided to stay');
  return `${nameOf(e.actorId)} took back the notice and stays at ${currentCompany()?.name}.`;
}
function leave(e: Employee, why: string, at: Ms): void {
  bus.emit('people.leaving', { employee: e, severanceCents: 0, at });
  closeFile(e, at);
  endEmployment(e.id, 'resigned', why);
  shockAll(-0.08, 18, `${nameOf(e.actorId)} left`, e.id);
}

/* ------------------------------------------------------- every day ------------------------------------------------ */

const nextMorning = (after: Ms): { at: Ms; day: string } => {
  const day = workdayFrom(addDays(dayAt(after), 1));
  return { at: momentOf(day, OPENS + 0.6), day: dayKey(day) };
};
export function planMorning(after: Ms = clock.now()): void {
  const { at, day } = nextMorning(after);
  schedule('people.day', { day }, { at, key: 'people:day' });
}

const TROUBLE = [
  'The two of them disagree about how the work should be done, and it has become personal.',
  'One of them presented work of the other as their own in front of others.',
  'One of them keeps rewriting what the other has finished.',
  'They want different things for the next weeks and both think the player agreed with them.'
];

function morning(day: string, at: Ms): void {
  const months = traction(at).runwayMonths;
  const team = activeEmployees();
  const stirred: { ids: Id[]; about: string }[] = [];
  if (!payroll.get().setup) nobodyPays(team, day, at);
  for (const e of team) {
    const file = fileOf(e.id) ?? openFile(e);
    const morale = refreshMood(e.id, at, months);
    const r = rng(`${e.id}:${day}`);
    const due = file.timeOff.find((t) => t.status === 'approved' && t.from <= day && t.to >= day);
    if (due && e.status === 'active') beginLeave(e.id, due, at);
    else if (e.status === 'active' && r.chance(0.013 + (morale < 0.35 ? 0.02 : 0)))
      askForLeave(
        e.id,
        {
          kind: 'sick',
          from: day,
          to: dayKey(
            addDays(
              parseDay(day)!,
              r.weighted([
                { weight: 6, item: 0 },
                { weight: 3, item: 1 },
                { weight: 1, item: 4 }
              ])
            )
          )
        },
        at
      );
    if (file.notice) continue;
    const tenure = (at - e.startsAt) / DAY;
    if (morale < 0.3 && r.chance(0.16))
      stirred.push({
        ids: [e.actorId],
        about: `Another bad day at ${currentCompany()?.name}. ${reasons(file, months)}`
      });
    else if (tenure > 60 && e.salaryCents < file.marketCents * 0.88 && !file.request && r.chance(0.05))
      stirred.push({
        ids: [e.actorId],
        about: `A recruiter wrote to them: people with their experience get about ${usd(file.marketCents)} a year. They earn ${usd(e.salaryCents)}.`
      });
    else if (tenure > 45 && r.chance(0.02))
      stirred.push({
        ids: [e.actorId],
        about: `They think about when to take time off, and how the last weeks at ${currentCompany()?.name} went.`
      });
  }
  const r = rng(`team:${day}`);
  if (team.length > 2 && r.chance(0.015 * Math.sqrt(team.length))) {
    const [a, b] = r.sample(team, 2);
    const what = r.pick(TROUBLE);
    for (const [one, other] of [
      [a, b],
      [b, a]
    ])
      shock(one.id, -0.13, 9, `trouble with ${nameOf(other.actorId)}`, at);
    stirred.push({
      ids: [a.actorId, b.actorId],
      about: `Trouble between ${nameOf(a.actorId)} and ${nameOf(b.actorId)} at work. ${what}`
    });
  }
  const agency = tryService('agency');
  for (const { ids, about } of stirred.slice(0, 3)) agency?.stir({ actorIds: ids, about, within: 8 * HOUR });
}
/** Hired without payroll: whoever has worked longer than one pay period starts to ask where the money is. */
function nobodyPays(team: Employee[], day: string, at: Ms): void {
  if (weekday(parseDay(day)!) !== 5) return;
  const waiting = team.filter((e) => at - e.startsAt > 15 * DAY);
  for (const e of waiting) shock(e.id, -0.2, 20, 'worked for weeks and was never paid', at);
  if (waiting.length)
    tryService('agency')?.stir({
      actorIds: waiting.slice(0, 5).map((e) => e.actorId),
      about: `${currentCompany()?.name} has no payroll. They have worked there for weeks and have not been paid once.`,
      within: 8 * HOUR
    });
}
const reasons = (file: StaffFile, months: number): string => {
  const why = file.mood.shocks.slice(-3).map(({ why: w }) => w);
  if (months < 3) why.push('everybody can see that the money is running out');
  return why.length ? `On their mind: ${why.join('; ')}.` : 'It has been going on for weeks.';
};

export const startStaff = (): Unsubscribe[] => {
  for (const e of activeEmployees()) if (!fileOf(e.id)) openFile(e);
  return [
    bus.on('employee.joined', onJoined),
    onTask('people.day', ({ day }, task) => {
      if (activeEmployees().length) morning(day, task.at);
      planMorning(task.at);
    }),
    onTask('people.backFromLeave', ({ employeeId }) => {
      if (employeeById(employeeId)?.status === 'on_leave')
        editEmployee(employeeId, (e) => void (e.status = 'active'));
    }),
    onTask('people.lastDay', ({ employeeId }, task) => {
      const e = employeeById(employeeId);
      const file = fileOf(employeeId);
      if (isEmployed(e) && file?.notice) leave(e, file.notice.reason, task.at);
    })
  ];
};

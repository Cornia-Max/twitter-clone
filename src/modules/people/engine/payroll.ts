import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { hash } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor, noteAbout } from '@/world/actors';
import { deliverEmail, greeting, notify } from '@/world/comms';
import { activeEmployees, companies, currentCompany } from '@/world/company';
import { record } from '@/world/journal';
import { charge, credit, money } from '@/world/money';
import { playerName } from '@/world/player';
import { plural } from '@/ui/format';
import { isInstalled } from '@/os/api';
import { inHomeTime } from '@/world/brief';
import { paycheck, sumLines } from './pay';
import { leaveHoursIn, openFile, shock } from './staff';
import { editFile, employeeById, fileOf, isEmployed, nameOf, payroll } from './state';
import {
  addDays,
  addWorkdays,
  dayAt,
  daysBetween,
  dayKey,
  dayText,
  holidayOn,
  isWorkday,
  momentOf,
  parseDay,
  sameDay,
  workdayUntil
} from './worktime';
import { usd } from './words';
import type { Employee } from '@/contracts/company';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { DeclineReason } from '@/contracts/money';
import type { HealthPlan, PayrollRow, PayrollRun, PayrollSetup } from './types';
import type { Day } from './worktime';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Four in the afternoon Pacific, two banking days before payday. Afterwards nobody is paid on time. */
    'people.payDeadline': { runId: Id };
    'people.payReminder': { runId: Id };
    'people.payday': { runId: Id };
    'people.gustoFee': { companyId: Id };
    'people.wageClaim': { runId: Id; round: number };
  }
}

export const HEALTH_PLANS: HealthPlan[] = [
  { id: 'bronze', name: 'Bronze HMO 6300', cents: 41_200, deductible: '$6,300' },
  { id: 'silver', name: 'Silver PPO 2250', cents: 57_800, deductible: '$2,250' },
  { id: 'gold', name: 'Gold PPO 500', cents: 74_600, deductible: '$500' }
];
export const PLANS = {
  simple: { name: 'Simple', baseCents: 4900, personCents: 600 },
  plus: { name: 'Plus', baseCents: 8000, personCents: 1200 }
} as const;

const PERIODS = 26;
const PACIFIC = 'America/Los_Angeles';
/** Per month to per paycheck. */
const each = (monthly: Cents): Cents => Math.round((monthly * 12) / PERIODS);

/* ------------------------------------------------------- calendar ------------------------------------------------- */

/** Payday number `n`. On a bank holiday the money arrives the working day before. */
export const paydayAt = (firstPayday: string, n: number): Day => addDays(parseDay(firstPayday)!, n * 14);
export const bankDay = (day: Day): Day => workdayUntil(day);
/** Paid a week after the two weeks have ended. */
export const periodOf = (payday: Day): { from: Day; to: Day } => ({
  from: addDays(payday, -20),
  to: addDays(payday, -7)
});
export const deadlineFor = (payday: Day): Ms => momentOf(addWorkdays(bankDay(payday), -2), 16, PACIFIC);

/** The first Friday that can still be reached with a full deadline. */
export function firstPaydays(now: Ms = clock.now(), count = 4): string[] {
  const out: string[] = [];
  for (let day = addDays(dayAt(now), 1), i = 0; out.length < count && i < 60; day = addDays(day, 1), i++)
    if (
      new Date(Date.UTC(day.year, day.month - 1, day.day)).getUTCDay() === 5 &&
      !holidayOn(day) &&
      deadlineFor(day) > now + 20 * HOUR
    )
      out.push(dayKey(day));
  return out;
}

const runNumber = (seed: string): string => String(10_000_000 + (hash(seed) % 89_999_999));

/* --------------------------------------------------------- setup -------------------------------------------------- */

export function setUpPayroll(input: {
  accountId: Id;
  plan: PayrollSetup['plan'];
  firstPayday: string;
}): { ok: true } | { ok: false; message: string } {
  const company = currentCompany();
  if (!company || company.status !== 'active')
    return { ok: false, message: 'Your company has to be registered and active.' };
  if (!company.ein && company.type !== 'Sole Proprietorship')
    return { ok: false, message: 'Payroll taxes need an EIN. Get one from the IRS first.' };
  const account = money.get().accounts[input.accountId];
  if (account?.status !== 'active' || account.owner !== 'business')
    return { ok: false, message: 'Connect a business checking account.' };
  const now = clock.now();
  const setup: PayrollSetup = {
    companyId: company.id,
    accountId: input.accountId,
    plan: input.plan,
    since: now,
    autopilot: false,
    firstPayday: input.firstPayday,
    health: null,
    retirement: null,
    feePaidTo: now
  };
  payroll.set((s) => void (s.setup = setup));
  for (const e of activeEmployees()) openFile(e);
  schedule('people.gustoFee', { companyId: company.id }, { in: 30 * DAY, key: 'gusto:fee' });
  openRun(input.firstPayday);
  record({
    text: `${playerName()} set up payroll for ${company.name} with Gusto.`,
    weight: 0.15,
    mine: true
  });
  return { ok: true };
}
export const changeSetup = (
  change: Partial<Pick<PayrollSetup, 'accountId' | 'autopilot' | 'health' | 'retirement' | 'plan'>>
): void => {
  const before = payroll.get().setup;
  if (!before) return;
  payroll.set((s) => void Object.assign(s.setup!, change));
  if ('health' in change && !!change.health !== !!before.health)
    for (const e of activeEmployees())
      shock(
        e.id,
        change.health ? 0.08 : -0.18,
        25,
        change.health ? 'health insurance' : 'the health insurance was cancelled'
      );
};

/* ---------------------------------------------------------- a run ------------------------------------------------- */

export const runById = (id: Id): PayrollRun | undefined => payroll.get().runs.find((r) => r.id === id);
const edit = (id: Id, recipe: (r: PayrollRun) => void): void =>
  payroll.set((s) => {
    const run = s.runs.find((r) => r.id === id);
    if (run) recipe(run);
  });

/** Pay of the same calendar year before this paycheck. */
export function yearToDate(
  employeeId: Id,
  payday: string,
  except?: Id
): { grossCents: Cents; netCents: Cents; taxCents: Cents } {
  let [grossCents, netCents, taxCents] = [0, 0, 0];
  for (const run of payroll.get().runs) {
    if (run.id === except || run.payday > payday || run.payday.slice(0, 4) !== payday.slice(0, 4)) continue;
    if (run.status === 'open' || run.status === 'missed' || run.status === 'failed') continue;
    const row = run.rows.find((r) => r.employeeId === employeeId);
    if (!row) continue;
    grossCents += row.grossCents;
    netCents += row.netCents;
    taxCents += sumLines(row.taxes);
  }
  return { grossCents, netCents, taxCents };
}

/** The sign-on bonus stands in a payroll that was missed and is still to be paid: it is not due a second time. */
const signingIsOwed = (employeeId: Id, run: { payday: string }): boolean =>
  payroll
    .get()
    .runs.some(
      (r) =>
        r.owedSince &&
        r.payday < run.payday &&
        r.rows.some((row) => row.employeeId === employeeId && row.bonusCents > 0)
    );

/** The part of a period somebody was employed, by working days. */
export function partOf(period: { from: Day; to: Day }, startsAt: Ms, endedAt?: Ms): number {
  let [all, here] = [0, 0];
  const start = dayKey(dayAt(startsAt));
  const end = endedAt ? dayKey(dayAt(endedAt)) : undefined;
  for (let day = period.from; dayKey(day) <= dayKey(period.to); day = addDays(day, 1)) {
    const w = new Date(Date.UTC(day.year, day.month - 1, day.day)).getUTCDay();
    if (w === 0 || w === 6) continue;
    all++;
    if (dayKey(day) >= start && (!end || dayKey(day) <= end)) here++;
  }
  return all ? here / all : 0;
}

export function rowFor(
  e: Employee,
  run: Pick<PayrollRun, 'id' | 'from' | 'to' | 'payday'>,
  extra: { bonusCents?: Cents; part?: number } = {}
): PayrollRow {
  const file = fileOf(e.id) ?? openFile(e);
  const { setup } = payroll.get();
  const [from, to] = [parseDay(run.from)!, parseDay(run.to)!];
  const part = extra.part ?? partOf({ from, to }, e.startsAt, e.endedAt);
  const bonusCents =
    (extra.bonusCents ?? 0) + (part > 0 && !signingIsOwed(e.id, run) ? (file.signingCents ?? 0) : 0);
  const grossCents = Math.round((e.salaryCents / PERIODS) * part) + bonusCents;
  const plan =
    part > 0 && !file.contractor && setup?.health
      ? HEALTH_PLANS.find(({ id }) => id === setup.health!.planId)
      : undefined;
  const company = plan ? Math.round(each(plan.cents) * setup!.health!.companyPart) : 0;
  const saved = setup?.retirement && !file.contractor ? Math.round(grossCents * file.saves) : 0;
  const match = setup?.retirement ? Math.round(Math.min(saved, grossCents * setup.retirement.match)) : 0;
  const check = file.contractor
    ? { taxes: [], deductions: [], netCents: grossCents, employerTaxes: [] }
    : paycheck({
        grossCents,
        yearToDateCents: yearToDate(e.id, run.payday, run.id).grossCents,
        state: file.state,
        preTaxCents: plan ? Math.min(grossCents, each(plan.cents) - company) : 0,
        retirementCents: saved
      });
  return {
    employeeId: e.id,
    name: nameOf(e.actorId),
    title: e.title,
    state: file.state,
    contractor: file.contractor,
    hours: Math.round(80 * part),
    leaveHours: leaveHoursIn(file, run.from, run.to),
    salaryCents: e.salaryCents,
    bonusCents,
    grossCents,
    taxes: check.taxes,
    deductions: check.deductions,
    netCents: check.netCents,
    employerTaxes: check.employerTaxes,
    benefits: [
      ...(company ? [{ label: `${plan!.name}, company part`, cents: company }] : []),
      ...(match ? [{ label: '401(k) match', cents: match }] : [])
    ]
  };
}

export interface RunTotals {
  grossCents: Cents;
  netCents: Cents;
  taxCents: Cents;
  employeeTaxCents: Cents;
  employerTaxCents: Cents;
  benefitCents: Cents;
  debitCents: Cents;
}
export function totalsOf(rows: PayrollRow[]): RunTotals {
  const total = (pick: (r: PayrollRow) => Cents): Cents => rows.reduce((sum, r) => sum + pick(r), 0);
  const grossCents = total((r) => r.grossCents);
  const netCents = total((r) => r.netCents);
  const employeeTaxCents = total((r) => sumLines(r.taxes));
  const employerTaxCents = total((r) => sumLines(r.employerTaxes));
  const benefitCents = total((r) => sumLines(r.benefits) + sumLines(r.deductions));
  return {
    grossCents,
    netCents,
    employeeTaxCents,
    employerTaxCents,
    taxCents: employeeTaxCents + employerTaxCents,
    benefitCents,
    debitCents: netCents + employeeTaxCents + employerTaxCents + benefitCents
  };
}

/** Everybody who worked in the period, as things stand now. Changes nothing. */
export function draftRows(run: PayrollRun, bonuses: Record<Id, Cents> = {}): PayrollRow[] {
  if (run.status !== 'open') return run.rows;
  const [from, to] = [parseDay(run.from)!, parseDay(run.to)!];
  return Object.values(companies.get().employees)
    .filter(
      (e) =>
        // Those who left were paid with their dismissal run.
        isEmployed(e) && partOf({ from, to }, e.startsAt, e.endedAt) > 0
    )
    .map((e) => rowFor(e, run, { bonusCents: bonuses[e.id] }));
}

function openRun(payday: string): PayrollRun {
  const day = parseDay(payday)!;
  const known = payroll.get().runs.find((r) => r.payday === payday && r.kind === 'regular');
  if (known) return known;
  const { from, to } = periodOf(day);
  const run: PayrollRun = {
    id: newId('pay'),
    companyId: currentCompany()?.id ?? '',
    kind: 'regular',
    from: dayKey(from),
    to: dayKey(to),
    payday,
    deadline: deadlineFor(day),
    status: 'open',
    rows: [],
    debitCents: 0,
    number: runNumber(payday)
  };
  payroll.set((s) => void s.runs.push(run));
  schedule('people.payDeadline', { runId: run.id }, { at: run.deadline, key: `deadline:${run.id}` });
  if (run.deadline - 26 * HOUR > clock.now())
    schedule(
      'people.payReminder',
      { runId: run.id },
      { at: run.deadline - 26 * HOUR, key: `remind:${run.id}` }
    );
  return run;
}

/** The run the player has to deal with next. */
export const nextRun = (runs = payroll.get().runs): PayrollRun | undefined =>
  runs.filter((r) => r.kind === 'regular' && r.status === 'open').sort((a, b) => a.deadline - b.deadline)[0];

const mailFromGusto = (subject: string, text: string, at: Ms, important = false): void =>
  void deliverEmail({
    from: { name: 'Gusto', email: 'no-reply@gusto.com' },
    subject,
    text: `${greeting()}\n\n${text}\n\nThe Gusto team`,
    brand: 'gusto',
    category: 'updates',
    important,
    at
  });

function alert(title: string, body: string, path: string, at: Ms): void {
  if (isInstalled('gusto')) notify({ appId: 'gusto', title, body, path, at, group: 'gusto' });
}

/** Takes the money and pays everybody two banking days later. */
export function submitRun(
  runId: Id,
  { bonuses = {}, at = clock.now() }: { bonuses?: Record<Id, Cents>; at?: Ms } = {}
): { ok: true } | { ok: false; message: string } {
  const run = runById(runId);
  const { setup } = payroll.get();
  if (!run || !setup) return { ok: false, message: 'This payroll no longer exists.' };
  if (run.status !== 'open' && run.status !== 'missed' && run.status !== 'failed')
    return { ok: false, message: 'This payroll has been submitted already.' };
  if (setup.suspended) return { ok: false, message: 'Pay the open balance first: payroll is suspended.' };
  const late = run.status !== 'open';
  const rows = late && run.rows.length ? run.rows : draftRows(run, bonuses);
  const totals = totalsOf(rows);
  if (rows.length) {
    const net = charge({
      source: { accountId: setup.accountId },
      amountCents: totals.netCents + totals.benefitCents,
      merchant: 'GUSTO',
      memo: `NET ${run.number}`,
      category: 'payroll',
      ref: `payroll:${run.id}`,
      at
    });
    if (!net.ok) {
      bounced(run, rows, totals.debitCents, at);
      return {
        ok: false,
        message: `Your bank declined the debit of ${usd(totals.debitCents)}. Nobody gets paid until it goes through.`
      };
    }
    const tax = charge({
      source: { accountId: setup.accountId },
      amountCents: totals.taxCents,
      merchant: 'GUSTO',
      memo: `TAX ${run.number}`,
      category: 'payroll',
      ref: `payroll:${run.id}`,
      at
    });
    if (!tax.ok && totals.taxCents > 0) {
      credit({
        accountId: setup.accountId,
        amountCents: totals.netCents + totals.benefitCents,
        merchant: 'GUSTO',
        memo: `RETURN ${run.number}`,
        category: 'payroll',
        ref: `payroll:${run.id}`,
        at
      });
      bounced(run, rows, totals.debitCents, at);
      return {
        ok: false,
        message: 'There was enough for the wages but not for the taxes, so the whole payroll was returned.'
      };
    }
  }
  for (const id of rows.map((r) => r.employeeId))
    if (fileOf(id)?.signingCents) editFile(id, (f) => void delete f.signingCents);
  cancelTask(`deadline:${run.id}`);
  cancelTask(`remind:${run.id}`);
  const lands =
    late || at > run.deadline
      ? momentOf(addWorkdays(dayAt(at), 2), 6)
      : momentOf(bankDay(parseDay(run.payday)!), 6);
  edit(run.id, (r) => {
    r.status = 'processing';
    r.rows = rows;
    r.debitCents = totals.debitCents;
    r.submittedAt = at;
    r.arrivesAt = lands;
  });
  schedule('people.payday', { runId: run.id }, { at: Math.max(lands, at), key: `payday:${run.id}` });
  if (run.kind === 'regular' && !late) planNext(run);
  return { ok: true };
}

const planNext = (run: PayrollRun): PayrollRun => openRun(dayKey(addDays(parseDay(run.payday)!, 14)));

/** The debit came back. */
function bounced(run: PayrollRun, rows: PayrollRow[], cents: Cents, at: Ms): void {
  edit(run.id, (r) => {
    r.rows = rows;
    r.debitCents = cents;
  });
  if (run.status === 'open' && at < run.deadline) return;
  fail(run.id, 'failed', at);
}

/** Payday will pass without pay. */
function fail(runId: Id, status: 'missed' | 'failed', at: Ms): void {
  const run = runById(runId);
  if (!run || run.owedSince) return;
  const rows = run.rows.length ? run.rows : draftRows(run);
  if (!rows.length) {
    edit(runId, (r) => void (r.status = 'missed'));
    return;
  }
  const payday = momentOf(bankDay(parseDay(run.payday)!), 9);
  edit(runId, (r) => {
    r.status = status;
    r.rows = rows;
    r.debitCents = totalsOf(rows).debitCents;
    r.owedSince = Math.max(payday, at);
  });
  mailFromGusto(
    `Action required: payroll for ${dayText(parseDay(run.payday)!)} was not run`,
    `${status === 'missed' ? 'The deadline has passed.' : 'Your bank returned the debit.'} ${plural(rows.length, 'person will', 'people will')} not be paid on ${dayText(parseDay(run.payday)!)}. Employers must pay wages on time; most states add penalties for every day. You can still run this payroll late: money arrives two banking days after you submit it.\n\nhttps://app.gusto.com/payrolls/${run.id}`,
    at,
    true
  );
  alert(
    'Payroll was missed',
    `${plural(rows.length, 'person', 'people')} will not be paid`,
    `/payrolls/${run.id}`,
    at
  );
  schedule(
    'people.wageClaim',
    { runId, round: 0 },
    { at: Math.max(payday, at) + 5 * HOUR, key: `wages:${runId}` }
  );
}

/** Nothing is on its way to people who should have it by now. */
export const isUnpaid = (r: PayrollRun): boolean => !!r.owedSince && r.status !== 'processing';

const owed = (r: PayrollRun): Cents => r.rows.reduce((sum, row) => sum + row.netCents, 0);
export function unpaidWages(): { cents: Cents; since?: Ms; people: number; arrivesAt?: Ms } {
  const runs = payroll.get().runs.filter((r) => r.owedSince);
  return {
    cents: runs.reduce((sum, r) => sum + owed(r), 0),
    since: runs.length ? Math.min(...runs.map((r) => r.owedSince!)) : undefined,
    // Only when none of it is still waiting to be sent.
    arrivesAt: runs.some(isUnpaid) ? undefined : runs.at(-1)?.arrivesAt,
    people: new Set(runs.flatMap((r) => r.rows.map(({ employeeId }) => employeeId))).size
  };
}

/** The latest paydays on which the money came on the day itself, without one that was late in between. */
export function onTimeInARow(): Day[] {
  const paid = payroll
    .get()
    .runs.filter(({ status, paidAt }) => status === 'paid' && paidAt)
    .map((run) => ({ due: parseDay(run.payday)!, came: dayAt(run.paidAt!) }));
  return paid.slice(paid.findLastIndex(({ due, came }) => !sameDay(due, came)) + 1).map(({ due }) => due);
}

/** What somebody finds when they look at their own account. */
export function payOf(employeeId: Id): string {
  const mine = payroll.get().runs.flatMap((run) => {
    const row = run.rows.find((r) => r.employeeId === employeeId);
    return row ? [{ run, cents: usd(row.netCents), due: dayText(parseDay(run.payday)!) }] : [];
  });
  const open = mine.filter(({ run }) => run.owedSince);
  const last = mine.findLast(({ run }) => run.status === 'paid' && run.paidAt);
  const row = Math.min(onTimeInARow().length, mine.filter(({ run }) => run.status === 'paid').length);
  return [
    last &&
      `The ${last.cents} due on ${last.due} is in their account since ${dayText(dayAt(last.run.paidAt!), { weekday: true })}, they have seen it there, and the stub with date and amount is in their own Gusto and mail.`,
    open.length > 0 &&
      `Not in their account yet: ${open.map(({ run, cents, due }) => `the ${cents} due on ${due}${run.arrivesAt && !isUnpaid(run) ? `, which Gusto says arrives on ${dayText(dayAt(run.arrivesAt), { weekday: true })}` : ''}`).join('; ')}.`,
    last &&
      !open.length &&
      `Nothing is owed to them${row > 1 ? `: ${row} paydays in a row on the day itself` : ''}.`
  ]
    .filter(Boolean)
    .join(' ');
}

/** What weighs on somebody whose pay did not come, until it does. */
export const NOT_PAID = 'payday came and the pay did not';

/** Days until they think about it again, as long as nothing has come. */
const PATIENCE = [3, 4, 5, 7, 10, 14];

/** Nobody works for free. What each of them does about it (`src/modules/law`, a notice, a word in the chat) is up to them. */
function unpaid(run: PayrollRun, round: number, at: Ms): void {
  const people = run.rows.flatMap((r) => {
    const e = companies.get().employees[r.employeeId];
    return e ? [{ e, r }] : [];
  });
  const company = currentCompany()?.name ?? 'The company';
  const period = `${dayText(parseDay(run.from)!)} to ${dayText(parseDay(run.to)!)}`;
  if (round === 0) {
    for (const { e, r } of people) {
      shock(e.id, -0.35, 30, NOT_PAID, at);
      noteAbout(e.actorId, `${company} did not pay my salary (${usd(r.netCents)}) on payday.`, -28);
    }
    record({
      text: `${company} did not pay its ${plural(people.length, 'employee')} on payday; ${usd(owed(run))} is owed.`,
      who: people.map(({ e }) => e.actorId),
      weight: 0.6,
      mine: true,
      at
    });
  }
  const days = Math.max(0, daysBetween(dayAt(run.owedSince!), dayAt(at)));
  for (const { e, r } of people.slice(0, 6))
    tryService('agency')?.stir({
      actorIds: [e.actorId],
      about: `${company} has not paid them ${usd(r.netCents)} for ${period}. It was due ${days ? `${plural(days, 'day')} ago` : 'today'}${people.length > 1 ? `, and ${plural(people.length - 1, 'colleague is', 'colleagues are')} waiting as well` : ''}. Rent and bills do not wait.${isEmployed(e) ? '' : ' They no longer work there.'}`,
      within: 10 * HOUR,
      pressing: true
    });
  const wait = PATIENCE[round];
  if (wait)
    schedule(
      'people.wageClaim',
      { runId: run.id, round: round + 1 },
      { at: at + wait * DAY, key: `wages:${run.id}` }
    );
}

function land(run: PayrollRun, at: Ms): void {
  const wasOwed = run.owedSince;
  edit(run.id, (r) => {
    r.status = 'paid';
    r.paidAt = at;
    delete r.owedSince;
  });
  cancelTask(`wages:${run.id}`);
  if (wasOwed) {
    record({
      text: `The late wages of ${dayText(parseDay(run.payday)!)} reached the accounts of the staff of ${currentCompany()?.name ?? 'the company'}: ${usd(owed(run))}.`,
      who: run.rows.flatMap(({ employeeId }) => employeeById(employeeId)?.actorId ?? []),
      weight: 0.4,
      at
    });
    for (const { employeeId, netCents } of run.rows) {
      shock(employeeId, 0.16, 20, 'the late salary has arrived in full, nothing is owed any more', at);
      const e = employeeById(employeeId);
      if (!e) continue;
      const arrived = `${usd(netCents)}, due on ${dayText(parseDay(run.payday)!)}, came on ${dayText(dayAt(at), { weekday: true })}`;
      noteAbout(e.actorId, `My late pay is in my account: ${arrived}.`, 6);
      tryService('agency')?.stir({
        pressing: true,
        actorIds: [e.actorId],
        about: `Their late pay is in their account now: ${arrived}. Nothing is owed to them any more.`,
        within: 6 * HOUR
      });
    }
  }
  if (run.rows.length)
    mailFromGusto(
      `Payday: ${plural(run.rows.length, 'person has', 'people have')} been paid`,
      `Your team has been paid for ${dayText(parseDay(run.from)!)} to ${dayText(parseDay(run.to)!)}.\n\nTotal payroll: ${usd(run.debitCents)}\nNet pay: ${usd(owed(run))}\n\nhttps://app.gusto.com/payrolls/${run.id}`,
      at
    );
}

/* ------------------------------------------------------ last paychecks -------------------------------------------- */

/** Final pay with everything open, on the last day. It is owed at once, so it does not wait for the next run. */
function finalPay({
  employee: e,
  severanceCents,
  at
}: {
  employee: Employee;
  severanceCents: Cents;
  at: Ms;
}): void {
  const { setup } = payroll.get();
  if (!setup) return;
  const today = dayAt(at);
  const paidTo = payroll
    .get()
    .runs.filter((r) => r.rows.some((row) => row.employeeId === e.id))
    .map((r) => r.to)
    .sort()
    .at(-1);
  const from = paidTo ? addDays(parseDay(paidTo)!, 1) : dayAt(e.startsAt);
  const days = workdaysIn(from, today);
  const run: PayrollRun = {
    id: newId('pay'),
    companyId: setup.companyId,
    kind: 'dismissal',
    from: dayKey(from),
    to: dayKey(today),
    payday: dayKey(isWorkday(today) ? today : bankDay(today)),
    deadline: at,
    status: 'open',
    rows: [],
    debitCents: 0,
    number: runNumber(`${e.id}:final`)
  };
  if (!days && !severanceCents) return;
  run.rows = [rowFor(e, run, { part: days / 10, bonusCents: severanceCents })];
  payroll.set((s) => void s.runs.push({ ...run, status: 'missed' }));
  const paid = submitRun(run.id, { at });
  if (!paid.ok) fail(run.id, 'failed', at);
}
function workdaysIn(from: Day, to: Day): number {
  let days = 0;
  for (let day = from; dayKey(day) <= dayKey(to); day = addDays(day, 1)) {
    const w = new Date(Date.UTC(day.year, day.month - 1, day.day)).getUTCDay();
    if (w !== 0 && w !== 6) days++;
  }
  return days;
}

/** A bonus outside of the regular payroll. */
export function payBonus(
  employeeId: Id,
  cents: Cents,
  why: string
): { ok: true } | { ok: false; message: string } {
  const e = companies.get().employees[employeeId];
  const { setup } = payroll.get();
  if (!setup || !isEmployed(e) || cents <= 0) return { ok: false, message: 'Set up payroll first.' };
  const at = clock.now();
  const today = dayKey(dayAt(at));
  const run: PayrollRun = {
    id: newId('pay'),
    companyId: setup.companyId,
    kind: 'offcycle',
    from: today,
    to: today,
    payday: dayKey(addWorkdays(dayAt(at), 2)),
    deadline: at,
    status: 'open',
    rows: [],
    debitCents: 0,
    number: runNumber(`${employeeId}:${at}`)
  };
  const row = rowFor(e, run, { part: 0, bonusCents: cents });
  payroll.set((s) => void s.runs.push({ ...run, rows: [row], status: 'missed' }));
  const paid = submitRun(run.id);
  if (!paid.ok) {
    payroll.set((s) => void (s.runs = s.runs.filter((r) => r.id !== run.id)));
    return paid;
  }
  const months = cents / (e.salaryCents / 12);
  shock(employeeId, Math.min(0.24, 0.05 + months * 0.12), 18, `a bonus of ${usd(cents)}`);
  noteAbout(
    e.actorId,
    `I got a bonus of ${usd(cents)}${why.trim() ? `: "${why.trim().slice(0, 160)}"` : ''}.`,
    Math.min(12, 3 + months * 8)
  );
  return { ok: true };
}

/** The bank's own words are about cards; payroll is a debit from an account. */
const refusal = ({ reason, message }: { reason: DeclineReason; message: string }): string =>
  reason === 'insufficient_funds' ? 'There is not enough money in the account.' : message;

export function payContractor(
  id: Id,
  cents: Cents,
  memo: string
): { ok: true } | { ok: false; message: string } {
  const { setup, contractors } = payroll.get();
  const contractor = contractors.find((c) => c.id === id);
  if (!setup || !contractor) return { ok: false, message: 'Set up payroll first.' };
  const paid = charge({
    source: { accountId: setup.accountId },
    amountCents: cents,
    merchant: 'GUSTO',
    memo: `CONTRACTOR ${contractor.name.toUpperCase()}`,
    category: 'payroll',
    ref: `contractor:${id}`
  });
  if (!paid.ok) return { ok: false, message: refusal(paid) };
  const at = clock.now();
  payroll.set((s) => void s.contractors.find((c) => c.id === id)!.payments.push({ at, cents, memo }));
  const actor = contractor.actorId ? getActor(contractor.actorId) : undefined;
  if (actor) {
    noteAbout(actor.id, `${playerName()} paid me ${usd(cents)}${memo ? ` for ${memo}` : ''}.`, 5);
    tryService('agency')?.stir({
      actorIds: [actor.id],
      about: `${playerName()} paid them ${usd(cents)}${memo ? ` for ${memo}` : ''}.`,
      within: DAY
    });
  }
  return { ok: true };
}

/** After a bounced debit for Gusto's own fee, or when the player pays what is open. */
export function settleSuspension(): { ok: true } | { ok: false; message: string } {
  const { setup } = payroll.get();
  if (!setup?.suspended) return { ok: true };
  const paid = charge({
    source: { accountId: setup.accountId },
    amountCents: setup.suspended.owedCents,
    merchant: 'GUSTO',
    memo: 'FEE',
    category: 'software'
  });
  if (!paid.ok) return { ok: false, message: refusal(paid) };
  payroll.set((s) => void delete s.setup!.suspended);
  return { ok: true };
}

export const startPayroll = (): Unsubscribe[] => [
  bus.on('people.leaving', finalPay),
  bus.on('company.changed', ({ company, event }) => {
    if (event === 'dissolved' && payroll.get().setup?.companyId === company.id) {
      cancelTask('gusto:fee');
      for (const r of payroll.get().runs) if (r.status === 'open') cancelTask(`deadline:${r.id}`);
      payroll.set((s) => {
        s.setup = null;
        s.runs = s.runs.filter((r) => r.status !== 'open');
      });
    }
  }),
  onTask('people.payReminder', ({ runId }, task) => {
    const run = runById(runId);
    if (run?.status !== 'open' || payroll.get().setup?.autopilot) return;
    const rows = draftRows(run);
    if (!rows.length) return;
    mailFromGusto(
      `Reminder: run payroll by ${inHomeTime(run.deadline, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}`,
      `Your payroll for ${dayText(parseDay(run.from)!)} to ${dayText(parseDay(run.to)!)} is due tomorrow so that ${plural(rows.length, 'person is', 'people are')} paid on ${dayText(parseDay(run.payday)!, { weekday: true })}. It comes to about ${usd(totalsOf(rows).debitCents)}.\n\nhttps://app.gusto.com/payrolls/${run.id}`,
      task.at,
      true
    );
    alert(
      'Payroll is due tomorrow',
      `Payday ${dayText(parseDay(run.payday)!, { weekday: true })}`,
      `/payrolls/${run.id}`,
      task.at
    );
  }),
  onTask('people.payDeadline', ({ runId }, task) => {
    const run = runById(runId);
    const { setup } = payroll.get();
    if (run?.status !== 'open' || !setup) return;
    // The next one is on the calendar whatever becomes of this one, also after weeks away.
    planNext(run);
    if (!draftRows(run).length) {
      payroll.set((s) => void (s.runs = s.runs.filter((r) => r.id !== runId)));
      return;
    }
    if (!setup.autopilot) return fail(runId, 'missed', task.at);
    const done = submitRun(runId, { at: task.at });
    if (done.ok)
      mailFromGusto(
        'AutoPilot ran your payroll',
        `We submitted payroll for ${dayText(parseDay(run.from)!)} to ${dayText(parseDay(run.to)!)}. ${usd(runById(runId)?.debitCents ?? 0)} will leave your account.\n\nhttps://app.gusto.com/payrolls/${run.id}`,
        task.at
      );
    else fail(runId, 'failed', task.at);
  }),
  onTask('people.payday', ({ runId }, task) => {
    const run = runById(runId);
    if (run?.status === 'processing') land(run, task.at);
  }),
  onTask('people.wageClaim', ({ runId, round }, task) => {
    const run = runById(runId);
    if (run?.owedSince && run.status !== 'processing') unpaid(run, round, task.at);
  }),
  onTask('people.gustoFee', ({ companyId }, task) => {
    const { setup } = payroll.get();
    if (setup?.companyId !== companyId) return;
    const people = activeEmployees().length;
    const cents = PLANS[setup.plan].baseCents + PLANS[setup.plan].personCents * people;
    const paid = charge({
      source: { accountId: setup.accountId },
      amountCents: cents,
      merchant: 'GUSTO',
      memo: 'FEE',
      category: 'software',
      at: task.at
    });
    payroll.set((s) => {
      if (paid.ok) s.setup!.feePaidTo = task.at;
      else
        s.setup!.suspended = {
          at: task.at,
          reason: 'Your subscription payment was declined',
          owedCents: cents + (s.setup!.suspended?.owedCents ?? 0)
        };
    });
    if (!paid.ok)
      mailFromGusto(
        'Your Gusto account is suspended',
        `Your bank declined ${usd(cents)} for your subscription. You cannot run payroll until it is paid.\n\nhttps://app.gusto.com/settings`,
        task.at,
        true
      );
    schedule('people.gustoFee', { companyId }, { at: task.at + 30 * DAY, key: 'gusto:fee' });
  })
];

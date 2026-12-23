import { DAY } from '@/kernel/clock';
import { companies } from '@/world/company';
import { charge, money } from '@/world/money';
import { formOf, isAmerican, sheetFor } from './index';
import { centsOf, unitsOf } from './money';
import { abroad, recordOf } from './state';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { Company } from '@/contracts/company';
import type { PaySource, TxnCategory } from '@/contracts/money';
import type { DutySheet, Sheet } from './types';

/** What a company owes its country, worked out from the day it was founded. Nothing of it is kept but what was done. */

export interface Duty {
  id: string;
  companyId: Id;
  sheet: DutySheet;
  /** 'for 2027', or the year of the company. */
  period: string;
  dueAt: Ms;
  /** The company is asked for it from here on. */
  opensAt: Ms;
  /** In the money of the country. */
  units: { fee: number; tax: number; late: number };
  cents: Cents;
}

const OPENS = 45 * DAY;
const MONTH = 30.44 * DAY;
const utc = (year: number, month: number, day: number): Ms => Date.UTC(year, month, day, 12);

/** 'a+7m26d' counted from a day. */
function plus(from: Ms, rule: string): Ms {
  const [, months, days] = /\+(?:(\d+)m)?(?:(\d+)d)?/.exec(rule) ?? [];
  const at = new Date(from);
  const end =
    at.getUTCDate() === new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0)).getUTCDate();
  const month = at.getUTCMonth() + Number(months ?? 0);
  const last = new Date(Date.UTC(at.getUTCFullYear(), month + 1, 0)).getUTCDate();
  // Months after the last day of a year end on the last day of a month again.
  return (
    utc(at.getUTCFullYear(), month, end ? last : Math.min(at.getUTCDate(), last)) + Number(days ?? 0) * DAY
  );
}

const INCOME: TxnCategory[] = ['income', 'sales', 'payout', 'interest'];
const COSTS: TxnCategory[] = [
  'compute',
  'hosting',
  'domains',
  'payroll',
  'software',
  'fees',
  'legal',
  'marketing',
  'hardware',
  'utilities',
  'interest'
];
const accountsOf = (company: Company): Set<Id> =>
  new Set(
    Object.values(money.get().accounts)
      .filter(({ owner, holder }) => owner === 'business' && holder === company.legalName)
      .map(({ id }) => id)
  );
/** What came in for work and what went out for it, from the accounts of the company itself. */
export function yearOf(company: Company, from: Ms, to: Ms): { sales: Cents; profit: Cents } {
  const ids = accountsOf(company);
  let sales = 0;
  let costs = 0;
  for (const { accountId, at, amountCents, category, status } of money.get().txns) {
    if (!ids.has(accountId) || at < from || at >= to || status === 'declined') continue;
    if (amountCents > 0 && INCOME.includes(category)) sales += amountCents;
    if (amountCents < 0 && COSTS.includes(category)) costs -= amountCents;
  }
  return { sales, profit: Math.max(0, sales - costs) };
}

const lateUnits = ({ late, personal }: DutySheet, dueAt: Ms, now: Ms): number => {
  if (now <= dueAt) return 0;
  const sum = (late.flat ?? 0) + (late.perMonth ?? 0) * Math.ceil((now - dueAt) / MONTH);
  const own = personal && now > dueAt + personal.months * MONTH ? personal.units : 0;
  return Math.min(sum, late.most ?? Infinity) + own;
};

/** One kind of duty in every year from the founding until a day. */
function* dates(
  sheet: DutySheet,
  founded: Ms,
  until: Ms
): Generator<{ key: string; dueAt: Ms; year?: number }> {
  const start = new Date(founded);
  if (sheet.due.startsWith('a')) {
    for (let n = sheet.first ?? 1; ; n += sheet.every ?? 1) {
      const base = utc(start.getUTCFullYear() + n, start.getUTCMonth(), start.getUTCDate());
      const dueAt = plus(base, sheet.due);
      if (dueAt > until) return;
      yield { key: `a${n}`, dueAt };
    }
  }
  const first = start.getUTCFullYear();
  for (let year = first; ; year++) {
    const end = utc(year, 11, 31);
    const [month, day] = sheet.due.split('-').map(Number);
    const dueAt = sheet.due.startsWith('y') ? plus(end, sheet.due) : utc(year + 1, month - 1, day);
    if (dueAt > until) return;
    // A company of the last days of December counts them with the year after.
    if (year > first || end - founded > 31 * DAY) yield { key: `y${year}`, dueAt, year };
  }
}

const pays = (company: Company, country: Sheet, { id }: DutySheet): boolean =>
  // Tax returns of an American corporation are filed in the tax pages of the bank app, as before.
  id !== 'tax' || !isAmerican(company) || formOf(country, company.form).type === 'LLC';

function dutyAt(
  company: Company,
  country: Sheet,
  sheet: DutySheet,
  one: { key: string; dueAt: Ms; year?: number },
  now: Ms
): Duty {
  const profit =
    sheet.id === 'tax' && one.year !== undefined && !(isAmerican(company) && company.type === 'LLC')
      ? yearOf(company, utc(one.year, 0, 1) - DAY / 2, utc(one.year + 1, 0, 1) - DAY / 2).profit
      : 0;
  const units = {
    fee: sheet.fee ?? 0,
    tax: Math.round(unitsOf(profit, country.currency) * country.profit.rate),
    late: lateUnits(sheet, one.dueAt, now)
  };
  return {
    id: `${company.id}:${sheet.id}:${one.key}`,
    companyId: company.id,
    sheet,
    period: one.year ? String(one.year) : String(new Date(one.dueAt).getUTCFullYear()),
    dueAt: one.dueAt,
    opensAt: one.dueAt - OPENS,
    units,
    cents: centsOf(units.fee + units.tax + units.late, country.currency)
  };
}

/** Everything that is open on a day, and of each kind the next one that will come. Oldest first. */
export function dutiesOf(company: Company, now: Ms): Duty[] {
  const country = sheetFor(company);
  const record = recordOf(company.id);
  if (!country || !record || !company.incorporatedAt || company.status === 'dissolved') return [];
  return country.duties
    .filter((sheet) => pays(company, country, sheet))
    .flatMap((sheet) => {
      const left = [...dates(sheet, company.incorporatedAt!, now + 1200 * DAY)].filter(
        ({ key }) => !record.done[`${company.id}:${sheet.id}:${key}`]
      );
      const next = left.findIndex(({ dueAt }) => dueAt > now);
      return left
        .slice(0, next < 0 ? undefined : next + 1)
        .map((one) => dutyAt(company, country, sheet, one, now));
    })
    .sort((a, b) => a.dueAt - b.dueAt);
}
export const asked = (duty: Duty, now: Ms): boolean => now >= duty.opensAt;

/** Pays and files it, with whatever has been added since it was due. */
export function doDuty(
  dutyId: string,
  source: PaySource | null,
  now: Ms
): { ok: true } | { ok: false; message: string } {
  const company = companies.get().items[dutyId.split(':')[0]];
  const duty = company && dutiesOf(company, now).find(({ id }) => id === dutyId);
  const country = company && sheetFor(company);
  if (!duty || !country) return { ok: false, message: 'This is not open any more.' };
  if (duty.cents > 0) {
    if (!source) return { ok: false, message: 'Choose how to pay.' };
    const paid = charge({
      source,
      amountCents: duty.cents,
      merchant: (duty.sheet.id === 'tax' ? country.taxOffice : country.register).toUpperCase().slice(0, 30),
      memo: `${duty.sheet.title} ${duty.period}, ${company.legalName}`,
      category: duty.sheet.id === 'tax' ? 'taxes' : 'legal',
      ref: `abroad:${duty.id}`
    });
    if (!paid.ok) return { ok: false, message: paid.message };
  }
  abroad.set((s) => void (s.records[company.id].done[duty.id] = { at: now, cents: duty.cents }));
  return { ok: true };
}

/** The letters about one duty, and when each of them is written. */
export type Stage = 'coming' | 'late' | 'again' | 'last' | 'ended';
export function stagesOf({ sheet, dueAt }: Duty): { stage: Stage; at: Ms }[] {
  const end = sheet.ends === undefined ? undefined : dueAt + sheet.ends * MONTH;
  return [
    { stage: 'coming' as const, at: dueAt - 30 * DAY },
    { stage: 'late' as const, at: dueAt + 7 * DAY },
    ...(end === undefined || end > dueAt + 100 * DAY
      ? [{ stage: 'again' as const, at: dueAt + 60 * DAY }]
      : []),
    ...(end === undefined
      ? sheet.personal
        ? [{ stage: 'last' as const, at: dueAt + sheet.personal.months * MONTH }]
        : []
      : [
          { stage: 'last' as const, at: end - 21 * DAY },
          { stage: 'ended' as const, at: end }
        ])
  ];
}

import { clock, DAY } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { isAmerican } from '@/world/companies';
import { deliverEmail } from '@/world/comms';
import { currentCompany } from '@/world/company';
import { record } from '@/world/journal';
import { charge, money, usd } from '@/world/money';
import { getPlayer, playerName } from '@/world/player';
import { fundingAccounts, give, take } from './accounts';
import { addBankingDays, dayOf, eastern, isBankingDay } from './calendar';
import { isStayed } from './bankruptcy/state';
import { earliest } from './clockwork';
import { longDate } from './notice';
import { bank } from './state';
import { corporateTax, latePenalty, lossUsed, personalTax } from './tax-math';
import type { Due } from './clockwork';
import type { Cents, Ms } from '@/contracts/common';
import type { ChargeResult, TxnCategory } from '@/contracts/money';
import type { TaxEntity, TaxPayment, TaxReturn } from './types';
import type { TaxResult } from './tax-math';

const REVENUE: TxnCategory[] = ['income', 'sales', 'payout', 'interest'];
const DEDUCTIBLE: TxnCategory[] = [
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

const isCorporation = (): boolean => {
  const company = currentCompany();
  // A company of another country files at home, see src/world/companies.
  if (!company || !isAmerican(company)) return false;
  const { type } = company;
  return type === 'C Corporation' || type === 'Public Benefit Corporation';
};

/** Who has to file in the United States: people who live there, and corporations registered there. */
export function taxEntities(): TaxEntity[] {
  const list: TaxEntity[] = [];
  if (getPlayer()?.home.countryCode === 'US') list.push('person');
  if (isCorporation()) list.push('corporation');
  return list;
}
export const entityName = (entity: TaxEntity): string =>
  entity === 'corporation' ? (currentCompany()?.legalName ?? '') : playerName();

export interface TaxBooks {
  incomeCents: Cents;
  deductionsCents: Cents;
}
/** What came in and went out for work, from the accounts themselves. Seed money, loans, gifts to campaigns and transfers are no income. */
export function taxBooks(entity: TaxEntity, from: Ms, to: Ms): TaxBooks {
  const { accounts, txns } = money.get();
  let incomeCents = 0;
  let deductionsCents = 0;
  const separate = isCorporation();
  for (const t of txns) {
    if (t.at < from || t.at >= to || t.status === 'declined') continue;
    const account = accounts[t.accountId];
    if (!account || (separate && (account.owner === 'business') !== (entity === 'corporation'))) continue;
    if (t.amountCents > 0 && REVENUE.includes(t.category)) incomeCents += t.amountCents;
    else if (t.category === 'refund') {
      // Money given back to customers lowers the income, money got back from a shop lowers the costs.
      if (t.amountCents < 0) incomeCents += t.amountCents;
      else deductionsCents -= t.amountCents;
    } else if (t.amountCents < 0 && DEDUCTIBLE.includes(t.category)) deductionsCents -= t.amountCents;
  }
  return { incomeCents: Math.max(0, incomeCents), deductionsCents: Math.max(0, deductionsCents) };
}

export const yearStart = (year: number): Ms => eastern(year, 0, 1);
/** Fifteenth of the month, or the next banking day. */
const due = (year: number, month: number): Ms => {
  const at = eastern(year, month, 15, 12);
  return isBankingDay(at) ? eastern(year, month, 15, 23, 59) : addBankingDays(at, 0, 23) + 59 * 60_000;
};
export const returnDue = (year: number): Ms => due(year + 1, 3);

export interface Quarter {
  number: 1 | 2 | 3 | 4;
  from: Ms;
  to: Ms;
  dueAt: Ms;
}
/** The IRS's uneven quarters. */
export function quarters(year: number, entity: TaxEntity): Quarter[] {
  const cuts = [0, 3, 5, 8, 12];
  const dues =
    entity === 'person'
      ? [due(year, 3), due(year, 5), due(year, 8), due(year + 1, 0)]
      : [due(year, 3), due(year, 5), due(year, 8), due(year, 11)];
  return dues.map((dueAt, i) => ({
    number: (i + 1) as Quarter['number'],
    from: eastern(year, cuts[i], 1),
    to: eastern(year, cuts[i + 1], 1),
    dueAt
  }));
}

export function computeTax(entity: TaxEntity, books: TaxBooks, carried: Cents = 0): TaxResult {
  const profit = books.incomeCents - books.deductionsCents;
  return entity === 'corporation' ? corporateTax(profit, carried) : personalTax(profit);
}

export const paidFor = (entity: TaxEntity, year: number): Cents =>
  bank
    .get()
    .taxPayments.filter((p) => p.entity === entity && p.year === year)
    .reduce((s, p) => s + p.amountCents, 0);
export const returnOf = (entity: TaxEntity, year: number): TaxReturn | undefined =>
  bank.get().taxReturns.find((r) => r.entity === entity && r.year === year);

/** What a corporation lost in the years before and has not set against a profit yet. */
function lossesBefore(entity: TaxEntity, year: number): Cents {
  if (entity !== 'corporation') return 0;
  const first = Math.min(year, ...bank.get().taxReturns.map((r) => r.year), dayOf(firstTxnAt()).year);
  let carried = 0;
  for (let y = first; y < year; y++) {
    const books = returnOf(entity, y) ?? taxBooks(entity, yearStart(y), yearStart(y + 1));
    const profit = books.incomeCents - books.deductionsCents;
    carried = profit < 0 ? carried - profit : carried - lossUsed(carried, profit);
  }
  return carried;
}
const firstTxnAt = (): Ms => money.get().txns.reduce((at, t) => Math.min(at, t.at), clock.now());

export interface TaxPosition {
  entity: TaxEntity;
  year: number;
  books: TaxBooks;
  result: TaxResult;
  paidCents: Cents;
  filed?: TaxReturn;
  penaltyCents: Cents;
  owedCents: Cents;
  dueAt: Ms;
}
export function taxPosition(entity: TaxEntity, year: number, now: Ms = clock.now()): TaxPosition {
  const books = taxBooks(entity, yearStart(year), Math.min(now + 1, yearStart(year + 1)));
  const result = computeTax(entity, books, lossesBefore(entity, year));
  const filed = returnOf(entity, year);
  const paidCents = paidFor(entity, year);
  const penaltyCents = bank.get().taxYears[`${entity}:${year}`]?.penaltyCents ?? 0;
  return {
    entity,
    year,
    books,
    result,
    paidCents,
    filed,
    penaltyCents,
    owedCents: Math.max(0, (filed?.taxCents ?? result.totalCents) + penaltyCents - paidCents),
    dueAt: returnDue(year)
  };
}

/** The part of this year's tax that belongs to the quarters so far, less what was paid. */
export function estimateDue(
  entity: TaxEntity,
  year: number,
  now: Ms = clock.now()
): { quarter: Quarter; cents: Cents } | null {
  const all = quarters(year, entity);
  const quarter = all.find((q) => q.dueAt >= now);
  if (!quarter) return null;
  const share = quarter.number / 4;
  const carried = lossesBefore(entity, year);
  const elapsed = Math.max(
    0.05,
    (Math.min(now, quarter.to) - yearStart(year)) / (yearStart(year + 1) - yearStart(year))
  );
  // Annualised: what the year comes to if it goes on like this.
  const books = taxBooks(entity, yearStart(year), Math.min(now, quarter.to));
  const whole =
    now >= yearStart(year + 1)
      ? computeTax(entity, books, carried)
      : computeTax(
          entity,
          { incomeCents: books.incomeCents / elapsed, deductionsCents: books.deductionsCents / elapsed },
          carried
        );
  return { quarter, cents: Math.max(0, Math.round(whole.totalCents * share) - paidFor(entity, year)) };
}

export function fileReturn(entity: TaxEntity, year: number): TaxReturn | null {
  if (returnOf(entity, year) || clock.now() < yearStart(year + 1)) return null;
  const { books, result } = taxPosition(entity, year);
  const filing: TaxReturn = {
    id: newId('ret'),
    entity,
    year,
    filedAt: clock.now(),
    incomeCents: books.incomeCents,
    deductionsCents: books.deductionsCents,
    taxCents: result.totalCents
  };
  bank.set((s) => void s.taxReturns.unshift(filing));
  const paid = paidFor(entity, year);
  letter(
    `Your ${year} return was accepted`,
    `We accepted the ${year} ${entity === 'corporation' ? 'Form 1120' : 'Form 1040'} of ${entityName(entity).replace(/\.$/, '')}.\n\nTotal tax: ${usd(filing.taxCents)}\nPayments: ${usd(paid)}\n${paid > filing.taxCents ? `Refund: ${usd(paid - filing.taxCents)}, by direct deposit within 21 days` : `Amount you owe: ${usd(filing.taxCents - paid)}`}`,
    filing.filedAt
  );
  record({
    text: `${playerName()} filed the ${year} tax return of ${entityName(entity)}: ${usd(filing.taxCents)} tax on ${usd(result.profitCents)} profit.`,
    weight: 0.2
  });
  return filing;
}

/** An overpayment comes back three weeks after filing. */
function refundDue(): Due | null {
  return earliest(
    bank.get().taxReturns.map((r) => {
      const over =
        paidFor(r.entity, r.year) -
        r.taxCents -
        (bank.get().taxYears[`${r.entity}:${r.year}`]?.penaltyCents ?? 0);
      if (over < 100) return null;
      const at = addBankingDays(r.filedAt + 18 * DAY, 0, 6);
      return {
        at,
        run: () => {
          const to =
            fundingAccounts().find((a) => (a.owner === 'business') === (r.entity === 'corporation')) ??
            fundingAccounts()[0];
          bank.set((s) => {
            s.taxPayments.unshift({
              id: newId('tax'),
              at,
              entity: r.entity,
              year: r.year,
              kind: 'balance',
              amountCents: -over,
              confirmation: 'REFUND'
            });
          });
          if (to)
            give(to.id, {
              amountCents: over,
              merchant: 'IRS TREAS 310 TAX REF',
              category: 'taxes',
              ref: `tax:${r.entity}:${r.year}`,
              at
            });
        }
      };
    })
  );
}

/** Direct Pay takes money from a bank account only; a payment is confirmed with a 15-digit EFT number. */
export function payTax(input: {
  entity: TaxEntity;
  year: number;
  kind: TaxPayment['kind'];
  amountCents: Cents;
  accountId: string;
}): { ok: true; payment: TaxPayment } | Extract<ChargeResult, { ok: false }> {
  const paid = charge({
    source: { accountId: input.accountId },
    amountCents: input.amountCents,
    merchant: 'IRS USATAXPYMT',
    memo: `${input.entity === 'corporation' ? '1120' : input.kind === 'estimated' ? '1040ES' : '1040'} ${input.year}`,
    category: 'taxes',
    ref: `tax:${input.entity}:${input.year}`
  });
  if (!paid.ok) return paid;
  const id = newId('tax');
  const r = rng(id);
  const payment: TaxPayment = {
    id,
    at: paid.txn.at,
    entity: input.entity,
    year: input.year,
    kind: input.kind,
    amountCents: input.amountCents,
    confirmation: `2${Array.from({ length: 14 }, () => r.int(0, 9)).join('')}`
  };
  bank.set((s) => void s.taxPayments.unshift(payment));
  deliverEmail({
    from: { name: 'IRS Direct Pay', email: 'DirectPay@IRS.gov' },
    brand: 'irs',
    subject: 'Thank you for using IRS Direct Pay',
    text: `Your payment was submitted.\n\nPayment amount: ${usd(input.amountCents)}\nPayment date: ${longDate(payment.at)}\nTax form: ${input.entity === 'corporation' ? '1120' : '1040 series'}\nTax period: ${input.year}\nConfirmation number: ${payment.confirmation}`,
    category: 'updates'
  });
  return { ok: true, payment };
}

function letter(subject: string, text: string, at: Ms): void {
  deliverEmail({
    from: { name: 'Internal Revenue Service', email: 'noreply@irs.gov' },
    brand: 'irs',
    subject,
    text: `${text}\n\nPay or see what you owe at https://directpay.irs.gov`,
    category: 'primary',
    important: true,
    at
  });
}

/** Notices in the order the IRS sends them, in days after the due date. */
const NOTICES: { days: number; run: (p: TaxPosition, at: Ms) => void }[] = [
  {
    days: 45,
    run: (p, at) =>
      p.filed
        ? letter(
            `Notice CP14: you owe ${usd(p.owedCents)}`,
            `${entityName(p.entity)}\nTax year ${p.year}\n\nOur records show you have unpaid taxes. The amount includes penalties for paying late. Pay ${usd(p.owedCents)} by ${longDate(at + 21 * DAY)} to avoid more.`,
            at
          )
        : letter(
            `Notice CP59: we did not receive your ${p.year} return`,
            `${entityName(p.entity)}\n\nWe have no record of your ${p.entity === 'corporation' ? 'Form 1120' : 'Form 1040'} for ${p.year}. File it now. For every month it is late we add 5% of the tax that is still due.`,
            at
          )
  },
  {
    days: 90,
    run: (p, at) =>
      letter(
        `Notice CP504: we intend to levy your property`,
        `${entityName(p.entity)}\nTax year ${p.year}\n\nThis is a final reminder. You still owe ${usd(p.owedCents)}. If we do not receive the full amount by ${longDate(at + 30 * DAY)}, we can seize money in your bank accounts.`,
        at
      )
  },
  {
    days: 135,
    run: (p, at) => {
      if (isStayed(p.entity === 'corporation' ? 'company' : 'person')) return;
      let left = p.owedCents;
      for (const account of fundingAccounts()) {
        if ((account.owner === 'business') !== (p.entity === 'corporation') && isCorporation()) continue;
        const taken = Math.min(left, Math.max(0, account.balanceCents));
        if (taken <= 0) continue;
        take(account.id, {
          amountCents: taken,
          merchant: 'IRS LEVY',
          memo: `Tax year ${p.year}`,
          category: 'taxes',
          ref: `tax:${p.entity}:${p.year}`,
          at
        });
        left -= taken;
      }
      const taken = p.owedCents - left;
      if (taken > 0)
        bank.set((s) => {
          s.taxPayments.unshift({
            id: newId('tax'),
            at,
            entity: p.entity,
            year: p.year,
            kind: 'penalty',
            amountCents: taken,
            confirmation: 'LEVY'
          });
        });
      letter(
        `Notice of levy`,
        `${entityName(p.entity)}\nTax year ${p.year}\n\nBecause you did not pay, your bank had to hand over ${usd(taken)} from your accounts.${left > 0 ? ` You still owe ${usd(left)}.` : ''}`,
        at
      );
      record({
        text: `The IRS levied ${usd(taken)} from the bank accounts of ${entityName(p.entity)} for unpaid ${p.year} taxes.`,
        weight: 0.6,
        at
      });
    }
  }
];

/** The first year the player can owe anything for is the one in which they arrived. */
const firstYear = (): number => dayOf(getPlayer()?.createdAt ?? clock.now()).year;

export function taxPart(): Due | null {
  const first = firstYear();
  const thisYear = dayOf(clock.now()).year;
  const candidates: (Due | null)[] = [refundDue()];
  for (const entity of taxEntities())
    for (let year = first; year < thisYear; year++) {
      const key = `${entity}:${year}`;
      const step = bank.get().taxYears[key]?.step ?? 0;
      if (step >= NOTICES.length) continue;
      const at = returnDue(year) + NOTICES[step].days * DAY;
      candidates.push({
        at,
        run: () => {
          const before = taxPosition(entity, year, at);
          const unpaid = Math.max(0, before.result.totalCents - before.paidCents);
          const months = Math.ceil(NOTICES[step].days / 30);
          const penaltyCents =
            before.owedCents > 5_000
              ? latePenalty(
                  unpaid,
                  before.filed
                    ? Math.max(0, Math.ceil((before.filed.filedAt - before.dueAt) / (30 * DAY)))
                    : months,
                  months
                )
              : before.penaltyCents;
          bank.set((s) => void (s.taxYears[key] = { step: step + 1, penaltyCents }));
          const position = taxPosition(entity, year, at);
          if (position.owedCents > 5_000) NOTICES[step].run(position, at);
        }
      });
    }
  return earliest(candidates);
}

/** Puts the dates of the coming twelve months into the calendar, once somebody actually earns something. */
export function remindOfTaxes(now: Ms = clock.now()): void {
  const calendar = tryService('calendar');
  if (!calendar) return;
  const { year } = dayOf(now);
  const known = new Set(calendar.events({ from: now, to: now + 400 * DAY }).map((e) => e.title));
  for (const entity of taxEntities()) {
    if (taxBooks(entity, yearStart(year), now).incomeCents <= 0) continue;
    const form = entity === 'corporation' ? 'Form 1120' : 'Form 1040';
    const dates = [
      ...quarters(year, entity)
        .filter((q) => q.dueAt > now)
        .map((q) => ({ at: q.dueAt, title: `Estimated tax Q${q.number} ${year} due (${form})` })),
      { at: returnDue(year), title: `${form} for ${year} due` }
    ];
    for (const { at, title } of dates)
      if (!known.has(title))
        calendar.add({
          title,
          startsAt: at - 15 * 60 * 60_000,
          endsAt: at - 14 * 60 * 60_000,
          link: 'https://directpay.irs.gov/',
          remindBefore: 3 * 24 * 60,
          source: 'invite'
        });
  }
}

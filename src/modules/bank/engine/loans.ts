import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { worldBrief } from '@/world/brief';
import { currentCompany } from '@/world/company';
import { record } from '@/world/journal';
import { availableCents, charge, liquidCents, money, openAccount, usd } from '@/world/money';
import { playerName } from '@/world/player';
import {
  accountOf,
  balanceAt,
  dailyBalances,
  ending,
  fundingAccounts,
  give,
  nameOf,
  setAccount,
  take
} from './accounts';
import { affordablePrincipal, monthInterest, monthlyPayment } from './amortize';
import { addBankingDays, dayOf, isBankingDay, monthsLater } from './calendar';
import { earliest } from './clockwork';
import { sendToCollections } from './collections';
import { longDate, secureMessage } from './notice';
import { addScoreEvent, creditScore } from './score';
import { bank } from './state';
import type { Due } from './clockwork';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { ChargeResult } from '@/contracts/money';
import type { Loan, LoanApplication } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'bank.underwrite': { applicationId: Id };
  }
}

const change = (id: Id, patch: Partial<Loan>): void =>
  bank.set((s) => {
    if (s.loans[id]) Object.assign(s.loans[id], patch);
  });
const changeApplication = (id: Id, recipe: (a: LoanApplication) => void): void =>
  bank.set((s) => {
    const target = s.applications.find((a) => a.id === id);
    if (target) recipe(target);
  });
export const loanOf = (accountId: Id): Loan | undefined =>
  Object.values(bank.get().loans).find((l) => l.accountId === accountId);

/* ---------------------------------------------------- the books --------------------------------------------------- */

export interface Books {
  legalName?: string;
  monthsInBusiness: number;
  /** Per month, over the months that exist (at most twelve). */
  revenueCents: Cents;
  costCents: Cents;
  cashCents: Cents;
  debtServiceCents: Cents;
  owedCents: Cents;
  score: number;
  bankrupt: boolean;
}

/** What the business really earned and spent, from its accounts. */
export function readBooks(now: Ms = clock.now()): Books {
  const company = currentCompany();
  const { accounts, txns } = money.get();
  const own = new Set(
    Object.values(accounts)
      .filter((a) => a.owner === 'business')
      .map((a) => a.id)
  );
  const started = company?.incorporatedAt ?? company?.filedAt ?? now;
  const months = Math.max(1, Math.min(12, (now - started) / (30.44 * DAY)));
  let revenue = 0;
  let cost = 0;
  for (const t of txns) {
    if (!own.has(t.accountId) || t.status === 'declined' || now - t.at > 365 * DAY) continue;
    if (['income', 'sales', 'payout'].includes(t.category)) revenue += t.amountCents;
    else if (!['transfer', 'loan', 'investment', 'donation'].includes(t.category)) cost -= t.amountCents;
  }
  const loans = Object.values(bank.get().loans).filter((l) => l.owner === 'business' && l.status !== 'paid');
  return {
    legalName: company?.legalName,
    monthsInBusiness: Math.max(0, (now - started) / (30.44 * DAY)),
    revenueCents: Math.round(revenue / months),
    costCents: Math.round(cost / months),
    cashCents: Object.values(accounts)
      .filter((a) => own.has(a.id) && a.balanceCents > 0 && a.status !== 'closed')
      .reduce((s, a) => s + a.balanceCents, 0),
    debtServiceCents: loans.reduce((s, l) => s + l.paymentCents, 0),
    owedCents: loans.reduce((s, l) => s - (accounts[l.accountId]?.balanceCents ?? 0), 0),
    score: creditScore(now),
    bankrupt: bank.get().scoreEvents.some((e) => e.kind === 'bankruptcy')
  };
}

/** Policy: earnings have to cover all debt payments 1.25 times, or cash in the bank stands behind the loan. */
export const COVERAGE = 1.25;
export function lendingLimit(books: Books, months: number, aprBps: number, pledgedCents: Cents): Cents {
  const free = (books.revenueCents - books.costCents) / COVERAGE - books.debtServiceCents;
  return Math.max(affordablePrincipal(Math.max(0, free), aprBps, months), Math.round(pledgedCents * 0.9));
}

/** Reasons the application never reaches a person. */
export function hardStops(books: Books, active: boolean): string | null {
  if (!active)
    return 'The business has to be registered and active, with an EIN and a Chase business checking account.';
  if (books.bankrupt) return 'There is a bankruptcy on file within the last seven years.';
  if (books.score < 600) return 'The credit history of the owner does not meet our requirements.';
  return null;
}

export function applyForLoan(
  input: Pick<LoanApplication, 'kind' | 'amountCents' | 'months' | 'purpose' | 'collateral'>
): LoanApplication {
  const now = clock.now();
  const application: LoanApplication = {
    ...input,
    id: newId('app'),
    submittedAt: now,
    status: 'review',
    thread: []
  };
  bank.set((s) => void s.applications.unshift(application));
  addScoreEvent({ at: now, kind: 'inquiry', text: 'JPMorgan Chase Bank, business loan application' });
  record({
    text: `${playerName()} applied to Chase for a ${input.kind === 'line' ? 'line of credit' : 'business loan'} of ${usd(input.amountCents)}: ${input.purpose.slice(0, 160)}`,
    weight: 0.2
  });
  schedule(
    'bank.underwrite',
    { applicationId: application.id },
    {
      at: addBankingDays(now, 1, 10) + chaos.float(0, 6) * HOUR,
      key: `underwrite:${application.id}`
    }
  );
  return application;
}

/** The player answers a question of the loan officer. */
export function answerOfficer(applicationId: Id, text: string): void {
  const now = clock.now();
  changeApplication(applicationId, (a) => {
    a.thread.push({ from: 'player', text, at: now });
    a.status = 'review';
  });
  const { hour } = dayOf(now);
  const at = isBankingDay(now) && hour >= 9 && hour < 15 ? now : addBankingDays(now, 1, 9);
  schedule(
    'bank.underwrite',
    { applicationId },
    { at: at + chaos.float(1, 3) * HOUR, key: `underwrite:${applicationId}` }
  );
}
export const withdrawApplication = (id: Id): void =>
  changeApplication(id, (a) => void (a.status = 'withdrawn'));

const OFFICER = `You are a business loan officer at a large American bank. You decide one application on the merits, the way a careful lender does: is there cash flow to repay it, what stands behind it, does the purpose make sense, does the story match the books.
The books are what the bank sees in the accounts. Trust them over anything the applicant claims. Never go above the policy limit.
decision: "offer" when you would lend, also less than asked or on other terms; "ask" when one concrete answer would decide it (never twice the same question, never more than two rounds); "decline" when it does not hold up. New businesses without revenue are normally declined unless cash secures the loan.
letter is what the applicant reads: three to six plain sentences with the real reasons and numbers, no marketing. For "ask" it is the question. The terms are signed in the app, so an offer needs no reply.
aprPercent reflects the risk: 7.5 for the safest cash-secured loan up to 16 for a young business. minimumCashDollars is a covenant: the least they must keep in the bank, or 0. guarantee is whether the owner has to stand behind it personally.`;
const Verdict = z.object({
  decision: z.enum(['offer', 'ask', 'decline']),
  amountDollars: z.number().describe('0 unless offering'),
  aprPercent: z.number().describe('7.5 to 16'),
  minimumCashDollars: z.number(),
  guarantee: z.boolean(),
  letter: z.string()
});

const inBooks = (b: Books): string =>
  `${b.legalName ?? 'The business'}, ${b.monthsInBusiness.toFixed(1)} months in business. Average per month: revenue ${usd(b.revenueCents)}, costs ${usd(b.costCents)}. Cash ${usd(b.cashCents)}. Existing debt ${usd(b.owedCents)} with payments of ${usd(b.debtServiceCents)} a month. Credit score of the owner ${b.score}.`;

function decline(id: Id, text: string, at: Ms): void {
  changeApplication(id, (a) => {
    a.status = 'declined';
    a.thread.push({ from: 'bank', text, at });
  });
  secureMessage({ subject: 'Decision on your business loan application', text, at, mail: true });
  record({ text: `Chase declined ${playerName()}'s business loan application.`, weight: 0.3, at });
}

onTask('bank.underwrite', async ({ applicationId }, task) => {
  const application = bank.get().applications.find((a) => a.id === applicationId);
  if (application?.status !== 'review') return;
  const company = currentCompany();
  const books = readBooks();
  const checking = fundingAccounts('chase').some((a) => a.owner === 'business');
  const stop = hardStops(books, !!company && company.status === 'active' && !!company.ein && checking);
  if (stop)
    return decline(applicationId, `Thank you for applying. We cannot approve your request. ${stop}`, task.at);
  if (!brainAvailable('react')) return { retryIn: 30 * MINUTE };

  const pledged = accountOf(application.collateral);
  const pledgedCents = pledged ? Math.max(0, pledged.balanceCents) : 0;
  const limit = lendingLimit(books, application.months, 1100, pledgedCents);
  try {
    const verdict = await brain.json({
      task: 'bank.underwrite',
      lane: 'react',
      effort: 'medium',
      system: OFFICER,
      schema: Verdict,
      prompt: `${worldBrief({ insider: true })}
<books>
${inBooks(books)}
</books>
<application>
${application.kind === 'line' ? 'Revolving line of credit' : `Term loan over ${application.months} months`}, ${usd(application.amountCents)}.
Purpose, in the applicant's words: ${application.purpose}
Collateral: ${pledged ? `cash in ${nameOf(pledged)}, ${usd(pledgedCents)}` : application.collateral || 'none'}
</application>
${application.thread.length ? `<correspondence>\n${application.thread.map((m) => `${m.from === 'bank' ? 'You' : 'Applicant'}: ${m.text}`).join('\n')}\n</correspondence>` : ''}
Policy limit for this application: ${usd(limit)}.`
    });
    // During a skip the clock is ahead of the day this belongs to.
    const { at } = task;
    if (verdict.decision === 'ask' && application.thread.filter((m) => m.from === 'bank').length < 2) {
      changeApplication(applicationId, (a) => {
        a.status = 'question';
        a.thread.push({ from: 'bank', text: verdict.letter, at });
      });
      return secureMessage({ subject: 'A question about your loan application', text: verdict.letter, at });
    }
    const cents = Math.min(limit, application.amountCents, Math.round(verdict.amountDollars * 100));
    if (verdict.decision !== 'offer' || cents < 500_000) return decline(applicationId, verdict.letter, at);
    const aprBps = Math.round(clamp(verdict.aprPercent, 7.5, 16) * 100);
    const payment =
      application.kind === 'line'
        ? Math.round(monthInterest(cents, aprBps) + cents / 100)
        : monthlyPayment(cents, aprBps, application.months);
    changeApplication(applicationId, (a) => {
      a.status = 'offer';
      a.facts = inBooks(books);
      a.thread.push({ from: 'bank', text: verdict.letter, at });
      a.offer = {
        amountCents: cents,
        aprBps,
        months: a.months,
        paymentCents: payment,
        minimumCashCents:
          verdict.minimumCashDollars > 0
            ? Math.min(books.cashCents + cents, Math.round(verdict.minimumCashDollars * 100))
            : undefined,
        guarantee: verdict.guarantee,
        expiresAt: at + 14 * DAY
      };
    });
    secureMessage({
      subject: 'Your loan offer is ready',
      text: `${verdict.letter}\n\nReview and accept the terms in the app by ${longDate(at + 14 * DAY)}.`,
      at,
      mail: true
    });
  } catch (error) {
    if (error instanceof BrainError) return { retryIn: 20 * MINUTE };
    throw error;
  }
});

/** Signing the offer: opens the account and pays the money out. */
export function acceptOffer(applicationId: Id, intoAccountId: Id): Loan | null {
  const application = bank.get().applications.find((a) => a.id === applicationId);
  const into = accountOf(intoAccountId);
  const now = clock.now();
  if (application?.status !== 'offer' || !application.offer || application.offer.expiresAt < now || !into)
    return null;
  const { offer, kind } = application;
  const name = kind === 'line' ? 'Business Line of Credit' : 'Business Loan';
  const account = openAccount({
    kind: 'loan',
    institution: 'chase',
    name,
    owner: 'business',
    holder: currentCompany()?.legalName,
    aprBps: offer.aprBps,
    creditLimitCents: kind === 'line' ? offer.amountCents : undefined
  });
  const loan: Loan = {
    id: newId('loan'),
    accountId: account.id,
    kind,
    name,
    owner: 'business',
    principalCents: offer.amountCents,
    aprBps: offer.aprBps,
    months: offer.months,
    paymentCents: offer.paymentCents,
    payFromId: into.id,
    openedAt: now,
    day: Math.min(28, new Date(now).getDate()),
    nextDueAt: monthsLater(now, 1, Math.min(28, new Date(now).getDate()), 8),
    number: 0,
    missed: 0,
    minimumCashCents: offer.minimumCashCents,
    covenantMisses: 0,
    collateral: application.collateral || undefined,
    guaranteed: offer.guarantee,
    status: 'current'
  };
  bank.set((s) => void (s.loans[loan.id] = loan));
  changeApplication(applicationId, (a) => {
    a.status = 'funded';
    a.loanId = loan.id;
  });
  if (kind === 'term') draw(loan.id, offer.amountCents, now);
  record({
    text: `${currentCompany()?.name ?? playerName()} took a ${kind === 'line' ? 'credit line' : 'loan'} of ${usd(offer.amountCents)} from Chase at ${offer.aprBps / 100}% a year.`,
    weight: 0.5
  });
  return loan;
}

export function draw(loanId: Id, amountCents: Cents, at: Ms = clock.now()): boolean {
  const loan = bank.get().loans[loanId];
  const account = accountOf(loan?.accountId);
  if (!loan || !account || !['current', 'late'].includes(loan.status)) return false;
  if (loan.kind === 'line' && (loan.status !== 'current' || amountCents > availableCents(account)))
    return false;
  take(account.id, {
    amountCents,
    merchant: loan.kind === 'line' ? 'ADVANCE' : 'LOAN DISBURSEMENT',
    category: 'loan',
    at
  });
  give(loan.payFromId, {
    amountCents,
    merchant: `CHASE ${loan.name.toUpperCase()}`,
    memo: ending(account),
    category: 'loan',
    ref: `loan:${loanId}`,
    at
  });
  return true;
}

export function payLoan(loanId: Id, fromId: Id, amountCents: Cents, at: Ms = clock.now()): ChargeResult {
  const loan = bank.get().loans[loanId];
  const account = accountOf(loan?.accountId);
  if (!loan || !account) return { ok: false, reason: 'not_found', message: 'This loan is closed.' };
  const paying = Math.min(amountCents, -account.balanceCents);
  const result = charge({
    source: { accountId: fromId },
    amountCents: paying,
    merchant: `Payment to ${loan.name} ${ending(account)}`,
    category: 'loan',
    ref: `loan:${loanId}`,
    at
  });
  if (!result.ok) return result;
  give(account.id, { amountCents: paying, merchant: 'PAYMENT RECEIVED', category: 'loan', at });
  if (loan.missed && paying >= loan.paymentCents * loan.missed)
    change(loanId, { missed: 0, status: 'current', firstMissedAt: undefined });
  if (loan.kind === 'term' && accountOf(account.id)!.balanceCents >= 0) finish(loanId, at);
  return result;
}

function finish(loanId: Id, at: Ms): void {
  const loan = bank.get().loans[loanId];
  change(loanId, { status: 'paid' });
  setAccount(loan.accountId, { status: 'closed' });
  secureMessage({
    subject: 'Your loan is paid off',
    text: `Thank you. Your ${loan.name} is paid in full and closed.`,
    at,
    mail: true
  });
}

function defaulted(loan: Loan, at: Ms): void {
  const owed = -balanceAt(loan.accountId, at);
  const pledged = accountOf(loan.collateral);
  let left = owed;
  if (pledged && pledged.balanceCents > 0 && pledged.status !== 'closed') {
    const taken = Math.min(left, pledged.balanceCents);
    take(pledged.id, {
      amountCents: taken,
      merchant: `SETOFF ${loan.name.toUpperCase()}`,
      category: 'loan',
      at
    });
    left -= taken;
  }
  give(loan.accountId, { amountCents: owed, merchant: 'CHARGED OFF', category: 'loan', at });
  setAccount(loan.accountId, { status: 'closed' });
  change(loan.id, { status: 'charged_off' });
  if (left <= 0) return;
  const owner = loan.guaranteed ? 'personal' : 'business';
  if (loan.guaranteed)
    addScoreEvent({ at, kind: 'chargeoff', text: `Chase charged off a guaranteed loan of ${usd(left)}` });
  sendToCollections({
    original: 'JPMorgan Chase Bank, N.A.',
    reference: loan.name,
    owner,
    amountCents: left,
    at
  });
  secureMessage({
    subject: 'Your loan is in default',
    text: `We charged off ${loan.name} with a balance of ${usd(left)} and assigned it for collection.${loan.guaranteed ? ' You guaranteed this loan personally.' : ''}`,
    at,
    mail: true,
    important: true
  });
  record({ text: `${loan.name} of ${usd(left)} at Chase went into default.`, weight: 0.7, at });
}

export function callLoan(loanId: Id, reason: string, at: Ms = clock.now()): void {
  const loan = bank.get().loans[loanId];
  const account = accountOf(loan?.accountId);
  if (!loan || !account || loan.status === 'called') return;
  change(loanId, { status: 'called', calledAt: at, callReason: reason });
  secureMessage({
    subject: 'Demand for repayment of your loan',
    text: `Under the default clause of your agreement we demand payment of the whole balance of ${loan.name}, ${usd(-account.balanceCents)}, by ${longDate(at + 10 * DAY)}. Reason: ${reason}`,
    at,
    mail: true,
    important: true
  });
}

function installment(loan: Loan): void {
  const at = loan.nextDueAt;
  const account = accountOf(loan.accountId);
  if (!account) return change(loan.id, { status: 'closed' });
  const line = loan.kind === 'line';
  const since = loan.number ? monthsLater(at, -1, loan.day, 8) : loan.openedAt;
  const owed = -balanceAt(account.id, at);
  const interest = line
    ? Math.round(
        (dailyBalances(account.id, since, at).reduce((s, b) => s + Math.max(0, -b), 0) * loan.aprBps) /
          10_000 /
          365
      )
    : monthInterest(owed, loan.aprBps);
  change(loan.id, { nextDueAt: monthsLater(at, 1, loan.day, 8), number: loan.number + 1 });
  if (owed <= 0 && !interest) return;
  if (interest) take(account.id, { amountCents: interest, merchant: 'INTEREST', category: 'interest', at });

  const total = owed + interest;
  const regular = line
    ? interest + Math.round(owed / 100)
    : loan.number + 1 >= loan.months
      ? total
      : loan.paymentCents;
  const wanted = Math.min(total, regular + loan.missed * loan.paymentCents);
  if (line) change(loan.id, { paymentCents: regular });
  const paid = payLoan(loan.id, loan.payFromId, wanted, at);
  if (!paid.ok) {
    const missed = loan.missed + 1;
    const fee = Math.min(25_000, Math.round(regular * 0.05));
    take(account.id, { amountCents: fee, merchant: 'LATE CHARGE', category: 'fees', at });
    change(loan.id, { missed, status: 'late', firstMissedAt: loan.firstMissedAt ?? at });
    if (loan.guaranteed)
      addScoreEvent({
        at,
        kind: missed > 1 ? 'late60' : 'late30',
        text: 'Missed payment on a guaranteed business loan'
      });
    if (missed >= 3) return defaulted(bank.get().loans[loan.id], at);
    secureMessage({
      subject: missed > 1 ? 'Second missed loan payment' : 'Your loan payment was returned',
      text: `We could not collect ${usd(wanted)} for ${loan.name}: ${paid.message} A late charge of ${usd(fee)} was added.${missed > 1 ? ' If the next payment fails too, we will declare the loan in default and demand the whole balance.' : ''}`,
      at,
      mail: true,
      important: true
    });
    return;
  }
  if (!loan.minimumCashCents || bank.get().loans[loan.id].status === 'paid') return;
  const cash = readBooks(at).cashCents;
  if (cash >= loan.minimumCashCents) return change(loan.id, { covenantMisses: 0 });
  change(loan.id, { covenantMisses: loan.covenantMisses + 1 });
  secureMessage({
    subject: 'Your business does not meet a loan covenant',
    text: `${loan.name} requires at least ${usd(loan.minimumCashCents)} in cash. On ${longDate(at)} it was ${usd(cash)}. The agreement allows us to demand repayment if this is not corrected.`,
    at,
    mail: true,
    important: true
  });
}

const RUNNING = ['current', 'late'];
export function loansPart(): Due | null {
  return earliest(
    Object.values(bank.get().loans).flatMap((loan): (Due | null)[] => {
      if (RUNNING.includes(loan.status)) return [{ at: loan.nextDueAt, run: () => installment(loan) }];
      if (loan.status !== 'called') return [];
      const at = loan.calledAt! + 10 * DAY;
      return [
        {
          at,
          run: () => {
            const owed = -balanceAt(loan.accountId, at);
            if (owed > 0 && !payLoan(loan.id, loan.payFromId, owed, at).ok) defaulted(loan, at);
            else if (owed <= 0) finish(loan.id, at);
          }
        }
      ];
    })
  );
}

/* ----------------------------------------------------- consumer cards --------------------------------------------- */

export type CardDecision = { ok: true; limitCents: Cents; aprBps: number } | { ok: false; reasons: string[] };

/** Instant decision for cards: score, income as stated against what is really there, and credit already given. */
export function decideCard(input: {
  minimumScore: number;
  apr: [number, number];
  incomeCents: Cents;
  score?: number;
}): CardDecision {
  const score = input.score ?? creditScore();
  const { scoreEvents } = bank.get();
  const now = clock.now();
  const cards = Object.values(money.get().accounts).filter(
    (a) => a.kind === 'credit' && a.status !== 'closed'
  );
  const extended = cards.reduce((s, a) => s + (a.creditLimitCents ?? 0), 0);
  const cash = liquidCents();
  const reasons = [
    scoreEvents.some((e) => e.kind === 'bankruptcy' && now - e.at < 7 * 365 * DAY) &&
      'A bankruptcy is on your credit report',
    scoreEvents.some((e) => ['collection', 'chargeoff'].includes(e.kind) && now - e.at < 2 * 365 * DAY) &&
      'An account was charged off or sent to collections',
    score < input.minimumScore && `Your credit score of ${score} is too low for this card`,
    cards.some((a) => a.balanceCents < 0 && a.status === 'frozen') && 'An account with us is past due',
    input.incomeCents < 1_200_000 && cash < 500_000 && 'Your income is too low for the credit you asked for',
    scoreEvents.filter((e) => e.kind === 'inquiry' && now - e.at < 60 * DAY).length > 4 &&
      'Too many recent applications for credit'
  ].filter((r): r is string => !!r);
  if (reasons.length) return { ok: false, reasons: reasons.slice(0, 3) };
  const strength = clamp((score - input.minimumScore) / (820 - input.minimumScore), 0, 1);
  // Stated income is checked against the money that is really there.
  const income = Math.min(input.incomeCents, Math.max(6_000_000, cash * 2));
  const room = income * (0.12 + 0.18 * strength) - extended * 0.3;
  const limitCents = Math.round(clamp(room, 50_000, 5_000_000) / 10_000) * 10_000;
  return {
    ok: true,
    limitCents,
    aprBps: Math.round(input.apr[1] - (input.apr[1] - input.apr[0]) * strength)
  };
}

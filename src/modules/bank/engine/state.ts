import { createSlice } from '@/kernel/slice';
import type { Cents, Id, Ms } from '@/contracts/common';
import type {
  AlertKey,
  AlertSetting,
  CardSettings,
  Cycle,
  Debt,
  Dispute,
  FraudCheck,
  Loan,
  LoanApplication,
  MoneyRequest,
  Overdraft,
  Pass,
  Payee,
  Payment,
  PayPalState,
  ScoreEvent,
  ScoreMonth,
  SecureThread,
  Statement,
  TaxPayment,
  TaxReturn,
  TaxYear
} from './types';

export const bank = createSlice(
  'bank',
  () => ({
    /** Statement periods of deposit and card accounts, by account. */
    cycles: {} as Record<Id, Cycle>,
    /** Newest first. */
    statements: [] as Statement[],
    cards: {} as Record<Id, CardSettings>,
    overdrafts: {} as Record<Id, Overdraft>,
    /** Newest first. */
    payments: [] as Payment[],
    payees: [] as Payee[],
    requests: [] as MoneyRequest[],
    disputes: [] as Dispute[],
    fraud: [] as FraudCheck[],
    loans: {} as Record<Id, Loan>,
    applications: [] as LoanApplication[],
    debts: {} as Record<Id, Debt>,
    scoreEvents: [] as ScoreEvent[],
    scores: [] as ScoreMonth[],
    threads: [] as SecureThread[],
    chat: [] as { from: 'bank' | 'player'; text: string; at: Ms }[],
    alerts: {
      lowBalance: { on: true, thresholdCents: 10_000, email: false },
      largeCharge: { on: true, thresholdCents: 100_000, email: true },
      deposit: { on: true, thresholdCents: 100_000, email: false },
      declined: { on: true, email: false },
      paymentDue: { on: true, email: true }
    } as Record<AlertKey, AlertSetting>,
    /** Monthly budget per spending category. */
    budgets: {} as Record<string, Cents>,
    taxPayments: [] as TaxPayment[],
    taxReturns: [] as TaxReturn[],
    taxYears: {} as Record<string, TaxYear>,
    /** Highest warning already given, so nobody is told twice. */
    warned: { level: 0, at: 0 as Ms },
    /** Daily limits for wires that somebody at the bank raised, by account. */
    wireLimits: {} as Record<Id, { cents: Cents; until?: Ms }>,
    /** Name of an account given by the player. */
    nicknames: {} as Record<Id, string>,
    paypal: { linked: [], autoTransfer: false } as PayPalState,
    passes: [] as Pass[],
    /** Card shown first in Google Wallet. */
    walletDefault: null as Id | null
  }),
  {
    compact: (s) => ({
      ...s,
      statements: s.statements.slice(0, 600),
      payments: s.payments.slice(0, 1500),
      requests: s.requests.slice(0, 500),
      disputes: s.disputes.slice(0, 200),
      fraud: s.fraud.slice(0, 100),
      scores: s.scores.slice(-120),
      scoreEvents: s.scoreEvents.slice(-200),
      threads: s.threads.slice(0, 200),
      chat: s.chat.slice(-200)
    })
  }
);

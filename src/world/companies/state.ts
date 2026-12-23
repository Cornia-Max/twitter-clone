import { createSlice } from '@/kernel/slice';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { FilingView } from '@/contracts/register';
import type { Sheet, Step } from './types';

export interface Ongoing extends Step {
  /** When it is through, as planned. */
  at: Ms;
  doneAt?: Ms;
}
/** A bank that was asked for an account. */
export interface BankAsk {
  bank: string;
  at: Ms;
  dueAt: Ms;
  state: 'asked' | 'open' | 'no';
  /** What they said. */
  text?: string;
  accountId?: Id;
}
/** What is kept about a company that is not in Delaware, besides the company itself. */
export interface AbroadRecord {
  companyId: Id;
  /** Who paid, and is asked first for what comes later. */
  source: PaySource;
  paid: [label: string, cents: Cents][];
  steps: Ongoing[];
  /** What was answered to the questions of the law: the way, and what was typed there. */
  answers: Record<string, { way: string; text: string }>;
  signature: string;
  /** Share capital, in the money of the country. */
  capital?: number;
  /** How much of it was paid at the founding, until the account is open. */
  paidIn?: Cents;
  capitalAccount?: Id;
  registerNumber?: string;
  taxNumber?: string;
  banks: BankAsk[];
  filings: FilingView[];
  /** Duties that are done, by their id. */
  done: Record<string, { at: Ms; cents: Cents }>;
  /** Letters that have gone out, by duty. */
  letters: Record<string, number>;
  /** The register took it off its list, and when it is back on it. */
  struckAt?: Ms;
  backAt?: Ms;
  /** The company this one belongs to. */
  parent?: Id;
}

export const abroad = createSlice('abroad', () => ({
  records: {} as Record<Id, AbroadRecord>,
  /** Countries that were worked out on demand. */
  learned: {} as Record<string, Sheet>,
  rates: { at: 0, perUsd: {} as Record<string, number> }
}));
export const recordOf = (companyId: Id): AbroadRecord | undefined => abroad.get().records[companyId];

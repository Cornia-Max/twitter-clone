import type { Cents } from '@/contracts/common';

/** The level monthly payment that pays a loan off in `months`. */
export function monthlyPayment(principal: Cents, aprBps: number, months: number): Cents {
  const r = aprBps / 10_000 / 12;
  if (months <= 0) return principal;
  return Math.ceil(r === 0 ? principal / months : (principal * r) / (1 - (1 + r) ** -months));
}

export const monthInterest = (balance: Cents, aprBps: number): Cents =>
  Math.round((Math.max(0, balance) * aprBps) / 10_000 / 12);

export interface Installment {
  number: number;
  payment: Cents;
  interest: Cents;
  principal: Cents;
  balance: Cents;
}
/** Every payment to come. The last one is whatever is left. */
export function amortization(
  principal: Cents,
  aprBps: number,
  months: number,
  payment = monthlyPayment(principal, aprBps, months)
): Installment[] {
  const plan: Installment[] = [];
  let balance = principal;
  for (let number = 1; balance > 0 && number <= months + 1; number++) {
    const interest = monthInterest(balance, aprBps);
    const paid = number >= months ? balance + interest : Math.min(payment, balance + interest);
    balance = balance + interest - paid;
    plan.push({ number, payment: paid, interest, principal: paid - interest, balance });
  }
  return plan;
}

/** The most somebody can borrow who can spare this much a month. */
export function affordablePrincipal(monthly: Cents, aprBps: number, months: number): Cents {
  const r = aprBps / 10_000 / 12;
  return Math.max(0, Math.floor(r === 0 ? monthly * months : (monthly * (1 - (1 + r) ** -months)) / r));
}

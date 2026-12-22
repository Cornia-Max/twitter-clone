import { beforeEach, expect, it } from 'vitest';
import { bringCashTo, CAPITAL, readAmount } from './capital';
import { sms } from './comms';
import { cashflow, charge, liquidCents, money, openAccount } from './money';

beforeEach(() => {
  money.reset();
  sms.reset();
});
const world = (cents: number): string => {
  openAccount({
    kind: 'credit',
    institution: 'chase',
    name: 'Freedom Unlimited',
    creditLimitCents: 2_500_000
  });
  return openAccount({
    kind: 'checking',
    institution: 'chase',
    name: 'Total Checking',
    balanceCents: cents
  }).id;
};

it('brings the cash up to an amount, once, and as no income', () => {
  const id = world(90_000_000);
  const [, , most] = CAPITAL;
  expect(bringCashTo(most)).toBe(most - 90_000_000);
  expect(bringCashTo(most)).toBe(0);
  expect(liquidCents()).toBe(most);
  expect(money.get().accounts[id].balanceCents).toBe(most);
  expect(cashflow(0).inCents).toBe(0);
  expect(sms.get().messages).toHaveLength(1);
  const card = Object.values(money.get().accounts).find(({ kind }) => kind === 'credit');
  expect(card?.creditLimitCents).toBe(10_000_000);
});

it('never takes anything away', () => {
  world(500_000_000);
  expect(bringCashTo(100_000_000)).toBe(0);
  expect(liquidCents()).toBe(500_000_000);
});

it('fills what was spent, and finds an account when there is none', () => {
  const id = world(100_000_000);
  charge({ source: { accountId: id }, amountCents: 1_000_000, merchant: 'A', category: 'other' });
  expect(bringCashTo(100_000_000)).toBe(1_000_000);
  money.reset();
  expect(bringCashTo(100_000_000)).toBe(100_000_000);
  expect(liquidCents()).toBe(100_000_000);
});

it('reads amounts the way people write them', () => {
  expect(readAmount('140M')).toBe(14_000_000_000);
  expect(readAmount('$140,000,000')).toBe(14_000_000_000);
  expect(readAmount('1.5 billion')).toBe(150_000_000_000);
  expect(readAmount('2500000')).toBe(250_000_000);
  for (const text of ['', 'lots', '1.2.3', '-5']) expect(readAmount(text)).toBeNull();
});

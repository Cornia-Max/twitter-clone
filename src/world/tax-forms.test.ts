import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { accountsState } from './accounts-state';
import { mail } from './comms';
import { credit, money, openAccount } from './money';
import { mailTaxForms, taxForms } from './tax-forms';
import type { MoneyAccount } from '@/contracts/money';

const may = Date.UTC(2027, 4, 3, 12);
const spring = Date.UTC(2028, 2, 1);
let savings: MoneyAccount;
let stripe: MoneyAccount;

beforeEach(() => {
  vi.useFakeTimers({ now: may, toFake: ['Date'] });
  for (const slice of [money, mail]) slice.reset();
  accountsState.set((s) => {
    s.accounts.g = { id: 'g', service: 'google', email: 'me@gmail.com', displayName: 'Me' } as never;
  });
  savings = openAccount({ kind: 'savings', institution: 'chase', name: 'Savings', owner: 'personal' });
  stripe = openAccount({ kind: 'wallet', institution: 'stripe', name: 'Stripe', owner: 'business' });
});
afterEach(() => vi.useRealTimers());

const earn = (accountId: string, amountCents: number, category: 'interest' | 'sales'): void =>
  void credit({ accountId, amountCents, merchant: 'X', category, at: may });

it('reports interest from ten dollars and sales above both limits, once, at the end of January', () => {
  earn(savings.id, 999, 'interest');
  for (let i = 0; i < 200; i++) earn(stripe.id, 50_000, 'sales');
  expect(taxForms('chase', spring)).toEqual([]);
  expect(taxForms('stripe', spring)).toEqual([]);
  earn(savings.id, 1, 'interest');
  earn(stripe.id, 50_000, 'sales');
  expect(taxForms('chase', Date.UTC(2028, 0, 20))).toEqual([]);
  expect(taxForms('chase', spring)[0]).toMatchObject({ year: 2027, form: '1099-INT' });
  expect(
    taxForms('stripe', spring)[0]
      .boxes.slice(0, 2)
      .map(([, value]) => value)
  ).toEqual(['$100,500.00', '201']);
  mailTaxForms('chase', spring);
  mailTaxForms('chase', spring);
  const [letter, ...more] = mail.get().items;
  expect(more).toEqual([]);
  expect(letter.subject).toBe('Your 2027 Form 1099-INT is ready');
  expect(atob(letter.attachments![0].url.split(',')[1]).slice(0, 5)).toBe('%PDF-');
});

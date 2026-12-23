import type { Bank, DutySheet, Form, Want, Way } from '../types';

export const LOOKED = '2026-12-22';

/** The tax pages of PwC, which say on each page when they were last reviewed. */
export const pwc = (slug: string): [string, string] => [
  'Profit tax, sales tax, payroll and filing dates',
  `https://taxsummaries.pwc.com/${slug}/corporate/taxes-on-corporate-income`
];
export const STRIPE: [string, string] = ['Where Stripe works', 'https://stripe.com/global'];

export const company = (
  form: Pick<Form, 'id' | 'short' | 'long' | 'ending' | 'fees' | 'steps' | 'text'> & Partial<Form>
): Form => ({ type: 'C Corporation', ...form });

/** Registration and tax number, the way most countries do it. */
export const usual = (register: string, days: number, tax: string, taxDays: number): Form['steps'] => [
  { text: register, days, gives: 'company' },
  { text: tax, days: taxDays, gives: 'tax' }
];

export const office = (where: string, fee: number): Want => ({
  id: 'address',
  when: 'abroad',
  ask: `The company needs an address in ${where}. Which one?`,
  ways: [
    { id: 'virtual', text: 'An office that takes the mail in and scans it', fee, yearly: true },
    { id: 'own', text: 'I have one', asks: 'Street, number, town' }
  ]
});
export const director = (ask: string, fee: number, extra: Way[] = []): Want => ({
  id: 'director',
  when: 'abroad',
  ask,
  ways: [
    { id: 'nominee', text: 'A firm that does this for others', fee, yearly: true },
    { id: 'person', text: 'Somebody I know there', asks: 'First and last name' },
    ...extra
  ]
});
export const second = (ask: string, fee: number): Want => ({
  id: 'second',
  when: 'always',
  ask,
  ways: [
    { id: 'person', text: 'Somebody I know', asks: 'First and last name' },
    { id: 'nominee', text: 'A firm that does this for others', fee, yearly: true }
  ]
});

export const bank = (
  id: string,
  name: string,
  days: number,
  text: string,
  more: Partial<Bank> = {}
): Bank => ({
  id,
  name,
  days,
  text,
  ...more
});

export const yearly = (duty: Omit<DutySheet, 'id'>): DutySheet => ({ id: 'register', ...duty });
export const taxes = (duty: Omit<DutySheet, 'id'>): DutySheet => ({ id: 'tax', ...duty });

/** What founders do where Stripe has no office. */
export const NO_STRIPE =
  'What founders do there: a seller of record such as Paddle or Lemon Squeezy takes the cards and pays the company, or they add an American LLC that belongs to it.';

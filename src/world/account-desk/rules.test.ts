import { expect, it } from 'vitest';
import { clock } from '@/kernel/clock';
import { faultsOf, heard, placed, within, withoutWishes } from './rules';
import { sameTerm } from './settle';
import { companies } from '../company';
import { cabinet } from '../papers/state';
import { customers } from './files';
import type { CustomerFile } from '@/contracts/account-desk';
import type { Decision, Matter } from './work';

const decision = (more: Partial<Decision>): Decision => ({
  concerns: true,
  newMatter: false,
  holder: 'unchanged',
  subject: null,
  contact: null,
  ask: [],
  checks: [],
  status: 'open',
  reason: null,
  reviewDays: null,
  terms: [],
  invoices: [],
  bookings: [],
  notice: null,
  promises: [],
  settled: [],
  refund: [],
  questions: [],
  tell: '',
  changes: [],
  ...more
});
const missing = (n: number) => ({ n, words: null, why: null, state: 'missing' as const });
const file = { requirements: [], invoices: [], openedAt: clock.now() } as unknown as CustomerFile;

it('does not ask for an address that stands in the mail', () => {
  const asked = decision({
    ask: [
      { text: 'Delivery address', kind: 'answer' },
      { text: 'Contact email address', kind: 'answer' }
    ],
    checks: [missing(1), missing(2)]
  });
  const [address, mail] = heard(
    asked,
    undefined,
    'hi can we order 12 desks on invoice? for brightlane llc, 350 5th ave new york'
  ).checks;
  expect(address.state).toBe('accepted');
  expect(address.why).toContain('350 5th ave');
  expect(mail.state).toBe('missing');
});

it('does not put what the customer wants on the list of what the company needs', () => {
  const said = 'any chance for some free months of premium so we can try it? we could pay a deposit of $500';
  const { ask } = withoutWishes(
    decision({
      ask: [
        { text: 'Free months of Premium', kind: 'money' },
        { text: 'Deposit of $500', kind: 'money' },
        { text: 'Certificate of incorporation', kind: 'paper' }
      ]
    }),
    said
  );
  expect(ask.map(({ text }) => text)).toEqual(['Deposit of $500', 'Certificate of incorporation']);
});

it('never bills a second time for what has been paid', () => {
  const paid = {
    ...file,
    invoices: [
      { number: 'S1-002', kind: 'deposit', amountCents: 421_355_500, status: 'paid', paidAt: clock.now() }
    ]
  } as unknown as CustomerFile;
  const bill = (text: string, usd: number, kind: 'deposit' | 'invoice' = 'deposit') => ({
    kind,
    text,
    usd,
    dueDays: 1
  });
  const { invoices } = within(
    decision({
      status: 'unchanged',
      invoices: [bill('Deposit for 1,536x H100 SXM', 4_213_555), bill('Setup fee', 4_213_555, 'invoice')]
    }),
    paid
  );
  expect(invoices.map(({ text }) => text)).toEqual(['Setup fee']);
  expect(within(decision({ invoices: [bill('Deposit, invoice S1-002, paid', 10)] }), paid).invoices).toEqual(
    []
  );
});

it('never puts its own order form on the list of the customer', () => {
  const { ask, checks } = within(
    decision({
      ask: [
        { text: 'Signed CoreWeave order form', kind: 'paper' },
        { text: 'Certificate of incorporation', kind: 'paper' },
        { text: 'Signed lease of your office', kind: 'paper' }
      ],
      checks: [{ n: 2, words: null, why: 'attached', state: 'accepted' }]
    }),
    file
  );
  expect(ask.map(({ text }) => text)).toEqual([
    'Certificate of incorporation',
    'Signed lease of your office'
  ]);
  expect(checks[0].n).toBe(1);
});

it('keeps one line for one term, however the label was worded', () => {
  const rate = { label: 'Rate', value: '$3.40 per GPU hour' };
  expect(sameTerm({ label: 'Quoted rate, pending signature', value: '$3.40 per GPU hour' }, rate)).toBe(true);
  expect(sameTerm({ label: 'Rate limit', value: '60 requests a minute' }, rate)).toBe(false);
  expect(sameTerm({ label: 'rate', value: '$4.25' }, rate)).toBe(true);
});

it('lets nobody say that something is still being worked on when nothing will ever finish it', () => {
  const matter = { actor: { id: 'org:shop.test', name: 'Shop' }, possible: [] } as unknown as Matter;
  const said = (more: Partial<Decision>): string =>
    faultsOf(
      decision({ status: 'approved', tell: 'The 20 names are still being priced one by one.', ...more }),
      matter,
      '',
      true
    ).join('\n');
  expect(said({})).toContain('nothing here will ever finish it');
  expect(said({ promises: [{ text: 'Send the total', days: 1 }] })).not.toContain('ever finish it');
  expect(said({ tell: 'The 20 names cost $412.60 for the first year.' })).not.toContain('ever finish it');
});

it('goes by the words of a line, not by a number that belongs to another list', () => {
  const { checks } = placed(
    decision({
      ask: [
        { text: 'Bank letter covering the deposit', kind: 'paper' },
        { text: 'Company website', kind: 'website' }
      ],
      checks: [
        { n: 1, line: 'Certificate of incorporation', words: null, why: 'on record', state: 'accepted' },
        { n: 2, line: 'EIN letter', words: null, why: 'tax number on record', state: 'accepted' },
        { n: 4, line: 'company website', words: null, why: 'none on file', state: 'missing' },
        { n: 6, line: 'Bank letter', words: null, why: 'attached', state: 'accepted' }
      ]
    }),
    undefined
  );
  expect(checks.map(({ n, state }) => [n, state])).toEqual([
    [2, 'missing'],
    [1, 'accepted']
  ]);
});

it('grants no lower price without a figure', () => {
  const matter = { actor: { id: 'org:seller', name: 'Seller' }, possible: [] } as unknown as Matter;
  const faults = (value: string) =>
    faultsOf(
      decision({ status: 'approved', terms: [{ label: 'plan', value, days: null }] }),
      matter,
      '',
      true
    ).filter((one) => one.includes('without a figure'));
  expect(faults('Pro, startup rate below list price')).toHaveLength(1);
  expect(faults('Pro, startup rate, 25 percent off')).toHaveLength(0);
  expect(faults('Pro at the list price')).toHaveLength(0);
});

it('wants no second bank letter when the one on file covers it', () => {
  const at = clock.now();
  const company = { id: 'co', name: 'Larkfield', legalName: 'Larkfield LLC', status: 'active', filedAt: at };
  companies.set(
    (s) => void Object.assign(s, { items: { co: company }, byId: { co: company }, currentId: 'co' })
  );
  cabinet.set((s) => {
    s.items.l = {
      id: 'l',
      companyId: 'co',
      kind: 'bank_letter',
      title: 'Bank letter',
      at,
      issuer: 'Chase',
      url: '',
      sizeBytes: 1,
      made: '',
      text: 'Total Checking 0726 $139,999,851.00\nTotal $139,999,851.00'
    };
  });
  const known = {
    ...file,
    actorId: 'org:cloud',
    status: 'approved',
    decidedAt: at,
    listedAt: at,
    requirements: [
      { id: 'r', text: 'Bank letter covering the deposit', kind: 'paper', state: 'accepted', at }
    ]
  } as unknown as CustomerFile;
  customers.set((s) => void (s.files['org:cloud'] = known));
  const matter = { actor: { id: 'org:cloud', name: 'Cloud' }, possible: [] } as unknown as Matter;
  const wants = (tell: string) =>
    faultsOf(
      decision({ newMatter: true, ask: [{ text: 'New bank letter for 1,536 GPUs', kind: 'paper' }], tell }),
      matter,
      '',
      true
    ).filter((one) => one.includes('bank letter on file'));
  expect(wants('We need a new letter over about $8.43M.')).toHaveLength(1);
  expect(wants('We need a new letter over about $320 million.')).toHaveLength(0);
});

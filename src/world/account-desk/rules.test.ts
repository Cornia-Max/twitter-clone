import { expect, it } from 'vitest';
import { clock } from '@/kernel/clock';
import { faultsOf, heard, within } from './rules';
import { sameTerm } from './settle';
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

import { describe, expect, it } from 'vitest';
import { newDraft, problemOf, shareLine, STEPS } from './draft';
import type { AtlasDraft } from '../../registry/state';

const draft = (patch: Partial<AtlasDraft> = {}): AtlasDraft => ({
  ...newDraft('jamie@example.com', 'Harborlight Tools, Inc.'),
  description: 'Meeting notes for small teams.',
  industry: 'Mobile apps',
  line1: '12 Pier St',
  city: 'San Francisco',
  state: 'CA',
  zip: '94107',
  phone: '(415) 555-0142',
  birthday: '1998-04-12',
  ssnLast4: '0000',
  signature: 'Jamie Park',
  ...patch,
  founders: patch.founders ?? [
    { ...newDraft('jamie@example.com').founders[0], name: 'Jamie Park', email: 'jamie@example.com' }
  ]
});

describe('incorporation form', () => {
  it('lets a complete draft through every step', () => {
    for (const step of STEPS) expect(problemOf(step, draft())).toBeNull();
  });
  it('explains what is missing', () => {
    expect(problemOf('Company', draft({ legalName: 'Harborlight Tools' }))).toMatch(/end|Inc/);
    expect(problemOf('Company', draft({ industry: '' }))).toBe('Choose an industry.');
    expect(problemOf('Address', draft({ zip: '9410' }))).toMatch(/ZIP/);
    expect(problemOf('Officers', draft({ ssnLast4: '12' }))).toBe('Enter four digits.');
    expect(problemOf('Review and sign', draft({ signature: 'J. Park' }))).toMatch(/Jamie Park/);
  });
  it('wants the ownership to add up', () => {
    const [me] = draft().founders;
    const two = [
      { ...me, percent: 60 },
      { ...me, id: 'f2', isPlayer: false, name: 'Noor Haddad', email: 'noor@example.com', percent: 30 }
    ];
    expect(problemOf('Equity', draft({ founders: two }))).toMatch(/It is 90% now/);
    expect(problemOf('Founders', draft({ founders: [two[0], { ...two[1], email: me.email }] }))).toMatch(
      /their own email/
    );
  });
  it('leaves room for the option pool', () => {
    expect(shareLine(draft({ poolPercent: 0 }), 50)).toBe('4,000,000 shares for $40.00');
    expect(shareLine(draft({ poolPercent: 30 }), 100)).toBe('7,000,000 shares for $70.00');
  });
});

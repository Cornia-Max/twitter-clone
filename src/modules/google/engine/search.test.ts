import { describe, expect, it } from 'vitest';
import { DAY } from '@/kernel/clock';
import { looksInBin, matches, parseQuery } from './search';
import type { Email } from '@/contracts/comms';

const NOW = new Date(2026, 11, 22, 12).getTime();
const mail = (patch: Partial<Email> = {}): Email => ({
  id: 'm1',
  threadId: 't1',
  from: { name: 'Priya Nair', email: 'priya@northline.vc' },
  to: [{ name: 'Alex Rivera', email: 'alex@gmail.com' }],
  subject: 'Quarterly invoice',
  text: 'Please find the invoice for the GPU cluster attached.',
  at: NOW - 3 * DAY,
  folder: 'inbox',
  category: 'primary',
  read: false,
  starred: false,
  labels: ['Work/Money'],
  provenance: 'fictional',
  ...patch
});
const context = { now: NOW, me: ['alex@gmail.com'] };
const finds = (query: string, patch?: Partial<Email>): boolean =>
  matches(parseQuery(query), mail(patch), context);

describe('Gmail search', () => {
  it('needs every word, matched from its start', () => {
    expect(finds('invoice gpu')).toBe(true);
    expect(finds('invo')).toBe(true);
    expect(finds('voice')).toBe(false);
    expect(finds('invoice holiday')).toBe(false);
  });

  it('understands the address operators', () => {
    expect(finds('from:priya')).toBe(true);
    expect(finds('from: northline.vc')).toBe(true);
    expect(finds('to:me')).toBe(true);
    expect(finds('from:me')).toBe(false);
    expect(finds('from:bob')).toBe(false);
  });

  it('understands subject, phrases and exclusions', () => {
    expect(finds('subject:invoice')).toBe(true);
    expect(finds('subject:cluster')).toBe(false);
    expect(finds('"gpu cluster attached"')).toBe(true);
    expect(finds('"cluster gpu"')).toBe(false);
    expect(finds('invoice -from:priya')).toBe(false);
    expect(finds('invoice -holiday')).toBe(true);
    expect(finds('subject:(quarterly invoice)')).toBe(true);
  });

  it('combines with OR and braces', () => {
    expect(finds('from:bob OR from:priya')).toBe(true);
    expect(finds('{from:bob from:priya} subject:invoice')).toBe(true);
    expect(finds('(from:bob OR from:ann) invoice')).toBe(false);
  });

  it('understands state, labels and attachments', () => {
    expect(finds('is:unread')).toBe(true);
    expect(finds('is:read')).toBe(false);
    expect(finds('label:work-money')).toBe(true);
    expect(finds('has:attachment')).toBe(false);
    const attachments = [
      { id: 'a', name: 'Q3 report.pdf', mime: 'application/pdf', sizeBytes: 4_000_000, url: '' }
    ];
    expect(finds('has:attachment filename:pdf larger:3M', { attachments })).toBe(true);
    expect(finds('larger:10M', { attachments })).toBe(false);
  });

  it('understands dates', () => {
    expect(finds('after:2026/12/19 before:2026/12/20')).toBe(true);
    expect(finds('before:12/19/2026')).toBe(false);
    expect(finds('newer_than:7d')).toBe(true);
    expect(finds('older_than:7d')).toBe(false);
  });

  it('survives half-typed input', () => {
    for (const text of ['', 'from:', '"open', '(', ')', '-', 'OR', 'a OR', ') x', '{', 'from:(', '- x'])
      expect(() => finds(text)).not.toThrow();
    expect(finds('invoice from:')).toBe(true);
  });

  it('opens the bin only on request', () => {
    expect(looksInBin(parseQuery('invoice'))).toBe(false);
    expect(looksInBin(parseQuery('invoice in:trash'))).toBe(true);
    expect(looksInBin(parseQuery('in:anywhere x'))).toBe(true);
  });
});

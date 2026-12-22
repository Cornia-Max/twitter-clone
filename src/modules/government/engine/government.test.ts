import { describe, expect, it } from 'vitest';
import { clock, DAY } from '@/kernel/clock';
import { headlines } from '@/world/headlines';
import { officialOf } from '@/world/governments';
import { attentionOf, officeCard } from '@/world/governments/voice';
import { enact, GAP, numberOf } from './look';
import { answerAct } from './steps';
import { actById, government } from './state';
import type { Actor } from '@/contracts/actors';
import type { Official } from '@/world/governments';

const trump = officialOf('realDonaldTrump') as Official;
const decision: Parameters<typeof enact>[1] = {
  why: '',
  acts: true,
  by: 'realDonaldTrump',
  kind: 'export_rule',
  title: 'Rule on the export of advanced chips',
  summary: 'The United States ties exports of advanced AI chips to a licence.',
  text: '## Section 1\nA licence is required.',
  reason: 'Rivals buy too many.',
  fight: 'Comments until January 30.',
  concerns: 'ai',
  inForceDays: 300,
  endsInDays: null,
  effect: { on: 'costs', percent: 40 },
  budgetMillions: 12,
  hearingInDays: null,
  post: null,
  importance: 3
};

describe('an act', () => {
  const at = clock.now();
  const act = enact(trump, decision, at);

  it('stays within what a government can do here', () => {
    expect(act.inForceAt).toBe(at + 60 * DAY);
    expect(act.effect?.percent).toBe(8);
    // Only a tender or a subsidy has money to give.
    expect(act.budgetCents).toBeUndefined();
    expect(act.status).toBe('announced');
  });
  it('has a number nobody finds in a real gazette', () => {
    expect(act.number).toMatch(/^SIM-US-\d{4}-001$/);
    expect(numberOf('US', at, government.get().acts)).toMatch(/-002$/);
  });
  it('is news with the page as its source', () => {
    const news = headlines.get().items.find(({ url }) => url?.endsWith(act.id));
    expect(news?.about).toBe('world');
    expect(news?.importance).toBeLessThanOrEqual(0.75);
  });
  it('leaves days between two of them', () => expect(GAP).toBeGreaterThanOrEqual(3 * DAY));

  it('takes one letter at a time', () => {
    expect(answerAct(act.id, 'object', 'no').ok).toBe(false);
    expect(answerAct(act.id, 'object', 'This rule hits small companies in Kingston first.').ok).toBe(true);
    expect(answerAct(act.id, 'object', 'And another thing about the same rule.').ok).toBe(false);
    expect(actById(act.id)?.answers).toHaveLength(1);
  });
});

describe('who speaks', () => {
  const actor = { real: true, kind: 'public_figure', handles: { x: 'realDonaldTrump' } } as unknown as Actor;
  it('carries the office, the manner and the limits', () => {
    const card = officeCard(actor).join('\n');
    expect(card).toContain('President, United States');
    expect(card).toContain('CAPITALS');
    expect(card).toContain('whom to vote for');
  });
  it('says nothing about people who govern nothing', () => {
    expect(officeCard({ ...actor, handles: { x: 'taylorswift13' } })).toEqual([]);
    expect(officeCard({ ...actor, real: false })).toEqual([]);
  });
  it('lets one know that they answer, and when they stop', () =>
    expect(attentionOf(trump, 'dm')).toMatch(/ignore[\s\S]*blocked/));
});

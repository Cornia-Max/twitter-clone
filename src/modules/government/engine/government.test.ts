import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { isScheduled, pendingTasks, runDueTasks, schedule } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { headlines } from '@/world/headlines';
import { officialOf } from '@/world/governments';
import { attentionOf, officeCard } from '@/world/governments/voice';
import { donate, giftRules, notAllowed, offersIn } from './capital';
import { burden, changesText, feel, reach, service } from './effects';
import { alreadyDone, enact, GAP, numberOf, stepKey, tooThin } from './look';
import { sketchOf } from './sketch';
import { answerAct, heal, startSteps } from './steps';
import { actById, editAct, government, isClosed, statusName, unnumbered } from './state';
import type { Actor } from '@/contracts/actors';
import type { Official } from '@/world/governments';
import type { Act } from './state';

const trump = officialOf('realDonaldTrump') as Official;
const holness = officialOf('AndrewHolnessJM') as Official;
type Answer = Parameters<typeof enact>[1];
const decision: Answer = {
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
  next: 'the comment period closes.',
  effects: [{ on: 'hardware', percent: 40 }],
  duty: null,
  budgetMillions: 12,
  hearingInDays: null,
  announces: false,
  importance: 3
};
const fresh = (change: Partial<Answer> = {}, by = trump): Act =>
  enact(by, { ...decision, title: `${decision.title} ${Math.random()}`, ...change }, clock.now());

const affect = vi.fn();
beforeEach(() => {
  affect.mockClear();
  government.set((s) => void (s.acts = []));
  provide('hq', {
    firms: () => [{ id: 'anthropic', name: 'Anthropic', own: false, since: 0, url: '' }],
    affect
  } as unknown as Parameters<typeof provide<'hq'>>[1]);
});
afterEach(() => vi.useRealTimers());

describe('an act', () => {
  it('stays within what a government can do here', () => {
    const at = clock.now();
    const act = fresh();
    expect(act.inForceAt).toBeGreaterThanOrEqual(at + 60 * DAY);
    expect(act.effects).toEqual([{ on: 'hardware', percent: 25 }]);
    // Only a tender or a subsidy has money to give.
    expect(act.budgetCents).toBeUndefined();
    expect(act.status).toBe('announced');
  });
  it('always comes to an end and always says what is next', () => {
    const act = fresh({ endsInDays: null });
    expect(act.endsAt).toBeGreaterThan(act.inForceAt);
    expect(act.next?.what).toBe('the comment period closes');
    expect(act.next?.at).toBeLessThanOrEqual(act.endsAt ?? 0);
    expect(isScheduled(stepKey(act.id))).toBe(true);
  });
  it('has a number of its own, also when older ones have left the list', () => {
    const first = fresh();
    const second = fresh();
    expect(first.number).toMatch(/^SIM-US-\d{4}-001$/);
    expect(second.number).toMatch(/-002$/);
    expect(numberOf('US', clock.now(), [second])).toMatch(/-003$/);
    expect(second.at).toBeGreaterThan(first.at);
  });
  it('is not decided twice', () => {
    const act = fresh({ title: 'Imposing a tariff on imported data center servers' });
    expect(
      alreadyDone(trump.handle, 'Tariff on imported data center servers', 'Another sentence.', act.at + DAY)
    ).toBe(actById(act.id));
    expect(
      alreadyDone(trump.handle, 'National park roads', 'Money for roads in parks.', act.at)
    ).toBeUndefined();
  });
  it('is news about its subject, not about a file number', () => {
    const act = fresh({
      summary: 'The White House answers SIM-US-2026-001 with a duty on servers (SIM-US-2026-002).'
    });
    const news = headlines.get().items.find(({ url }) => url?.endsWith(act.id));
    expect(news?.title).toBe('The White House answers with a duty on servers');
    expect(news?.importance).toBeLessThanOrEqual(0.75);
    expect(unnumbered('Order No. SIM-US-2026-001: chips')).toBe('Order: chips');
  });
  it('goes back when nobody could work with it', () => {
    expect(tooThin(decision)).toMatch(/whole document[\s\S]*agency/);
    const text = 'word '.repeat(120);
    const fight =
      'Write to the Bureau of Industry and Security with figures on your shipments until January 30, 2027; after that only the Court of International Trade can stop it.';
    expect(tooThin({ ...decision, text, fight })).toBe('');
    expect(tooThin({ ...decision, kind: 'statement' })).toBe('');
  });
  it('collects comments until its last day and decides only then', () => {
    const act = fresh({ kind: 'consultation', concerns: 'ai', inForceDays: 0, endsInDays: 60 });
    expect(act.next?.at).toBe(act.endsAt);
    expect(statusName(act)).toBe('Open');
  });
  it('stays open for replies when it is a statement with a last day', async () => {
    startSteps();
    const act = fresh({ kind: 'statement', inForceDays: 0, endsInDays: 60, effects: [] });
    schedule('government.step', { actId: act.id }, { at: clock.now(), key: stepKey(act.id) });
    runDueTasks(clock.now());
    const next = () => pendingTasks('government.step').find(({ payload }) => payload.actId === act.id);
    await vi.waitFor(() => expect(next()?.at).toBe(act.endsAt));
    expect(isClosed(actById(act.id) as Act)).toBe(false);
  });
  it('leaves days between two of them', () => expect(GAP).toBeGreaterThanOrEqual(3 * DAY));
});

describe('what it changes', () => {
  it('makes machines dearer where it holds, and only while it holds', () => {
    const act = fresh({ inForceDays: 0, effects: [{ on: 'hardware', percent: 10 }] });
    expect(service.factor('hardware', 'US')).toBe(1);
    feel(act, 'in_force', clock.now());
    editAct(act.id, (one) => void (one.status = 'in_force'));
    expect(service.factor('hardware', 'US')).toBeCloseTo(1.1);
    expect(service.factor('hardware', 'JM')).toBe(1);
    const now = actById(act.id) as Act;
    expect(affect).toHaveBeenCalledWith('anthropic', expect.objectContaining({ on: 'costs' }));
    const [, first] = affect.mock.calls[0] as [string, { by: number }];
    feel(now, 'over', clock.now());
    const [, second] = affect.mock.calls[1] as [string, { by: number }];
    // A burden costs, and what it cost comes back when it ends.
    expect(first.by).toBeGreaterThan(0);
    expect(second.by).toBeCloseTo(-first.by);
    expect(actById(act.id)?.felt).toBeUndefined();
  });
  it('reaches companies that sit there, others by the size of the market', () => {
    expect(reach('US', { own: true, country: 'JM' })).toBe(0);
    expect(reach('JM', { own: true, country: 'JM' })).toBe(1);
    expect(reach('EU', { own: true, country: 'DE' })).toBe(1);
    expect(reach('EU', { own: false, country: 'US' })).toBeLessThan(0.5);
    expect(reach('KE', { own: false, country: 'US' })).toBeLessThan(0.05);
  });
  it('is bad for the name of a company when it is a burden, also in worlds from before', () => {
    const act = { ...fresh(), effects: undefined, effect: { on: 'growth' as const, percent: 4 } };
    const [one] = burden(act, { id: 'a', name: 'A', own: false, country: 'US' });
    expect(one).toEqual({ on: 'reputation', by: -0.04 });
  });
  it('is said in words on the page', () =>
    expect(changesText(fresh({ effects: [{ on: 'permits', percent: -20 }] }))[0]).toBe(
      'Building permits and grid connections in the United States will take 20% less time.'
    ));
});

describe('a letter', () => {
  const words = 'This rule hits small companies in Kingston first.';
  it('goes one at a time, in the name the player chose', () => {
    const act = fresh();
    expect(answerAct(act.id, 'object', 'no').ok).toBe(false);
    expect(answerAct(act.id, 'object', words, 'anthropic').ok).toBe(true);
    expect(actById(act.id)?.answers[0].as?.name).toBe('Anthropic');
    expect(answerAct(act.id, 'object', 'And another thing about the same rule.').ok).toBe(false);
    // When nobody ever answers, one may write again.
    editAct(act.id, (one) => void (one.answers[0].lostAt = clock.now()));
    expect(answerAct(act.id, 'object', words, null).ok).toBe(true);
    expect(actById(act.id)?.answers[1].as).toBeUndefined();
  });
  it('is not taken after the last day', () => {
    const act = fresh();
    editAct(act.id, (one) => void (one.endsAt = clock.now() - HOUR));
    expect(isClosed(actById(act.id) as Act)).toBe(true);
    expect(answerAct(act.id, 'object', words).ok).toBe(false);
  });
  it('that was lost in an older world is picked up again, and its act gets an end', () => {
    const act = fresh();
    editAct(act.id, (one) => {
      one.id = 'act_old';
      one.answers = [{ id: 'ans_old', at: one.at, way: 'object', text: words }];
      delete one.endsAt;
      delete one.next;
    });
    heal();
    expect(pendingTasks('government.answer').some(({ payload }) => payload.answerId === 'ans_old')).toBe(
      true
    );
    expect(isScheduled(stepKey('act_old'))).toBe(true);
    expect(actById('act_old')?.endsAt).toBeGreaterThan(clock.now());
  });
});

describe('the capital', () => {
  it('knows who may give to a party', () => {
    // The player of this test lives nowhere, so nowhere at home.
    expect(notAllowed('US', 100)).toContain('30121');
    expect(notAllowed('GB', 20_000)).toBeUndefined();
    expect(notAllowed('GB', 200_000)).toContain('electoral register');
    expect(notAllowed('KE', 100)).toBeTruthy();
    expect(donate('US', 'Nobody', 100, { accountId: 'x' }).ok).toBe(false);
    for (const country of ['US', 'GB', 'CA', 'DE', 'FR', 'JM'])
      expect(giftRules(country)?.parties.length).toBeGreaterThan(1);
  });
  it('has the same two invented people every time', () => {
    const [a, b] = offersIn('JM');
    expect(a.name).not.toBe(b.name);
    expect(offersIn('JM')[0]).toEqual(a);
    expect(a.monthlyCents).toBeLessThan(offersIn('US')[0].monthlyCents);
  });
});

describe('the sketch of a meeting', () => {
  it('says that it is simulated and names nobody', () => {
    const visit = {
      id: 'visit_1',
      kind: 'government.visit',
      title: 'Donald Trump, President',
      place: { name: 'The White House' }
    } as Parameters<typeof sketchOf>[0];
    const svg = sketchOf(visit, 'December 29, 2026');
    expect(svg).toContain('Simulated. Nobody is shown as they look.');
    expect(svg).not.toContain('Trump');
    expect(svg).not.toMatch(/NaN|undefined/);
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
  it('hears what is used up in this talk', () =>
    expect(
      attentionOf(holness, 'dm', [
        { from: 'actor', at: 0, text: 'My friend, Portmore needs work.' },
        { from: 'actor', at: 0, text: 'My friend, tell me about wages.' }
      ])
    ).toContain('"my friend"'));
});

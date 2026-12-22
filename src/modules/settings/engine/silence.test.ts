import { beforeEach, describe, expect, it } from 'vitest';
import { brainState, usage } from '@/brain';
import { notifications } from '@/world/comms';
import { player } from '@/world/player';
import { secrets, settings } from '@/world/settings';
import { sayWhySilent } from './silence';

const spend = (usd: number): void =>
  usage.set((s) => {
    const today = new Date().toLocaleDateString('en-CA');
    s.days = { [today]: { usd, calls: 1, tokensIn: 0, tokensOut: 0, byTask: {} } };
  });
const setup = (setupComplete: boolean): void =>
  player.set((s) => void (s.me = { ...s.me, setupComplete } as NonNullable<typeof s.me>));
const shown = (): string[] => notifications.get().items.map(({ body }) => body);

describe('when nobody can answer', () => {
  beforeEach(() => {
    for (const slice of [notifications, usage, brainState, settings, secrets, player]) slice.reset();
    secrets.set((s) => void (s.anthropicKey = 'sk-ant-test'));
    setup(true);
    sayWhySilent();
  });

  it('says nothing while people can', () => {
    expect(shown()).toEqual([]);
  });

  it('says once that the budget is used up, and takes it back when it is raised', () => {
    spend(1.9);
    sayWhySilent();
    sayWhySilent();
    expect(shown()).toEqual([expect.stringMatching(/budget of \$2\.00 is used up/)]);
    expect(notifications.get().items[0]).toMatchObject({ appId: 'settings', path: '/claude' });
    settings.set((s) => void (s.dailyBudgetUsd = 5));
    sayWhySilent();
    expect(shown()).toEqual([]);
  });

  it('does not come back after it was swiped away, but another reason does', () => {
    spend(2);
    sayWhySilent();
    notifications.reset();
    sayWhySilent();
    expect(shown()).toEqual([]);
    brainState.set((s) => void (s.problem = { kind: 'no_credit', message: '', at: 0 }));
    sayWhySilent();
    expect(shown()).toEqual([expect.stringMatching(/no credit/)]);
  });

  it('stays quiet during the first setup', () => {
    setup(false);
    secrets.reset();
    sayWhySilent();
    expect(shown()).toEqual([]);
  });
});

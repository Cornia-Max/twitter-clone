import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BrainError } from '@/brain';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { accountsState, createAccount, restrictAccount, signOut } from '@/world/accounts';
import { actors } from '@/world/actors';
import { mail, notifications } from '@/world/comms';
import { appeal, appealOf, startDesk } from './desk';
import type { Unsubscribe } from '@/contracts/common';
import type { SimAccount } from '@/contracts/identity';

const json = vi.hoisted(() => vi.fn());
vi.mock('@/brain', () => ({
  brain: { json },
  brainAvailable: () => true,
  BrainError: class extends Error {
    constructor(readonly problem: string) {
      super(problem);
    }
  }
}));

const PLEA = 'A script of mine sent the same mail over and over. It is switched off now.';
const RESTORED = {
  decision: 'reply',
  delayMinutes: 60,
  messages: ['After a review, your account has been restored.'],
  reaction: null,
  memory: null,
  sentimentDelta: 0,
  conduct: 'fine',
  actions: [{ id: 'restore_account', amount: null, text: null }]
};
const settle = async (ms: number): Promise<void> => {
  clock.advance(ms);
  while (runDueTasks(clock.now())) for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0));
};

let alex: SimAccount;
let stops: Unsubscribe[];
beforeEach(async () => {
  [mail, actors, accountsState, notifications].forEach((slice) => slice.reset());
  json.mockReset();
  stops = startDesk();
  alex = await createAccount({ service: 'google', displayName: 'Alex Rivera', email: 'alex@gmail.com' });
  restrictAccount(alex.id, { kind: 'suspended', reason: 'Bulk mail.', label: 'Google' });
});
afterEach(() => stops.forEach((stop) => stop()));

it.each([
  ['nobody is signed in', async () => signOut('google')],
  [
    'a second account is in use',
    async () =>
      void (await createAccount({ service: 'google', displayName: 'Alex', email: 'second@gmail.com' }))
  ]
])('decides about the closed account while %s', async (_, leave) => {
  await leave();
  json.mockResolvedValueOnce(RESTORED);
  appeal(alex.id, PLEA);
  await settle(MINUTE);
  expect(json.mock.lastCall?.[0].prompt).toContain('account alex@gmail.com');
  expect(json.mock.lastCall?.[0].prompt).toContain('restore_account');
  await settle(DAY);
  expect(accountsState.get().accounts[alex.id].restriction).toBeUndefined();
  expect(appealOf(alex.id)).toMatchObject({ status: 'answered', answer: RESTORED.messages[0] });
});

it('gives an appeal back that Claude declines to read', async () => {
  json.mockRejectedValue(new BrainError('refused', 'Declined.'));
  appeal(alex.id, PLEA);
  await settle(MINUTE);
  expect(appealOf(alex.id)).toMatchObject({ status: 'answered', text: PLEA });
  expect(appealOf(alex.id)?.answer).toContain('could not be reviewed');
  await settle(DAY);
  expect(json).toHaveBeenCalledOnce();
});

it('waits out an outage, but not for ever', async () => {
  json.mockRejectedValue(new BrainError('network', 'Offline.'));
  appeal(alex.id, PLEA);
  for (let day = 0; day < 5; day++) await settle(DAY);
  expect(appealOf(alex.id)?.status).toBe('review');
  for (let day = 0; day < 10; day++) await settle(DAY);
  expect(appealOf(alex.id)?.answer).toContain('could not be reviewed');
  expect(pendingTasks('google.appeal')).toHaveLength(0);
});

it('starts a new suspension without the appeal of the last one', async () => {
  json.mockResolvedValueOnce(RESTORED);
  appeal(alex.id, PLEA);
  await settle(MINUTE);
  await settle(DAY);
  expect(appealOf(alex.id)?.status).toBe('answered');
  await settle(DAY);
  restrictAccount(alex.id, { kind: 'suspended', reason: 'Bulk mail again.', label: 'Google' });
  expect(appealOf(alex.id)).toBeUndefined();
  await settle(MINUTE);
  appeal(alex.id, PLEA);
  expect(appealOf(alex.id)?.status).toBe('review');
});

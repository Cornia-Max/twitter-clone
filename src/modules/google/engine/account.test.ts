import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { accountsState, createAccount } from '@/world/accounts';
import { actors, rememberActor } from '@/world/actors';
import { mail, sendEmail } from '@/world/comms';
import { openAccount, money } from '@/world/money';
import { joinOne, membership, ONE_PLANS } from './one';
import { reportedBy } from './reports';
import { receive, startReceiving } from './receive';
import { gmail, storageLimit } from './state';
import { isFull } from './storage';
import { addAlias, addUser, changePlan, monthlyCents, removeUser } from './workspace';
import type { Actor } from '@/contracts/actors';
import type { Email } from '@/contracts/comms';
import type { SimAccount } from '@/contracts/identity';

const { json } = vi.hoisted(() => ({ json: vi.fn() }));
vi.mock('@/brain', () => ({
  brain: { json },
  brainAvailable: () => true,
  BrainError: class extends Error {}
}));

const settle = async (ms: number): Promise<void> => {
  clock.advance(ms);
  while (runDueTasks(clock.now())) for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};
const now = (): SimAccount => accountsState.get().accounts[me.id];
const inbox = (): Email[] => mail.get().items.filter(({ folder }) => folder === 'inbox');

const DANA = {
  id: 'person:dana',
  kind: 'persona',
  name: 'Dana Cole',
  real: false,
  simulatable: true,
  handles: {},
  relation: { sentiment: 0, familiarity: 0 }
} as unknown as Actor;

let me: SimAccount;
let stop: () => void;
beforeEach(async () => {
  [mail, actors, accountsState, gmail, money].forEach((slice) => slice.reset());
  json.mockReset();
  stop = startReceiving();
  me = await createAccount({ service: 'google', displayName: 'Alex Rivera', email: 'alex@gmail.com' });
});
afterEach(() => stop());

describe('mail that was reported', () => {
  const threat = (): Email => {
    const item = sendEmail({
      to: [{ name: '', email: 'sam@example.org' }],
      subject: 'you',
      text: 'I will find you'
    })!;
    reportedBy({ ...item, accountId: me.id }, 'sam@example.org', {
      decision: 'block',
      conduct: 'threatening'
    });
    return item;
  };

  it('is looked at once, hours later, with what was written', async () => {
    threat();
    threat();
    await settle(HOUR);
    expect(json).not.toHaveBeenCalled();
    json.mockResolvedValue({ verdict: 'nothing', reason: '' });
    await settle(20 * HOUR);
    expect(json).toHaveBeenCalledTimes(1);
    expect(json.mock.calls[0][0].prompt).toContain('I will find you');
    expect(now().restriction).toBeFalsy();
  });

  it('ends in a warning by mail, and the next reviewer knows of it', async () => {
    json.mockResolvedValue({ verdict: 'warning', reason: 'It was used to threaten people.' });
    threat();
    await settle(DAY);
    expect(inbox()[0]).toMatchObject({ subject: 'Your Gmail account may be disabled' });
    threat();
    await settle(DAY);
    expect(json.mock.calls[1][0].prompt).toContain('Warnings so far: 1');
  });

  it('closes the account when Google decides so', async () => {
    json.mockResolvedValue({ verdict: 'disable the account', reason: 'It was used to threaten people.' });
    threat();
    await settle(DAY);
    expect(now().restriction).toMatchObject({ kind: 'suspended', reason: 'It was used to threaten people.' });
  });

  it('is nothing when somebody was only rude or uninterested', async () => {
    const item = sendEmail({ to: [{ name: '', email: 'sam@example.org' }], subject: 'hm', text: 'fool' })!;
    reportedBy({ ...item, accountId: me.id }, 'sam@example.org', { decision: 'ignore', conduct: 'abusive' });
    await settle(2 * DAY);
    expect(json).not.toHaveBeenCalled();
  });
});

describe('storage', () => {
  it('grows with Google One, and the smaller plan before ends', () => {
    const bank = openAccount({
      institution: 'chase',
      kind: 'checking',
      name: 'Checking',
      balanceCents: 100_000
    });
    const source = { kind: 'account' as const, accountId: bank.id };
    expect(storageLimit(me)).toBe(15e9);
    expect(joinOne(ONE_PLANS[0], source)).toBeNull();
    expect(storageLimit(me)).toBe(100e9);
    expect(joinOne(ONE_PLANS[1], source)).toBeNull();
    expect(membership()?.plan.storageGb).toBe(200);
    expect(
      Object.values(money.get().subscriptions).filter(({ status }) => status !== 'canceled')
    ).toHaveLength(1);
  });

  it('takes no mail any more when it is full', () => {
    const input = {
      from: { name: 'Sam', email: 'sam@example.org' },
      to: { name: '', email: 'alex@gmail.com' },
      subject: 'Files',
      text: 'here'
    };
    expect(receive(input)).not.toBeNull();
    mail.set((s) => {
      s.items[0].attachments = [
        { id: 'a', name: 'a.zip', mime: 'application/zip', sizeBytes: 15e9, url: 'vfs:mail:/a.zip' }
      ];
    });
    expect(isFull(me)).toBe(true);
    expect(receive(input)).toBeNull();
    expect(mail.get().items).toHaveLength(1);
  });
});

describe('a company at Google', () => {
  beforeEach(() =>
    gmail.set((s) => {
      s.workspaces.w = {
        id: 'w',
        domain: 'acme.dev',
        organisation: 'Acme',
        plan: 'starter',
        adminEmail: 'alex@acme.dev',
        accountId: me.id,
        subscriptionId: 'none',
        createdAt: clock.now()
      };
    })
  );

  it('pays for every user, who then has a real address', () => {
    const one = monthlyCents(gmail.get().workspaces.w);
    const dana = rememberActor(DANA);
    expect(addUser('w', dana.id, 'dana')).toBeNull();
    expect(actors.get().byId[dana.id].handles.email).toBe('dana@acme.dev');
    expect(monthlyCents(gmail.get().workspaces.w)).toBe(2 * one);
    expect(addAlias('w', 'dana')).toContain('taken');
    removeUser('w', dana.id);
    expect(actors.get().byId[dana.id].handles.email).toBeUndefined();
    changePlan('w', 'standard');
    expect(monthlyCents(gmail.get().workspaces.w)).toBeGreaterThan(one);
  });

  it('has further addresses that reach the same mailbox', () => {
    expect(addAlias('w', 'press')).toBeNull();
    expect(gmail.get().workspaces.w.aliases).toEqual(['press@acme.dev']);
    expect(addAlias('w', 'postmaster')).toContain('reserved');
  });
});

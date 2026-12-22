import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, WEEK } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import {
  accountsState,
  createAccount,
  currentAccount,
  restrictAccount,
  restrictionOf,
  signOut
} from './accounts';
import { actors, addStrike, getActor, strikesOf } from './actors';
import { actorAtDesk, askDesk, carryOut, deskFor, openDesk } from './desks';
import type { Desk } from './desks';
import type { Conduct } from '@/contracts/actors';
import type { Restriction, SimAccount } from '@/contracts/identity';

const json = vi.hoisted(() => vi.fn());
vi.mock('@/brain', () => ({ brain: { json } }));

const answer = (
  text: string,
  options: {
    conduct?: Conduct;
    actions?: { id: string; amount: number | null; text: string | null }[];
  } = {}
) => ({
  decision: 'reply',
  delayMinutes: 60,
  messages: [text],
  reaction: null,
  memory: null,
  sentimentDelta: 0,
  conduct: options.conduct ?? 'fine',
  actions: options.actions ?? []
});

const ACTOR = 'org:testcloud.example';
const mail = (text: string) => ({
  channel: 'email' as const,
  transcript: [{ from: 'player' as const, text, at: clock.now() }]
});

let limit = 80;
const desk: Desk = {
  id: 'testcloud.support',
  org: 'TestCloud',
  addresses: ['support@testcloud.example', 'testcloud.example'],
  role: 'customer support',
  service: 'testcloud',
  facts: () => `spend limit $${limit}/hr`,
  abilities: () => [
    {
      id: 'raise_limit',
      what: 'raise the hourly spend limit; amount in dollars, at most 500',
      allow: ({ amount = 0 }) => (amount > limit && amount <= 500 ? true : 'the most possible is $500/hr'),
      run: ({ amount = 0 }) => {
        limit = amount;
        return `Limit raised to $${amount}/hr.`;
      }
    }
  ]
};

let close: () => void;
beforeEach(async () => {
  json.mockReset();
  actors.reset();
  accountsState.reset();
  limit = 80;
  close = openDesk(desk);
  await createAccount({ service: 'testcloud', displayName: 'Alex', username: 'alex' });
});
afterEach(() => close());

describe('company desks', () => {
  it('answers for exact addresses before domains', () => {
    const closeSales = openDesk({ ...desk, id: 'testcloud.sales', addresses: ['sales@testcloud.example'] });
    expect(deskFor('Sales@TestCloud.example')?.id).toBe('testcloud.sales');
    expect(deskFor('anyone@testcloud.example')?.id).toBe('testcloud.support');
    expect(deskFor('x@mail.testcloud.example')?.id).toBe('testcloud.support');
    expect(deskFor('x@nottestcloud.example')).toBeUndefined();
    closeSales();
  });

  it('leaves what is written to other departments to whoever sits there', () => {
    expect(deskFor('help@testcloud.example')?.id).toBe('testcloud.support');
    for (const mailbox of ['partnerships', 'press', 'legal'])
      expect(deskFor(`${mailbox}@testcloud.example`)).toBeUndefined();
  });

  it('does what it decided only when the answer arrives', async () => {
    json.mockResolvedValueOnce(
      answer('You now have $300/hr.', { actions: [{ id: 'raise_limit', amount: 300, text: null }] })
    );
    const { messages, actions } = await askDesk(
      desk,
      mail('We need more GPUs for a paid pilot, numbers below.')
    );
    expect(messages).toEqual(['You now have $300/hr.']);
    expect(limit).toBe(80);
    expect(await carryOut(actions)).toEqual(['Limit raised to $300/hr.']);
    expect(limit).toBe(300);
  });

  it('never says something was done that could not be done', async () => {
    json
      .mockResolvedValueOnce(
        answer('Done, $5,000/hr!', { actions: [{ id: 'raise_limit', amount: 5000, text: null }] })
      )
      .mockResolvedValueOnce(answer('The most we can do is $500/hr.'));
    const { messages, actions } = await askDesk(desk, mail('Give me $5,000/hr'));
    expect(messages).toEqual(['The most we can do is $500/hr.']);
    expect(actions).toEqual([]);
    expect(json).toHaveBeenCalledTimes(2);
    expect(json.mock.calls[1][0].prompt).toContain('the most possible is $500/hr');
  });

  it('loses patience, suspends the account, and can take it back', async () => {
    json.mockResolvedValue(answer('We already answered this.', { conduct: 'pointless' }));
    await askDesk(desk, mail('hi'));
    expect(json.mock.calls[0][0].prompt).not.toContain('suspend_account');
    for (let i = 0; i < 4; i++) await askDesk(desk, mail('hi again'));

    json.mockResolvedValueOnce(
      answer('Your account is suspended.', {
        conduct: 'abusive',
        actions: [{ id: 'suspend_account', amount: null, text: 'Repeated abuse of support.' }]
      })
    );
    const { actions } = await askDesk(desk, mail('you are all useless'));
    expect(json.mock.lastCall?.[0].prompt).toContain('almost gone after repeated bad behaviour');
    expect(restrictionOf('testcloud')).toBeNull();
    await carryOut(actions);
    expect(restrictionOf('testcloud')).toMatchObject({
      kind: 'suspended',
      reason: 'Repeated abuse of support.'
    });

    json.mockResolvedValueOnce(
      answer('We have restored it.', { actions: [{ id: 'restore_account', amount: null, text: null }] })
    );
    const appeal = await askDesk(desk, mail('I am sorry, that was out of line. It will not happen again.'));
    await carryOut(appeal.actions);
    expect(restrictionOf('testcloud')).toBeNull();
  });
});

describe('the account of a case', () => {
  let alex: SimAccount;
  const suspend = (): void =>
    restrictAccount(alex.id, { kind: 'suspended', reason: 'Abuse.', label: 'TestCloud' });
  const restrictionOn = (account: SimAccount): Restriction | undefined =>
    accountsState.get().accounts[account.id].restriction;
  const newLogin = (): Promise<SimAccount> =>
    createAccount({ service: 'testcloud', displayName: 'Alex', username: 'alex2' });
  const restore = answer('We have restored it.', {
    actions: [{ id: 'restore_account', amount: null, text: null }]
  });
  beforeEach(() => {
    const account = currentAccount('testcloud');
    if (!account) throw new Error('no account');
    alex = account;
  });

  it('is found when the player signed out before writing', async () => {
    suspend();
    signOut('testcloud');
    json.mockResolvedValueOnce(restore);
    const { actions } = await askDesk(desk, mail('I am sorry, it will not happen again.'));
    expect(json.mock.lastCall?.[0].prompt).toContain('restore_account');
    expect(await carryOut(actions)).toEqual(['The TestCloud account works again.']);
    expect(restrictionOn(alex)).toBeUndefined();
  });

  it('stays the same when the player signs out while they wait for the answer', async () => {
    suspend();
    json.mockResolvedValueOnce(restore);
    const { actions } = await askDesk(desk, mail('I am sorry, it will not happen again.'));
    signOut('testcloud');
    await newLogin();
    await carryOut(actions);
    expect(restrictionOn(alex)).toBeUndefined();
  });

  it('is the one that behaved badly, not the one in use by then', async () => {
    json.mockResolvedValueOnce(answer('Please stop.', { conduct: 'threatening' })).mockResolvedValueOnce(
      answer('Your account is suspended.', {
        actions: [{ id: 'suspend_account', amount: null, text: 'Threats.' }]
      })
    );
    await askDesk(desk, mail('I know where you live'));
    const { actions } = await askDesk(desk, mail('You will see'));
    const other = await newLogin();
    await carryOut(actions);
    expect(restrictionOn(alex)?.reason).toBe('Threats.');
    expect(restrictionOn(other)).toBeUndefined();
  });

  it('is the one a form names', async () => {
    suspend();
    const other = await newLogin();
    const facts = vi.fn((account?: SimAccount) => `login ${account?.username}`);
    json.mockResolvedValueOnce(restore);
    const { actions } = await askDesk(
      { ...desk, facts },
      { ...mail('Please look again.'), accountId: alex.id }
    );
    expect(json.mock.lastCall?.[0].prompt).toContain('In their system: login alex\n');
    await carryOut(actions);
    expect(restrictionOn(alex)).toBeUndefined();
    expect(currentAccount('testcloud')?.id).toBe(other.id);
  });

  it('is looked up again for answers that were saved without it', async () => {
    suspend();
    await carryOut([{ deskId: desk.id, abilityId: 'restore_account', args: {} }]);
    expect(restrictionOn(alex)).toBeUndefined();
  });
});

it('is the company of the directory, also when its service has another address', () => {
  const close = openDesk({
    id: 'other-address',
    org: 'Spheron',
    addresses: ['support@spheron.ai', 'spheron.ai'],
    policy: '',
    records: () => ''
  } as never);
  expect(actorAtDesk('support@spheron.ai')?.id).toBe('org:spheron.network');
  close();
});

it('forgives with time', async () => {
  json.mockResolvedValue(answer('Hello'));
  await askDesk(desk, mail('hello'));
  addStrike(ACTOR, 'threatening');
  const actor = getActor(ACTOR);
  if (!actor) throw new Error('the desk has no actor');
  expect(strikesOf(actor)).toBeCloseTo(5, 1);
  expect(strikesOf(actor, clock.now() + 2 * WEEK)).toBeCloseTo(1.25, 1);
});

it('ends a temporary restriction by itself', () => {
  const account = currentAccount('testcloud');
  if (!account) throw new Error('no account');
  restrictAccount(account.id, {
    kind: 'limited',
    reason: 'Unusual activity.',
    until: clock.now() + DAY,
    label: 'TestCloud'
  });
  expect(restrictionOf('testcloud')?.kind).toBe('limited');
  clock.advance(DAY + 1);
  runDueTasks(clock.now());
  expect(restrictionOf('testcloud')).toBeNull();
});

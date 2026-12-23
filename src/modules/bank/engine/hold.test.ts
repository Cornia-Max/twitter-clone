import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { slices } from '@/kernel/slice';
import { actors } from '@/world/actors';
import { mail, sms } from '@/world/comms';
import { credit, money } from '@/world/money';
import { player } from '@/world/player';
import { isTaken } from '@/world/autopilot/registry';
import { kindOfCall } from '@/world/ringing';
import { DEPOSIT_PRODUCTS, openDeposit } from './accounts';
import { answerHold, heldAtDesk, onHoldReply } from './hold';
import { startBank } from './index';
import { paymentOf, submitPayment } from './payments';
import { bank } from './state';
import type { MoneyAccount } from '@/contracts/money';
import type { Payment } from './types';

vi.mock('@/brain', () => ({
  brain: { json: vi.fn() },
  brainAvailable: () => true,
  BrainError: class extends Error {}
}));
provide('calls', { ring: () => undefined, dial: () => null });

let checking: MoneyAccount;
let stops: (() => void)[] = [];
beforeEach(() => {
  for (const slice of [money, bank, sms, mail, player, actors]) slice.reset();
  slices.importAll({ scheduler: { tasks: {} } });
  vi.useFakeTimers({ now: Date.UTC(2026, 5, 1, 16), toFake: ['Date'] });
  player.set((s) => {
    s.me = {
      firstName: 'Alex',
      lastName: 'Rivera',
      birthday: '1996-02-02',
      phone: '(415) 555-0142',
      carrier: 'T-Mobile',
      home: {
        lat: 37.77,
        lon: -122.42,
        city: 'San Francisco',
        region: 'California',
        country: 'United States',
        countryCode: 'US',
        timezone: 'America/Los_Angeles'
      },
      startingCapitalCents: 0,
      createdAt: Date.now(),
      setupComplete: true
    };
  });
  checking = openDeposit(DEPOSIT_PRODUCTS[0]);
  credit({ accountId: checking.id, amountCents: 50_000_000, merchant: 'Seed', category: 'transfer' });
  stops = startBank();
});
afterEach(() => {
  stops.forEach((stop) => stop());
  vi.useRealTimers();
});
const left = (): number => money.get().accounts[checking.id].balanceCents;
const wire = (payee: string, dollars: number): Payment => {
  const sent = submitPayment({
    kind: 'wire',
    fromId: checking.id,
    payee,
    detail: `Bank, ...${payee.length}`,
    amountCents: dollars * 100,
    feeCents: 0
  });
  if (typeof sent === 'string') throw new Error(sent);
  return sent;
};

describe('a large payment to somebody new', () => {
  it('stays in the account until the holder has said yes, in a world where nobody knows the bank yet', () => {
    const p = wire('Nordlicht GmbH', 90_000);
    expect(p.held?.why).toContain('Nordlicht GmbH');
    expect(left()).toBe(50_000_000);
    answerHold(p.id, true);
    runDueTasks(clock.now());
    expect(paymentOf(p.id)).toMatchObject({ status: 'sent' });
    expect(left()).toBe(41_000_000);
    // The next one to them is nothing new.
    expect(wire('Nordlicht GmbH', 80_000).held).toBeUndefined();
  });

  it('is stopped with a no, on the phone or by text, and no money leaves', () => {
    const first = wire('Somebody', 90_000);
    kindOfCall({ kind: 'bank.hold', ref: first.id })
      ?.abilities?.(first.id, [])
      .find(({ id }) => id === 'stop_payment')
      ?.run({});
    expect(paymentOf(first.id)?.status).toBe('canceled');
    const second = wire('Somebody Else', 60_000);
    kindOfCall({ kind: 'bank.hold', ref: second.id })?.over?.(second.id, {
      actorId: '',
      met: false,
      lines: []
    });
    expect(sms.get().messages.at(-1)?.body).toContain('Reply YES');
    expect(onHoldReply('no')).toBe(true);
    expect(paymentOf(second.id)?.status).toBe('canceled');
    expect(left()).toBe(50_000_000);
    expect(onHoldReply('yes')).toBe(false);
  });

  it('is not made of ordinary ones', () => {
    expect(wire('Landlord', 4_000).held).toBeUndefined();
  });
});

it('can also be settled by whoever answers the number on the card', async () => {
  expect(heldAtDesk()).toBeUndefined();
  const p = wire('Nordlicht GmbH', 90_000);
  const desk = heldAtDesk();
  expect(desk?.facts).toContain('Nordlicht GmbH');
  await desk?.abilities.find(({ id }) => id === 'stop_payment')?.run({});
  expect(paymentOf(p.id)?.status).toBe('canceled');
  expect(heldAtDesk()).toBeUndefined();
});

it('is never answered by Autopilot in a text: only the player knows whether it was them', () => {
  expect(isTaken('messages', '28107')).toBe(true);
  expect(isTaken('messages', '+1 (360) 555-0131')).toBe(false);
});

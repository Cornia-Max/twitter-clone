import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { createAccount, accountsState } from './accounts';
import {
  agreements,
  COURT_COSTS,
  getAgreement,
  meetObligation,
  offerAgreement,
  payClaim,
  signAgreement
} from './agreements';
import { mail } from './comms';
import { money, openAccount } from './money';
import type { AgreementEvent } from '@/contracts/agreements';

let events: AgreementEvent[];
let accountId: string;

/** The player closes the world and comes back: everything overdue runs, in order. */
async function away(ms: number): Promise<void> {
  clock.advance(ms);
  while (runDueTasks(clock.now())) await Promise.resolve();
}

const offer = (options: { everyMs?: number; endsAt?: number } = {}) =>
  offerAgreement({
    kind: 'sponsorship',
    title: 'Sponsored post',
    counterpartyId: 'org:acme',
    counterpartyName: 'Acme',
    text: 'One post about the kettle.',
    obligations: [
      { by: 'player', text: 'Publish one post', dueAt: clock.now() + 3 * DAY, everyMs: options.everyMs }
    ],
    penaltyCents: 200_000,
    owner: 'x',
    expiresAt: clock.now() + 2 * DAY,
    endsAt: options.endsAt
  });

beforeEach(async () => {
  agreements.reset();
  money.reset();
  mail.reset();
  accountsState.reset();
  await createAccount({ service: 'google', displayName: 'Alex', email: 'alex@gmail.com' });
  accountId = openAccount({
    kind: 'checking',
    institution: 'chase',
    name: 'Checking',
    balanceCents: 1_000_000
  }).id;
  events = [];
  bus.on('agreement.changed', ({ event }) => void events.push(event));
});
afterEach(() => bus.clear());

describe('contracts', () => {
  it('completes when everything was done', () => {
    const { id, obligations } = offer();
    signAgreement(id, 'Alex Rivera');
    meetObligation(id, obligations[0].id);
    expect(getAgreement(id)?.status).toBe('completed');
    expect(events).toEqual(['offered', 'signed', 'met', 'completed']);
  });

  it('cannot be signed after it expired', async () => {
    const { id } = offer();
    await away(3 * DAY);
    expect(signAgreement(id, 'Alex Rivera')).toBeNull();
    expect(getAgreement(id)?.status).toBe('expired');
  });

  it('gives time to put a missed deadline right', async () => {
    const { id, obligations } = offer();
    signAgreement(id, 'Alex Rivera');
    await away(4 * DAY);
    expect(getAgreement(id)?.obligations[0].status).toBe('missed');
    expect(mail.get().items[0].subject).toContain('Notice of default');
    meetObligation(id, obligations[0].id);
    await away(60 * DAY);
    expect(getAgreement(id)).toMatchObject({ status: 'completed' });
    expect(money.get().accounts[accountId].balanceCents).toBe(1_000_000);
  });

  it('goes from breach to court to a levy while the player is away, once', async () => {
    const { id } = offer();
    const signedAt = clock.now();
    signAgreement(id, 'Alex Rivera');
    await away(90 * DAY);
    expect(events).toEqual(['offered', 'signed', 'missed', 'breached', 'sued', 'claim_closed']);
    expect(getAgreement(id)).toMatchObject({ status: 'breached', claim: { status: 'levied' } });
    expect(money.get().accounts[accountId].balanceCents).toBe(1_000_000 - 200_000 - COURT_COSTS);
    // Stamped with the day it happened, not the day the player came back.
    expect(money.get().txns[0].at - signedAt).toBeCloseTo((3 + 5 + 14 + 21) * DAY + 4 * HOUR, -4);
    await away(90 * DAY);
    expect(money.get().txns.filter(({ ref }) => ref === `agreement:${id}`)).toHaveLength(1);
  });

  it('is over when the claim is paid', async () => {
    const { id } = offer();
    signAgreement(id, 'Alex Rivera');
    await away(9 * DAY);
    expect(getAgreement(id)?.claim?.status).toBe('open');
    expect(payClaim(id, { accountId }).ok).toBe(true);
    await away(90 * DAY);
    expect(getAgreement(id)?.claim?.status).toBe('paid');
    expect(money.get().accounts[accountId].balanceCents).toBe(800_000);
  });

  it('repeats what is due every week until the contract ends', async () => {
    const { id, obligations } = offer({ everyMs: 7 * DAY, endsAt: clock.now() + 12 * DAY });
    signAgreement(id, 'Alex Rivera');
    meetObligation(id, obligations[0].id);
    expect(getAgreement(id)?.obligations[0].status).toBe('open');
    await away(4 * DAY);
    expect(getAgreement(id)?.obligations[0].status).toBe('open');
    meetObligation(id, obligations[0].id);
    await away(9 * DAY);
    expect(getAgreement(id)?.status).toBe('completed');
  });
});

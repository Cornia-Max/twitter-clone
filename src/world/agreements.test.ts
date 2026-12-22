import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY, MINUTE, HOUR } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { createAccount, accountsState } from './accounts';
import {
  agreements,
  claimBreach,
  COURT_COSTS,
  demandPerformance,
  extendObligation,
  getAgreement,
  giveNotice,
  meetObligation,
  offerAgreement,
  offerSettlement,
  payClaim,
  payObligation,
  payOwed,
  reopenObligation,
  signAgreement,
  waiveObligation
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

  it('ends for breach, not by itself, when something is still in default', async () => {
    const { id } = offer({ endsAt: clock.now() + 5 * DAY });
    signAgreement(id, 'Alex Rivera');
    await away(6 * DAY);
    expect(getAgreement(id)).toMatchObject({ status: 'breached', brokenBy: 'player' });
  });

  it('accepts less when a settlement was offered', async () => {
    const { id } = offer();
    signAgreement(id, 'Alex Rivera');
    await away(9 * DAY);
    expect(offerSettlement(id, 'claim', 50_000, 'Acme would take $500')).toBe(true);
    payClaim(id, { accountId });
    expect(getAgreement(id)?.claim?.status).toBe('settled');
    expect(money.get().accounts[accountId].balanceCents).toBe(950_000);
  });
});

describe('duties that depend on each other', () => {
  const chain = () =>
    offerAgreement({
      kind: 'sponsorship',
      title: 'Three posts',
      counterpartyId: 'org:acme',
      counterpartyName: 'Acme',
      text: '',
      obligations: [
        { by: 'player', text: 'Post every week', dueInMs: 7 * DAY, everyMs: 7 * DAY, times: 2 },
        {
          by: 'counterparty',
          text: 'Pay for each post',
          after: { index: 0, ms: 10 * DAY },
          check: { kind: 'payment', amountCents: 10_000 }
        }
      ],
      owner: 'deals'
    });

  it('gives the player their full time when the other side did its part during a skip', () => {
    const { id } = offerAgreement({
      kind: 'sponsorship',
      title: 'After the test',
      counterpartyId: 'org:acme',
      counterpartyName: 'Acme',
      text: '',
      obligations: [
        { by: 'counterparty', text: 'Test it', dueInMs: 3 * DAY },
        { by: 'player', text: 'Pay', after: { index: 0, ms: DAY } }
      ],
      owner: 'deals'
    });
    signAgreement(id, 'Alex Rivera');
    meetObligation(id, getAgreement(id)!.obligations[0].id, undefined, { at: clock.now() - 4 * DAY });
    expect(getAgreement(id)?.obligations[1].dueAt).toBeCloseTo(clock.now() + DAY, -4);
  });

  it('counts deadlines from the signature and pays for every delivery', async () => {
    const { id } = chain();
    await away(20 * DAY);
    signAgreement(id, 'Alex Rivera');
    const [post, pay] = getAgreement(id)!.obligations;
    expect(post.dueAt).toBeCloseTo(clock.now() + 7 * DAY, -4);
    expect(pay.dueAt).toBeUndefined();

    meetObligation(id, post.id);
    expect(getAgreement(id)?.obligations[1].dueAt).toBeCloseTo(clock.now() + 10 * DAY, -4);
    await away(3 * DAY);
    meetObligation(id, post.id);
    // Two posts are up, none was paid: the second payment waits behind the first.
    meetObligation(id, pay.id);
    expect(getAgreement(id)).toMatchObject({ status: 'signed', paid: { byCounterparty: 10_000 } });
    expect(getAgreement(id)?.obligations[1]).toMatchObject({ status: 'open', done: 1 });
    meetObligation(id, pay.id);
    expect(getAgreement(id)).toMatchObject({ status: 'completed', paid: { byCounterparty: 20_000 } });
  });

  it('lets the other side waive or extend', async () => {
    const { id } = chain();
    signAgreement(id, 'Alex Rivera');
    const [post] = getAgreement(id)!.obligations;
    await away(8 * DAY);
    expect(getAgreement(id)?.obligations[0].status).toBe('missed');
    extendObligation(id, post.id, clock.now() + 30 * DAY);
    await away(20 * DAY);
    expect(getAgreement(id)).toMatchObject({ status: 'signed' });
    waiveObligation(id, post.id);
    expect(getAgreement(id)?.obligations[1].dueAt).toBeDefined();
  });

  it('opens a duty again when the evidence disappears', async () => {
    const { id, obligations } = offer({ endsAt: clock.now() + 60 * DAY });
    signAgreement(id, 'Alex Rivera');
    meetObligation(id, obligations[0].id, undefined, { evidence: 'post:1' });
    reopenObligation(id, obligations[0].id, 'The post was deleted.');
    expect(getAgreement(id)?.obligations[0].status).toBe('missed');
    await away(6 * DAY);
    expect(getAgreement(id)?.status).toBe('breached');
  });
});

describe('when the other side does not deliver', () => {
  const supply = (more: object = {}) =>
    offerAgreement({
      kind: 'supply',
      title: 'Two cards',
      counterpartyId: 'org:acme',
      counterpartyName: 'Acme',
      text: '',
      obligations: [
        {
          by: 'player',
          text: 'Pay in advance',
          dueInMs: DAY,
          check: { kind: 'payment', amountCents: 300_000 }
        },
        {
          by: 'counterparty',
          text: 'Deliver two cards',
          dueInMs: 5 * DAY,
          check: { kind: 'hardware', skuId: 'rtx-5090', quantity: 2 }
        }
      ],
      counterPenaltyCents: 100_000,
      owner: 'deals',
      ...more
    });

  it('gives the player a deadline to set, then a refund with damages', async () => {
    const { id, obligations } = supply();
    signAgreement(id, 'Alex Rivera');
    expect(payObligation(id, obligations[0].id, { accountId }).ok).toBe(true);
    expect(demandPerformance(id, obligations[1].id)).toBeNull(); // not late yet
    await away(6 * DAY);
    // They get a moment to say what they did while the player was away.
    expect(getAgreement(id)?.obligations[1].status).toBe('open');
    await away(5 * MINUTE);
    expect(getAgreement(id)?.obligations[1].status).toBe('missed');
    expect(getAgreement(id)?.status).toBe('signed'); // nothing happens by itself
    expect(demandPerformance(id, obligations[1].id)).toBeCloseTo(clock.now() + 5 * DAY, -4);
    await away(6 * DAY);
    claimBreach(id, 'The cards never came');
    expect(getAgreement(id)).toMatchObject({
      status: 'breached',
      brokenBy: 'counterparty',
      owed: { amountCents: 400_000, status: 'open' }
    });
    expect(getAgreement(id)?.claim).toBeUndefined();
    expect(payOwed(id, 350_000)).toBe(true);
    expect(getAgreement(id)?.owed?.status).toBe('settled');
    expect(money.get().accounts[accountId].balanceCents).toBe(1_000_000 - 300_000 + 350_000);
  });

  it('can be ended early with notice only where the contract says so', async () => {
    const strict = supply();
    signAgreement(strict.id, 'Alex Rivera');
    expect(giveNotice(strict.id, 'player')).toBe(false);
    const loose = supply({ noticeMs: 3 * DAY, termMs: 300 * DAY, obligations: [] });
    signAgreement(loose.id, 'Alex Rivera');
    expect(giveNotice(loose.id, 'counterparty')).toBe(true);
    await away(4 * DAY);
    expect(getAgreement(loose.id)?.status).toBe('terminated');
  });

  it('keeps a signed contract in force until its new version is signed', () => {
    const first = supply();
    signAgreement(first.id, 'Alex Rivera');
    const second = supply({ previousId: first.id });
    expect(getAgreement(first.id)?.status).toBe('signed');
    const third = supply({ previousId: second.id });
    expect(getAgreement(second.id)?.status).toBe('withdrawn');
    expect(signAgreement(second.id, 'Alex Rivera')).toBeNull();
    signAgreement(third.id, 'Alex Rivera');
    expect(getAgreement(third.id)?.status).toBe('signed');
    expect(getAgreement(first.id)?.status).toBe('terminated');
  });

  it('forgets that something was late when it turns out to have arrived in time', async () => {
    const { id, obligations } = offer();
    signAgreement(id, 'Alex Rivera');
    const { dueAt = 0 } = obligations[0];
    await away(3 * DAY + MINUTE);
    const lines = (): string[] => getAgreement(id)?.log.map(({ text }) => text) ?? [];
    expect(lines()).toContain('Not done in time: Publish one post');
    meetObligation(id, obligations[0].id, undefined, { at: dueAt - HOUR });
    expect(lines()).not.toContain('Not done in time: Publish one post');
    expect(getAgreement(id)?.status).toBe('completed');
  });
});

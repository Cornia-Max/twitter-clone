import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY } from '@/kernel/clock';
import { bus } from '@/kernel/bus';
import { pendingTasks, cancelTask, runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { heldBy, moveByHand } from '@/kernel/time';
import { invoicesDue } from '@/world/account-desk/bills';
import { customers, fileOf, openFile } from '@/world/account-desk/files';
import { payInvoice } from '@/world/account-desk/settle';
import { agreements, signAgreement } from '@/world/agreements';
import { mail } from '@/world/comms';
import { openDesk } from '@/world/desks';
import { money, openAccount } from '@/world/money';
import {
  estimate,
  giveNotice,
  readReservation,
  readWish,
  reservationChanges,
  reservations,
  spheronActor,
  startReservations
} from './reserve';

vi.mock('@/mirror', () => ({ mirror: { faviconUrl: () => '' } }));

const cluster = {
  openCluster: vi.fn(() => []),
  pauseCluster: vi.fn(),
  resumeCluster: vi.fn(),
  closeCluster: vi.fn(),
  listPrices: () => [{ skuId: 'h100-sxm', hourlyCents: 250 }]
};
const pass = async (ms: number): Promise<void> => {
  for (let done = 0; done < ms; done += DAY) {
    clock.advance(Math.min(DAY, ms - done));
    runDueTasks(clock.now());
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};
const start = (days: number): string => new Date(clock.now() + days * DAY).toISOString().slice(0, 10);
const [the] = [() => Object.values(reservations.get().items)[0]];
let stops: (() => void)[] = [];
let accountId: string;

beforeEach(async () => {
  // A reservation starts at nine in the morning: whether that is still to come today must not depend on when this runs.
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 23, 8), toFake: ['Date'] });
  for (const slice of [customers, reservations, agreements, mail, money]) slice.reset();
  for (const kind of [
    'spheron.cluster.unpaid',
    'spheron.cluster.deposit',
    'spheron.cluster.start',
    'spheron.cluster.month',
    'spheron.cluster.end',
    'spheron.cluster.settle'
  ] as const)
    for (const { id } of pendingTasks(kind)) cancelTask(id);
  Object.values(cluster).forEach((fn) => 'mockClear' in fn && fn.mockClear());
  provide('cloud', cluster as never);
  provide('compute', {
    skus: () => [{ id: 'h100-sxm', name: 'H100 SXM' }],
    sku: () => ({ id: 'h100-sxm', name: 'H100 SXM' }),
    offers: async () => [],
    regions: () => [{ id: 'us-tx' }]
  } as never);
  stops = [
    openDesk({ id: 's', org: 'Spheron', addresses: ['support@spheron.ai'], role: 'support' }),
    ...startReservations()
  ];
  accountId = openAccount({
    kind: 'checking',
    institution: 'chase',
    name: 'Business',
    balanceCents: 5_000_000_000
  }).id;
  openFile(spheronActor()!, '1,024 GPUs');
  const [send] = reservationChanges();
  const args = {
    amount: 2,
    text: `1,024x h100-sxm, start ${start(10)}, 3 months, deposit $1,200,000, notice 30 days`
  };
  expect(send.allow?.(args)).toBe(true);
  await send.run(args);
});
afterEach(() => {
  stops.forEach((stop) => stop());
  vi.useRealTimers();
});

describe('a reserved cluster', () => {
  it('says what is missing in the terms', () => {
    expect(readReservation('1024x h100-sxm, 12 months')).toContain('start');
    expect(
      reservationChanges()[0].allow?.({ amount: 0.5, text: `64x h100-sxm, start ${start(3)}, 1 month` })
    ).toContain('below cost');
  });

  it('goes from the contract over the deposit to machines on the start date', async () => {
    expect(the()).toMatchObject({ status: 'contract', gpuCount: 1024, depositCents: 120_000_000 });
    signAgreement(the().agreementId, 'Alex Rivera');
    expect(the().status).toBe('deposit');
    const actorId = spheronActor()!;
    const [deposit] = fileOf(actorId)!.invoices;
    expect(payInvoice(actorId, deposit.id, { accountId })).toEqual({ ok: true });
    expect(the().status).toBe('held');
    expect(fileOf(actorId)?.bookings).toHaveLength(1);
    expect(cluster.openCluster).not.toHaveBeenCalled();
    await pass(11 * DAY);
    expect(the().status).toBe('running');
    expect(cluster.openCluster).toHaveBeenCalledWith(
      expect.objectContaining({ gpuCount: 1024, skuId: 'h100-sxm' })
    );
    // 1,024 GPUs at $2 for 30 days.
    expect(fileOf(actorId)?.invoices[1]).toMatchObject({ kind: 'invoice', amountCents: 147_456_000 });
  });

  it('is switched off a week after an unpaid invoice was due, and comes back when it is paid', async () => {
    signAgreement(the().agreementId, 'Alex Rivera');
    const actorId = spheronActor()!;
    payInvoice(actorId, fileOf(actorId)!.invoices[0].id, { accountId });
    await pass(26 * DAY);
    expect(the().status).toBe('suspended');
    payInvoice(actorId, fileOf(actorId)!.invoices[1].id, { accountId });
    expect(cluster.resumeCluster).toHaveBeenCalled();
    expect(the().status).toBe('running');
  });

  it('makes room for a bigger contract while the deposit is still open', async () => {
    signAgreement(the().agreementId, 'Alex Rivera');
    const [send] = reservationChanges();
    const same = `1024x h100-sxm, start ${start(10)}, 3 months, deposit $1200000`;
    expect(send.allow?.({ amount: 2, text: same })).toContain('signed already');
    const bigger = { amount: 2, text: `2048x h100-sxm, start ${start(12)}, 3 months, deposit $2000000` };
    expect(send.allow?.(bigger)).toBe(true);
    await send.run(bigger);
    const next = Object.values(reservations.get().items).find((r) => r.gpuCount === 2048)!;
    expect(the().status).toBe('deposit');
    signAgreement(next.agreementId, 'Alex Rivera');
    expect(the().status).toBe('ended');
    const invoices = fileOf(spheronActor()!)!.invoices;
    expect(invoices.map(({ status }) => status)).toEqual(['cancelled', 'open']);
  });

  it('never asks more for each GPU because somebody takes more of them', () => {
    const [send] = reservationChanges();
    const wish = (count: number) => ({
      amount: 2.3,
      text: `${count}x h100-sxm, start ${start(10)}, 3 months, deposit $100000, notice 30 days`
    });
    expect(send.what).toContain('1024x h100-sxm for 3 months at $2.00');
    expect(send.allow?.(wish(1536))).toContain('$2.00');
    expect(send.allow?.(wish(256))).toBe(true);
  });

  it('ends for good after two weeks and keeps the deposit', async () => {
    signAgreement(the().agreementId, 'Alex Rivera');
    const actorId = spheronActor()!;
    payInvoice(actorId, fileOf(actorId)!.invoices[0].id, { accountId });
    await pass(34 * DAY);
    expect(the().status).toBe('ended');
    expect(cluster.closeCluster).toHaveBeenCalled();
    expect(fileOf(actorId)?.invoices[0].status).toBe('paid');
    // The deposit settled it: a bill that could still be paid would buy nothing.
    expect(fileOf(actorId)?.invoices[1].status).toBe('cancelled');
  });

  it('halts a skip the day before the machines go, once, and lets it go on after that', async () => {
    signAgreement(the().agreementId, 'Alex Rivera');
    const actorId = spheronActor()!;
    payInvoice(actorId, fileOf(actorId)!.invoices[0].id, { accountId });
    expect(invoicesDue(clock.now() + 60 * DAY).map(({ text }) => text)).toEqual([
      '1,024x H100 SXM, month 1',
      '1,024x H100 SXM, month 2'
    ]);
    await pass(23.5 * DAY);
    expect(heldBy()).toBeNull();
    moveByHand(true);
    await pass(DAY / 2);
    expect(heldBy()?.why).toContain('Tomorrow your cluster is switched off');
    bus.emit('world.skipped', { at: clock.now() } as never);
    moveByHand(true);
    expect(heldBy()).toBeNull();
    moveByHand(false);
  });

  it('takes what stays unpaid after the end out of the deposit', async () => {
    const actorId = spheronActor()!;
    signAgreement(the().agreementId, 'Alex Rivera');
    payInvoice(actorId, fileOf(actorId)!.invoices[0].id, { accountId });
    reservations.set((s) => void (Object.values(s.items)[0].noticeDays = 2));
    await pass(11 * DAY);
    giveNotice(the().id);
    await pass(3 * DAY);
    expect(the()).toMatchObject({ status: 'ended', owesDeposit: true });
    const { balanceCents: before } = money.get().accounts[accountId];
    const { amountCents } = fileOf(actorId)!.invoices[1];
    await pass(15 * DAY);
    // Nobody paid: the month was dearer than the deposit, so nothing is left of it.
    expect(amountCents).toBeGreaterThan(120_000_000);
    expect(fileOf(actorId)!.invoices[1].status).toBe('cancelled');
    expect(money.get().accounts[accountId].balanceCents).toBe(before);
    expect(the().owesDeposit).toBe(false);
  });

  it('sends the deposit back at once when the last bill is paid after the end', async () => {
    const actorId = spheronActor()!;
    signAgreement(the().agreementId, 'Alex Rivera');
    payInvoice(actorId, fileOf(actorId)!.invoices[0].id, { accountId });
    reservations.set((s) => void (Object.values(s.items)[0].noticeDays = 2));
    await pass(11 * DAY);
    giveNotice(the().id);
    await pass(3 * DAY);
    const { balanceCents: before } = money.get().accounts[accountId];
    const last = fileOf(actorId)!.invoices[1];
    payInvoice(actorId, last.id, { accountId });
    expect(money.get().accounts[accountId].balanceCents - before).toBe(120_000_000 - last.amountCents);
    expect(fileOf(actorId)!.invoices[0].status).toBe('refunded');
    const history = fileOf(actorId)!.log.map(({ text }) => text);
    expect(history.at(-1)).toMatch(/^Deposit \S+: \$1,200,000\.00 sent back\.$/);
    expect(history.some((text) => /^Gave notice for .*, last day /.test(text))).toBe(true);
  });

  it('lets a contract lapse when its deposit never comes', async () => {
    signAgreement(the().agreementId, 'Alex Rivera');
    await pass(18 * DAY);
    expect(the()).toMatchObject({ status: 'ended', endReason: 'the deposit never arrived' });
    expect(fileOf(spheronActor()!)?.invoices[0].status).toBe('cancelled');
  });

  it('gives a paid deposit back when a bigger contract takes the place of one that is held', async () => {
    const actorId = spheronActor()!;
    signAgreement(the().agreementId, 'Alex Rivera');
    payInvoice(actorId, fileOf(actorId)!.invoices[0].id, { accountId });
    expect(the().status).toBe('held');
    const [send] = reservationChanges();
    await send.run({
      amount: 2,
      text: `2048x h100-sxm, start ${start(12)}, 3 months, deposit $2000000`
    });
    const next = Object.values(reservations.get().items).find((r) => r.gpuCount === 2048)!;
    signAgreement(next.agreementId, 'Alex Rivera');
    expect(the().status).toBe('ended');
    expect(fileOf(actorId)!.invoices.map(({ status }) => status)).toEqual(['refunded', 'open']);
    expect(fileOf(actorId)!.bookings).toHaveLength(0);
  });

  it('gives the deposit back after notice when everything is paid', () => {
    signAgreement(the().agreementId, 'Alex Rivera');
    const actorId = spheronActor()!;
    payInvoice(actorId, fileOf(actorId)!.invoices[0].id, { accountId });
    const before = money.get().accounts[accountId].balanceCents;
    reservations.set((s) => void (Object.values(s.items)[0].noticeDays = 2));
    giveNotice(the().id);
    expect(the().status).toBe('ended');
    expect(money.get().accounts[accountId].balanceCents - before).toBe(120_000_000);
  });
});

it('gives an estimate in round figures before anything is approved', () => {
  expect(estimate('1024 h100 for 6 months')).toContain('$1,200,000.00');
  expect(estimate('hello')).toContain('h100-sxm $2.50');
});

describe('what people write about a cluster', () => {
  const now = new Date(2026, 11, 20).getTime();
  const day = (text: string): string | undefined => {
    const { startsAt } = readWish(text, now);
    return startsAt ? new Date(startsAt).toDateString() : undefined;
  };
  it.each([
    ['We need 1,024 H100 SXM GPUs from January 13, 2027 for 12 months', 1024, 12, 'Wed Jan 13 2027'],
    ['yo need 1024 gpus h100 from jan 5 for like 6 months', 1024, 6, 'Tue Jan 05 2027'],
    ['64x H100, start 2027-02-01, one year', 64, 12, 'Mon Feb 01 2027'],
    ['can u do 1024 gpus', 1024, undefined, undefined]
  ])('%s', (text, gpuCount, months, startsAt) => {
    expect(readWish(text, now)).toMatchObject({ gpuCount, ...(months && { months }) });
    expect(day(text)).toBe(startsAt);
  });
  it('does not take a year, a price or the name of a card for a number of GPUs', () => {
    expect(readWish('An H100 in 2027 for $2.50 per GPU?', now).gpuCount).toBeUndefined();
  });
});

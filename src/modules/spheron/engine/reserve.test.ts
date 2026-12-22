import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { customers, fileOf, openFile } from '@/world/account-desk/files';
import { payInvoice } from '@/world/account-desk/settle';
import { agreements, signAgreement } from '@/world/agreements';
import { mail } from '@/world/comms';
import { openDesk } from '@/world/desks';
import { money, openAccount } from '@/world/money';
import {
  giveNotice,
  readReservation,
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
  for (const slice of [customers, reservations, agreements, mail, money]) slice.reset();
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
afterEach(() => stops.forEach((stop) => stop()));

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

  it('ends for good after two weeks and keeps the deposit', async () => {
    signAgreement(the().agreementId, 'Alex Rivera');
    const actorId = spheronActor()!;
    payInvoice(actorId, fileOf(actorId)!.invoices[0].id, { accountId });
    await pass(34 * DAY);
    expect(the().status).toBe('ended');
    expect(cluster.closeCluster).toHaveBeenCalled();
    expect(fileOf(actorId)?.invoices[0].status).toBe('paid');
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

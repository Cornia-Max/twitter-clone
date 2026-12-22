import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { notify } from '@/world/comms';
import { credit, debit, money, usd } from '@/world/money';
import { apiPayout } from './api-objects';
import { instantFee } from './fees';
import { stripeId } from './ids';
import { arrivalOf, availableAt, availableCents, planPayouts, totalCents } from './payout-plan';
import { changeMerchant, emptyDay, flows, getMerchant } from './state';
import { emitEvent } from './events';
import type { Transit } from '@/world/pay';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { DayTotal, Flows } from './state';
import type { LedgerEntry, Merchant, Payout } from './types';

declare module '@/kernel/bus' {
  interface WorldEvents {
    'stripe.payout': Payout;
  }
}

/* The Stripe balance: what came in, what is still pending, and its way to the bank. */

const dayFormat = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' });
export const dayKey = (at: Ms, live: boolean): string =>
  `${live ? 'live' : 'test'}:${dayFormat.format(new Date(at))}`;

export function addToDay(s: Flows, at: Ms, live: boolean, change: Partial<DayTotal>): void {
  const day = (s.days[dayKey(at, live)] ??= emptyDay());
  for (const key of Object.keys(change) as (keyof DayTotal)[]) day[key] += change[key] ?? 0;
}

export function ledgerEntry(
  input: Omit<LedgerEntry, 'id' | 'netCents' | 'availableAt'> & { availableAt?: Ms }
): LedgerEntry {
  return {
    ...input,
    id: stripeId('txn_1'),
    netCents: input.amountCents - input.feeCents,
    availableAt: input.availableAt ?? input.at
  };
}

export const saleAvailableAt = (at: Ms): Ms => availableAt(at, getMerchant()?.delayDays ?? 2);

/** Puts entries into the ledger and keeps the player's money in step (live mode only). */
export function book(entries: LedgerEntry[], description: string): void {
  if (!entries.length) return;
  flows.set((s) => {
    s.ledger = [...[...entries].reverse(), ...s.ledger];
    if (entries.some(({ at }) => at < (s.ledger[entries.length]?.at ?? 0)))
      s.ledger.sort((a, b) => b.at - a.at);
  });
  const merchant = getMerchant();
  const live = entries.filter((entry) => entry.live);
  if (!merchant?.moneyAccountId || !live.length) return;
  const { at, type } = live[live.length - 1];
  const gross = live.reduce((sum, { amountCents }) => sum + amountCents, 0);
  const fees = live.reduce((sum, { feeCents }) => sum + feeCents, 0);
  const move = gross >= 0 ? credit : debit;
  if (gross)
    move({
      accountId: merchant.moneyAccountId,
      amountCents: Math.abs(gross),
      merchant: description,
      category: type === 'charge' ? 'sales' : type === 'payout' ? 'transfer' : 'refund',
      ref: live[0].sourceId,
      at
    });
  if (fees)
    (fees > 0 ? debit : credit)({
      accountId: merchant.moneyAccountId,
      amountCents: Math.abs(fees),
      merchant: 'Stripe fees',
      memo: description,
      category: 'fees',
      ref: live[0].sourceId,
      at
    });
}

const entriesOf = (live: boolean): { entries: LedgerEntry[]; base: Cents } => {
  const { ledger, settled } = flows.get();
  return {
    entries: ledger.filter((entry) => entry.live === live),
    base: settled[live ? 'live' : 'test']
  };
};

export interface Balance {
  availableCents: Cents;
  pendingCents: Cents;
  inTransitCents: Cents;
  totalCents: Cents;
}

export function balance(live: boolean, at: Ms = clock.now()): Balance {
  const { entries, base } = entriesOf(live);
  const total = totalCents(entries, base, at);
  const available = Math.min(availableCents(entries, base, at), Math.max(total, 0) || total);
  const inTransitCents = flows
    .get()
    .payouts.filter((p) => p.live === live && p.status === 'in_transit')
    .reduce((sum, { amountCents }) => sum + amountCents, 0);
  return { availableCents: available, pendingCents: total - available, inTransitCents, totalCents: total };
}

/** Pending money by the day it becomes available. */
export function pendingByDay(live: boolean, at: Ms = clock.now()): { at: Ms; amountCents: Cents }[] {
  const days = new Map<Ms, Cents>();
  for (const entry of entriesOf(live).entries)
    if (entry.availableAt > at && entry.netCents > 0)
      days.set(entry.availableAt, (days.get(entry.availableAt) ?? 0) + entry.netCents);
  return [...days].map(([day, amountCents]) => ({ at: day, amountCents })).sort((a, b) => a.at - b.at);
}

/* ------------------------------------------------------ payouts ----------------------------------------------------- */

function createPayout(
  merchant: Merchant,
  input: Pick<Payout, 'amountCents' | 'createdAt' | 'arrivesAt' | 'automatic' | 'method' | 'live'>
): Payout {
  const bank = money.get().accounts[merchant.activation.bankAccountId ?? ''];
  const payout: Payout = {
    ...input,
    id: stripeId('po_1'),
    status: 'in_transit',
    feeCents: input.method === 'instant' ? instantFee(input.amountCents) : 0,
    bankAccountId: bank?.id ?? '',
    bankName: bank ? bank.institution.toUpperCase() : 'STRIPE TEST BANK',
    bankLast4: bank?.number.slice(-4) ?? '6789'
  };
  flows.set((s) => void s.payouts.unshift(payout));
  book(
    [
      ledgerEntry({
        live: payout.live,
        type: 'payout',
        amountCents: -payout.amountCents,
        feeCents: payout.feeCents,
        at: payout.createdAt,
        sourceId: payout.id,
        description: 'STRIPE PAYOUT'
      })
    ],
    payout.amountCents < 0 ? 'Withdrawal from bank account' : 'Payout to bank account'
  );
  emitEvent(payout.live, 'payout.created', apiPayout(payout), payout.createdAt);
  return payout;
}

/** Transfers that have reached the bank by now, or bounced off a closed or frozen account. */
function arrive(now: Ms): void {
  for (const payout of flows.get().payouts) {
    if (payout.status !== 'in_transit' || payout.arrivesAt > now) continue;
    const bank = money.get().accounts[payout.bankAccountId];
    const works = !payout.live || (bank && bank.status !== 'closed' && bank.status !== 'frozen');
    if (payout.live && works) {
      const move = payout.amountCents >= 0 ? credit : debit;
      move({
        accountId: payout.bankAccountId,
        amountCents: Math.abs(payout.amountCents),
        merchant: 'STRIPE TRANSFER',
        memo: `ST-${payout.id.slice(-12).toUpperCase()}`,
        category: 'transfer',
        ref: `stripe:${payout.id}`,
        at: payout.arrivesAt
      });
    }
    flows.set((s) => {
      const target = s.payouts.find(({ id }) => id === payout.id);
      if (!target) return;
      target.status = works ? 'paid' : 'failed';
      if (!works) target.failure = 'The bank account has been closed or cannot receive transfers.';
    });
    const done = flows.get().payouts.find(({ id }) => id === payout.id)!;
    if (!works)
      book(
        [
          ledgerEntry({
            live: payout.live,
            type: 'payout',
            amountCents: payout.amountCents,
            feeCents: -payout.feeCents,
            at: payout.arrivesAt,
            sourceId: payout.id,
            description: 'Payout failure'
          })
        ],
        'Payout returned'
      );
    emitEvent(payout.live, works ? 'payout.paid' : 'payout.failed', apiPayout(done), payout.arrivesAt);
    bus.emit('stripe.payout', done);
    if (payout.live)
      notify({
        appId: 'stripe',
        title: works ? 'Payout deposited' : 'Payout failed',
        body: works
          ? `${usd(payout.amountCents)} arrived in ${payout.bankName} •••• ${payout.bankLast4}.`
          : `${usd(payout.amountCents)} could not be sent to ${payout.bankName} •••• ${payout.bankLast4}. Check your bank account details.`,
        path: `/payouts/${payout.id}`,
        at: payout.arrivesAt
      });
  }
}

/** Payouts the bank does not have yet. */
export const payoutsUnderway = (): Transit[] =>
  flows
    .get()
    .payouts.filter((p) => p.live && p.status === 'in_transit' && p.amountCents > 0)
    .map((p) => ({
      accountId: p.bankAccountId,
      cents: p.amountCents,
      arrivesAt: p.arrivesAt,
      from: 'Stripe'
    }));

/** Brings the balance up to `now`, whether or not anybody was looking. */
export function settlePayouts(now: Ms): void {
  const merchant = getMerchant();
  if (!merchant || merchant.status !== 'active') return arrive(now);
  if (now > merchant.payoutsUntil) {
    const { entries, base } = entriesOf(true);
    if (!merchant.hold?.payouts)
      for (const plan of planPayouts({
        entries,
        base,
        from: merchant.payoutsUntil,
        to: now,
        schedule: merchant.payout,
        firstPaymentAt: merchant.firstPaymentAt
      }))
        createPayout(merchant, { ...plan, live: true, automatic: true, method: 'standard' });
    changeMerchant((m) => void (m.payoutsUntil = now));
  }
  arrive(now);
}

export function payOut(
  live: boolean,
  amountCents: Cents,
  method: 'standard' | 'instant'
): { ok: true; payout: Payout } | { ok: false; message: string } {
  const merchant = getMerchant();
  const now = clock.now();
  if (!merchant) return { ok: false, message: 'No account.' };
  if (live && merchant.hold?.payouts)
    return { ok: false, message: 'Payouts are paused on your account. Review the open requirements first.' };
  const { availableCents: most } = balance(live);
  const fee = method === 'instant' ? instantFee(amountCents) : 0;
  if (!Number.isFinite(amountCents) || amountCents < 100)
    return { ok: false, message: 'The minimum payout amount is $1.00.' };
  if (amountCents + fee > most)
    return {
      ok: false,
      message:
        'You have insufficient funds in your Stripe account. One likely reason you have insufficient funds is that your funds are automatically being paid out; try enabling manual payouts by going to your payout settings.'
    };
  return {
    ok: true,
    payout: createPayout(merchant, {
      live,
      amountCents,
      createdAt: now,
      arrivesAt: arrivalOf(now, method),
      automatic: false,
      method
    })
  };
}

/** Next automatic payout, if the balance stays as it is. */
export function nextPayout(now: Ms = clock.now()): { at: Ms; amountCents: Cents } | null {
  const merchant = getMerchant();
  if (!merchant || merchant.status !== 'active' || merchant.hold?.payouts) return null;
  const { entries, base } = entriesOf(true);
  const plan = planPayouts({
    entries,
    base,
    from: now,
    to: now + 45 * 86_400_000,
    schedule: merchant.payout,
    firstPaymentAt: merchant.firstPaymentAt
  })[0];
  return plan ? { at: plan.arrivesAt, amountCents: plan.amountCents } : null;
}

export const payoutOf = (id: Id): Payout | undefined => flows.get().payouts.find((p) => p.id === id);

/** Sales, refunds and fees that a payout carried: everything between it and the one before. */
export function payoutEntries(payout: Payout): LedgerEntry[] {
  const { payouts, ledger } = flows.get();
  const before = payouts.find(
    (p) => p.live === payout.live && p.createdAt < payout.createdAt && p.amountCents > 0
  );
  const from = before?.createdAt ?? 0;
  return ledger.filter(
    (e) =>
      e.live === payout.live &&
      e.type !== 'payout' &&
      e.availableAt <= payout.createdAt &&
      Math.max(e.availableAt, e.at) > from
  );
}

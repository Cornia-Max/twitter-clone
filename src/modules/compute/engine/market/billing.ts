import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { bus } from '@/kernel/bus';
import { newId } from '@/kernel/ids';
import { clamp } from '@/kernel/rng';
import { charge, credit, debit, money, openAccount, usd } from '@/world/money';
import { methodOnFile, setMethodOnFile } from '@/world/methods';
import { core, history } from '../state';
import { liveMachines, machineById } from '../machines';
import { onFlow, onPlan, onWatch, plan, planned, simNow, simTarget, sync } from '../sim';
import { centsFor, networkVolumeHourlyCents, rateOf } from './rates';
import { POLICY, providerOf, PROVIDERS } from './providers';
import { mails } from '../mail';
import type { AutoPay, CloudProvider, Payment, UsageRecord } from '@/contracts/compute';
import type { PaySource } from '@/contracts/money';
import type { Cents, Id, Ms } from '@/contracts/common';

declare module '../sim' {
  interface Plans {
    'credits.post': Record<string, never>;
    'credits.warn': { provider: CloudProvider };
    'credits.purge': { provider: CloudProvider };
  }
}
declare module '@/kernel/bus' {
  interface WorldEvents {
    /** Credits ran out: rented machines were stopped at `at`. */
    'compute.outOfCredits': { provider: CloudProvider; at: Ms; machineIds: Id[] };
    'compute.payment': Payment;
  }
}

/** Real money the player has put into this provider so far. */
export const paidIn = (provider: CloudProvider): Cents =>
  history
    .get()
    .payments.filter((p) => p.provider === provider && p.status === 'paid' && p.kind !== 'sla_credit')
    .reduce((sum, p) => sum + p.amountCents, 0);

/* ----------------------------------------------------- reading ---------------------------------------------------- */

/** Cents per hour, everything the provider bills right now. */
export function burnRate(provider: CloudProvider): number {
  let rate = 0;
  for (const machine of liveMachines())
    if (providerOf(machine) === provider) {
      const { gpu, storage } = rateOf(machine);
      rate += gpu + storage;
    }
  if (provider === 'runpod')
    for (const volume of Object.values(core.get().volumes)) rate += networkVolumeHourlyCents(volume.sizeGb);
  if (provider === 'spheron')
    for (const volume of Object.values(core.get().vmVolumes)) rate += volume.hourlyCents;
  return rate;
}

const postedCents = (provider: CloudProvider): number =>
  money.get().accounts[core.get().providers[provider].accountId ?? '']?.balanceCents ?? 0;

/** Credits left at an instant at or after the last settlement, fractional cents. */
export function balanceAt(provider: CloudProvider, at: Ms): number {
  const { providers, settledUntil } = core.get();
  const open = settledUntil ? Math.max(0, at - settledUntil) : 0;
  return postedCents(provider) - providers[provider].accrued - centsFor(burnRate(provider), open);
}
export const balanceNow = (provider: CloudProvider): number => balanceAt(provider, clock.now());

export function runsOutAt(provider: CloudProvider): Ms | null {
  const rate = burnRate(provider);
  if (rate <= 0) return null;
  return clock.now() + (Math.max(0, balanceNow(provider)) / rate) * HOUR;
}

/* ---------------------------------------------------- settlement -------------------------------------------------- */

const DETAIL = 14 * DAY;

/** Books usage into hours (days for the distant past), so the billing page can show who spent what when. */
function book(record: Omit<UsageRecord, 'at' | 'seconds' | 'cents'>, hourly: number, from: Ms, to: Ms): void {
  if (hourly <= 0) return;
  history.set((s) => {
    for (let at = from; at < to;) {
      const size = simTarget() - at > DETAIL ? DAY : HOUR;
      const start = Math.floor(at / size) * size;
      const end = Math.min(to, start + size);
      const key = `${start}:${record.resourceId}:${record.kind}`;
      const entry = (s.usage[key] ??= { ...record, at: start, seconds: 0, cents: 0 });
      entry.seconds += (end - at) / 1000;
      entry.cents += centsFor(hourly, end - at);
      at = end;
    }
  });
}

onFlow((from, to) => {
  const spent: Record<CloudProvider, number> = { runpod: 0, vast: 0, spheron: 0 };
  for (const machine of liveMachines()) {
    const provider = providerOf(machine);
    if (!provider) continue;
    const { gpu, storage } = rateOf(machine);
    spent[provider] += centsFor(gpu + storage, to - from);
    const owner = { resourceId: machine.id, resourceName: machine.name, skuId: machine.skuId };
    book({ ...owner, kind: 'gpu' }, gpu, from, to);
    book({ ...owner, kind: 'storage' }, storage, from, to);
  }
  for (const volume of Object.values(core.get().volumes)) {
    const rate = networkVolumeHourlyCents(volume.sizeGb);
    spent.runpod += centsFor(rate, to - from);
    book({ resourceId: volume.id, resourceName: volume.name, kind: 'network_volume' }, rate, from, to);
  }
  for (const { id, name, hourlyCents } of Object.values(core.get().vmVolumes)) {
    spent.spheron += centsFor(hourlyCents, to - from);
    book({ resourceId: id, resourceName: name, kind: 'storage' }, hourlyCents, from, to);
  }
  if (PROVIDERS.some((provider) => spent[provider]))
    core.set((s) => {
      for (const provider of PROVIDERS) s.providers[provider].accrued += spent[provider];
    });
});

/** Moves whole accrued cents out of the prepaid account. The top-up was the expense; this is only consumption. */
function post(provider: CloudProvider): void {
  const { accountId, accrued } = core.get().providers[provider];
  const cents = Math.floor(accrued + 1e-6);
  if (!accountId || cents <= 0) return;
  core.set((s) => void (s.providers[provider].accrued -= cents));
  debit({
    accountId,
    amountCents: cents,
    merchant: POLICY[provider].name,
    memo: 'Usage',
    category: 'transfer',
    ref: `usage:${provider}`,
    at: simNow()
  });
}

const billing = (): boolean => PROVIDERS.some((p) => burnRate(p) > 0 || core.get().providers[p].accrued >= 1);

/** Usage is posted hourly while the player can watch it, daily while catching up on a long absence. */
function planPosting(): void {
  if (!billing()) return;
  const now = simNow();
  const step = simTarget() - now > 2 * DAY ? DAY : HOUR;
  plan('credits.post', {}, (Math.floor(now / step) + 1) * step, 'credits.post');
}
onPlan('credits.post', () => {
  for (const provider of PROVIDERS) post(provider);
  planPosting();
});

/** Call after anything changed what is being billed. */
export function rateChanged(): void {
  if (planned('credits.post') === undefined) planPosting();
}

/* ------------------------------------------------------ paying ---------------------------------------------------- */

export function ensureAccount(provider: CloudProvider): Id {
  const known = core.get().providers[provider].accountId;
  if (known && money.get().accounts[known]) return known;
  const account = openAccount({
    kind: 'prepaid',
    institution: provider,
    name: `${POLICY[provider].name} credits`
  });
  core.set((s) => void (s.providers[provider].accountId = account.id));
  return account.id;
}

function record(input: Omit<Payment, 'id' | 'receiptNumber'>): Payment {
  const id = newId('pay');
  const digits = [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 100_000_000, 7);
  const payment: Payment = {
    ...input,
    id,
    receiptNumber: `${String(digits).padStart(8, '0').slice(0, 4)}-${String(digits).padStart(8, '0').slice(4)}`
  };
  history.set((s) => void s.payments.unshift(payment));
  bus.emit('compute.payment', payment);
  return payment;
}

/** Credits left again, wherever they came from: the empty spell and its warnings are over. */
function refilled(provider: CloudProvider): void {
  core.set((s) => {
    s.providers[provider].lowWarned = undefined;
    s.providers[provider].emptySince = undefined;
    s.providers[provider].graceExtended = undefined;
  });
}

/** Adds credits without a charge: SLA compensation. */
export function grantCredit(provider: CloudProvider, amountCents: Cents, message: string): Payment | null {
  if (amountCents < 1) return null;
  credit({
    accountId: ensureAccount(provider),
    amountCents,
    merchant: POLICY[provider].name,
    memo: message,
    category: 'transfer',
    ref: `sla:${provider}`,
    at: simNow()
  });
  if (balanceAt(provider, simNow()) > 0) refilled(provider);
  return record({ provider, at: simNow(), amountCents, kind: 'sla_credit', status: 'paid', message });
}

/** `owed` is a fee this payment is for: only what is left after it counts as credits. */
function pay(
  provider: CloudProvider,
  amountCents: Cents,
  source: PaySource,
  kind: 'top_up' | 'auto_pay',
  owed: Cents = 0
): { ok: true; payment: Payment } | { ok: false; message: string } {
  const at = simNow();
  const accountId = ensureAccount(provider);
  const paid = charge({
    source,
    amountCents,
    merchant: POLICY[provider].merchant,
    memo: 'Prepaid credits',
    category: 'compute',
    ref: `credits:${provider}`,
    at
  });
  if (!paid.ok) {
    record({ provider, at, amountCents, kind, status: 'declined', message: paid.message });
    return { ok: false, message: paid.message };
  }
  credit({
    accountId,
    amountCents,
    merchant: POLICY[provider].name,
    memo: 'Credits added',
    category: 'transfer',
    ref: `credits:${provider}`,
    at
  });
  const payment = record({ provider, at, amountCents, kind, status: 'paid' });
  if (balanceAt(provider, at) > owed) refilled(provider);
  mails.receipt(provider, payment);
  return { ok: true, payment };
}

export function topUp(
  amountCents: Cents,
  source?: PaySource,
  provider: CloudProvider = 'runpod'
): { ok: true; payment: Payment } | { ok: false; message: string } {
  sync();
  const amount = Math.round(amountCents);
  const { minTopUp, maxTopUp } = POLICY[provider];
  if (!Number.isFinite(amount) || amount < minTopUp)
    return { ok: false, message: `The minimum payment is ${usd(minTopUp).replace('.00', '')}.` };
  if (amount > maxTopUp)
    return { ok: false, message: `The maximum payment is ${usd(maxTopUp).replace('.00', '')}.` };
  const from = source ?? methodOnFile(provider);
  if (!from) return { ok: false, message: 'Add a payment method first.' };
  const result = pay(provider, amount, from, 'top_up');
  if (result.ok && source) setMethodOnFile(provider, source);
  return result;
}

export function setAutoPay(settings: AutoPay, provider: CloudProvider = 'runpod'): void {
  sync();
  core.set((s) => {
    s.providers[provider].autoPay = {
      enabled: settings.enabled,
      thresholdCents: Math.max(0, Math.round(settings.thresholdCents)),
      amountCents: clamp(
        Math.round(settings.amountCents),
        POLICY[provider].minTopUp,
        POLICY[provider].maxTopUp
      )
    };
    s.providers[provider].autoPayTriedAt = undefined;
  });
}

/* --------------------------------------------------- running dry --------------------------------------------------- */

let stopEverything: (provider: CloudProvider, reason: string) => Id[] = () => [];
let wipeStopped: (provider: CloudProvider) => string[] = () => [];
/** The pod code plugs itself in here, so billing never needs to know how pods are stopped. */
export function onEmpty(stop: typeof stopEverything, wipe: typeof wipeStopped): void {
  stopEverything = stop;
  wipeStopped = wipe;
}

const zeroHooks = new Set<(provider: CloudProvider, at: Ms) => void>();
/** Runs after the machines of an empty account were stopped or terminated. */
export const afterZero = (hook: (provider: CloudProvider, at: Ms) => void): void => void zeroHooks.add(hook);

/** First instant at which the balance is at or below `level`. */
function crossing(balance: number, level: number, rate: number, from: Ms): Ms | null {
  if (balance <= level) return from;
  return rate > 0 ? from + Math.ceil(((balance - level) / rate) * HOUR) : null;
}

for (const provider of PROVIDERS)
  onWatch((from) => {
    const account = core.get().providers[provider];
    if (!account.accountId) return null;
    const rate = burnRate(provider);
    if (rate <= 0 || account.emptySince) return null;
    const balance = postedCents(provider) - account.accrued;
    const events: { at: Ms; run: (at: Ms) => void }[] = [];

    if (account.autoPay.enabled) {
      const at = crossing(balance, account.autoPay.thresholdCents, rate, from);
      if (at !== null) {
        const allowed = (account.autoPayTriedAt ?? -Infinity) + POLICY[provider].autoPayPause;
        events.push({ at: Math.max(at, allowed), run: () => autoPay(provider) });
      }
    }
    const next = POLICY[provider].lowAt.find((left) => left < (account.lowWarned ?? Infinity));
    if (next !== undefined) {
      const at = crossing(balance, (rate * next) / HOUR, rate, from);
      if (at !== null) events.push({ at, run: (when) => warnLow(provider, next, when) });
    }
    const empty = crossing(balance, 0, rate, from);
    if (empty !== null) events.push({ at: empty, run: (when) => ranOut(provider, when) });
    return events.reduce<(typeof events)[number] | null>((a, b) => (a && a.at <= b.at ? a : b), null);
  });

function autoPay(provider: CloudProvider): void {
  core.set((s) => void (s.providers[provider].autoPayTriedAt = simNow()));
  const { amountCents } = core.get().providers[provider].autoPay;
  const source = methodOnFile(provider);
  const result = source ? pay(provider, amountCents, source, 'auto_pay') : null;
  if (result?.ok) return;
  mails.autoPayFailed(provider, amountCents, result ? result.message : 'There is no payment method on file.');
  // One failure switches it off, as Stripe-backed billing does; otherwise every hour would hammer the card.
  core.set((s) => void (s.providers[provider].autoPay.enabled = false));
}

function warnLow(provider: CloudProvider, threshold: Ms, at: Ms): void {
  core.set((s) => void (s.providers[provider].lowWarned = threshold));
  const rate = burnRate(provider);
  const balance = Math.max(0, balanceAt(provider, at));
  // A small top-up can start below several thresholds at once; one mail says it all.
  const deeper = POLICY[provider].lowAt.some((left) => left < threshold && balance <= (rate * left) / HOUR);
  if (balance > 0 && !deeper) mails.lowBalance(provider, balance, rate, at + (balance / rate) * HOUR);
}

const names = (ids: Id[]): string[] => ids.map((id) => machineById(id)?.name ?? id);

function ranOut(provider: CloudProvider, at: Ms): void {
  core.set((s) => void (s.providers[provider].emptySince = at));
  post(provider);
  const { atZero, grace } = POLICY[provider];
  const stopped = stopEverything(
    provider,
    atZero === 'stop'
      ? 'Stopped: your account is out of credits'
      : 'Terminated: your account is out of credits'
  );
  mails.outOfCredits(provider, names(stopped), at + grace);
  for (const hook of zeroHooks) hook(provider, at);
  if (atZero === 'stop') {
    plan('credits.warn', { provider }, at + grace - 2 * DAY);
    plan('credits.purge', { provider }, at + grace, `purge:${provider}`);
  }
  bus.emit('compute.outOfCredits', { provider, at, machineIds: stopped });
}

onPlan('credits.warn', ({ provider }, at) => {
  const since = core.get().providers[provider].emptySince;
  if (since && burnRate(provider) > 0) mails.deletionWarning(provider, at + 2 * DAY);
});
onPlan('credits.purge', ({ provider }, at) => {
  const since = core.get().providers[provider].emptySince;
  // Topped up and ran dry again in the meantime: that newer absence has its own plan.
  if (!since || at - since < POLICY[provider].grace - MINUTE) return;
  const wiped = wipeStopped(provider);
  if (wiped.length) mails.volumesDeleted(provider, wiped);
});

/**
 * A fixed fee out of the credits. When they do not cover it, the method on file pays all of it: the credits that are
 * left keep the machines running.
 */
export function chargeCredits(provider: CloudProvider, cents: Cents): { ok: boolean; message?: string } {
  if (balanceAt(provider, simNow()) < cents) {
    const source = methodOnFile(provider);
    if (!source) return { ok: false, message: 'There is no payment method on file.' };
    const paid = pay(provider, Math.max(POLICY[provider].minTopUp, cents), source, 'auto_pay', cents);
    if (!paid.ok) return paid;
  }
  core.set((s) => void (s.providers[provider].accrued += cents));
  post(provider);
  return { ok: true };
}

/** Credits somebody gave under a condition that no longer holds. What was used is gone and not asked for. */
export function takeCredits(provider: CloudProvider, upTo: Cents, memo: string): Cents {
  sync();
  const { accountId } = core.get().providers[provider];
  const amountCents = Math.min(Math.round(upTo), Math.floor(balanceNow(provider)));
  if (!accountId || amountCents <= 0) return 0;
  debit({
    accountId,
    amountCents,
    merchant: POLICY[provider].name,
    memo,
    category: 'transfer',
    ref: `withdrawn:${provider}`,
    at: simNow()
  });
  return amountCents;
}

/** Support keeps the data of an empty account a few days longer, once. */
export function extendGrace(provider: CloudProvider, days: number): Ms | null {
  const purge = planned(`purge:${provider}`);
  if (purge === undefined || core.get().providers[provider].graceExtended) return null;
  const at = purge + days * DAY;
  plan('credits.purge', { provider }, at, `purge:${provider}`);
  core.set((s) => void (s.providers[provider].graceExtended = true));
  return at;
}

/* ------------------------------------------------------ limits ---------------------------------------------------- */

declare module '../sim' {
  interface Plans {
    'credits.limit': { cents: Cents };
  }
}

export function requestSpendLimit(cents: Cents, reason: string): { ok: boolean; message: string } {
  sync();
  const { spendLimitCents, limitRequest } = core.get();
  if (cents <= spendLimitCents) return { ok: false, message: 'Your limit is already at least that high.' };
  if (limitRequest)
    return { ok: false, message: 'You already have an open request. We usually answer within a day.' };
  if (reason.trim().length < 12) return { ok: false, message: 'Please tell us what you are going to run.' };
  const now = simNow();
  core.set((s) => void (s.limitRequest = { cents, at: now }));
  plan('credits.limit', { cents }, now + (2 + ((now / MINUTE) % 9)) * HOUR);
  return { ok: true, message: 'Request received. Our team will get back to you by email.' };
}

/** Support looks at what was paid before: roughly a day of the wanted rate, or ten times the current limit. */
onPlan('credits.limit', ({ cents }) => {
  const paid = paidIn('runpod');
  const { spendLimitCents } = core.get();
  const earned = Math.max(paid, spendLimitCents);
  const granted = Math.round(Math.min(cents, Math.max(spendLimitCents * 1.5, earned)) / 100) * 100;
  core.set((s) => {
    s.spendLimitCents = granted;
    s.limitRequest = null;
  });
  mails.limitDecided(granted, granted >= cents);
});

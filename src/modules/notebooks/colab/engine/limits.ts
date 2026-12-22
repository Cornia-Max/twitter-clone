import { DAY, HOUR } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { accelerator, limitsOf, rateOf } from './plans';
import type { Id, Ms } from '@/contracts/common';
import type { AcceleratorId, Tier } from './plans';

/** What the rules need to know about a runtime. All of it is arithmetic over times, so an absence is settled at once. */
export interface Lease {
  id: Id;
  accelerator: AcceleratorId;
  highRam: boolean;
  startedAt: Ms;
  /** Last execution or edit. */
  lastActiveAt: Ms;
  /** Paid with compute units. Fixed when it starts. */
  metered: boolean;
  spentUnits: number;
}

/** Compute units bought or granted together; they expire together. */
export interface Grant {
  id: Id;
  units: number;
  left: number;
  at: Ms;
  expiresAt: Ms;
}

/** A stretch of free GPU or TPU time, for the usage limits. */
export interface FreeUse {
  from: Ms;
  to: Ms;
}

export interface Ledger {
  tier: Tier;
  leases: Lease[];
  grants: Grant[];
  freeUse: FreeUse[];
  /** Everything before this is accounted for. */
  settledAt: Ms;
}

export type EndReason = 'idle' | 'longest' | 'units' | 'usage';
export interface Ending {
  lease: Lease;
  at: Ms;
  reason: EndReason;
}

const byExpiry = (grants: Grant[]): Grant[] => [...grants].sort((a, b) => a.expiresAt - b.expiresAt);
const open = (grants: Grant[], at: Ms): Grant[] =>
  byExpiry(grants).filter((grant) => grant.left > 1e-9 && grant.at <= at && grant.expiresAt > at);

export const balance = (grants: Grant[], at: Ms): number =>
  open(grants, at).reduce((sum, grant) => sum + grant.left, 0);

/** Takes units from `from` to `to` at `rate` per hour, soonest to expire first. */
function spend(grants: Grant[], from: Ms, to: Ms, rate: number): Grant[] {
  let at = from;
  const left = new Map(grants.map((grant) => [grant.id, grant.left]));
  for (const grant of open(grants, from)) {
    if (at >= to || rate <= 0) break;
    const until = Math.min(to, grant.expiresAt);
    if (until <= at) continue;
    const used = Math.min(grant.left, ((until - at) / HOUR) * rate);
    left.set(grant.id, grant.left - used);
    at += (used / rate) * HOUR;
  }
  return grants.map((grant) => ({ ...grant, left: left.get(grant.id) ?? grant.left }));
}

/** When the units run out at `rate` per hour. */
export function exhaustedAt(grants: Grant[], from: Ms, rate: number): Ms {
  if (rate <= 0) return Infinity;
  let at = from;
  for (const grant of open(grants, from)) {
    if (grant.expiresAt <= at) continue;
    at = Math.min(grant.expiresAt, at + (grant.left / rate) * HOUR);
  }
  return at;
}

/**
 * Free accelerator time within any 24 hours. Google says that the limits change and does not publish them; people report
 * a few hours, more on quiet days.
 */
export const freeAllowance = (at: Ms): Ms =>
  (4 + rng(`colab-quota:${Math.floor(at / DAY)}`).next() * 4) * HOUR;

export const freeUsed = (use: FreeUse[], at: Ms): Ms =>
  use.reduce((sum, { from, to }) => sum + Math.max(0, Math.min(to, at) - Math.max(from, at - DAY)), 0);

/** Whether this kind of machine can be had this hour. */
export function inStock(id: AcceleratorId, at: Ms, paying: boolean): boolean {
  const scarce: Partial<Record<AcceleratorId, number>> = paying
    ? { a100: 0.12, h100: 0.25, g4: 0.05, v6e: 0.08 }
    : { t4: 0.06, v5e: 0.12 };
  return rng(`colab-stock:${id}:${Math.floor(at / HOUR)}`).next() >= (scarce[id] ?? 0);
}

const isFreeAccelerated = (lease: Lease): boolean => !lease.metered && lease.accelerator !== 'cpu';
export const totalRate = (leases: Lease[]): number =>
  leases.reduce((sum, lease) => sum + (lease.metered ? rateOf(lease.accelerator, lease.highRam) : 0), 0);

/** When and why a runtime ends if nothing changes. */
export function endingOf(lease: Lease, ledger: Ledger, now: Ms): Ending {
  const limits = limitsOf(ledger.tier, lease.metered);
  const ends: [Ms, EndReason][] = [
    [lease.lastActiveAt + limits.idle, 'idle'],
    [lease.startedAt + limits.longest, 'longest']
  ];
  if (lease.metered)
    ends.push([exhaustedAt(ledger.grants, ledger.settledAt, totalRate(ledger.leases)), 'units']);
  if (isFreeAccelerated(lease)) {
    const left = freeAllowance(lease.startedAt) - freeUsed(ledger.freeUse, ledger.settledAt);
    ends.push([
      Math.max(now === ledger.settledAt ? now : ledger.settledAt, ledger.settledAt + left),
      'usage'
    ]);
  }
  const [at, reason] = ends.reduce((first, next) => (next[0] < first[0] ? next : first));
  return { lease, at, reason };
}

/** Brings the account up to `now`: units spent, free time used, runtimes that ended on the way. */
export function settle(ledger: Ledger, now: Ms): { ledger: Ledger; ended: Ending[] } {
  let state = ledger;
  const ended: Ending[] = [];
  while (state.settledAt < now || state.leases.length) {
    const next = state.leases
      .map((lease) => endingOf(lease, state, now))
      .reduce<Ending | null>((first, ending) => (!first || ending.at < first.at ? ending : first), null);
    const until = Math.max(state.settledAt, Math.min(now, next?.at ?? now));
    const hours = (until - state.settledAt) / HOUR;
    const free = state.leases.filter(isFreeAccelerated);
    state = {
      ...state,
      grants: spend(state.grants, state.settledAt, until, totalRate(state.leases)),
      freeUse: [
        ...state.freeUse.filter(({ to }) => to > now - 2 * DAY),
        ...(until > state.settledAt ? free.map(() => ({ from: state.settledAt, to: until })) : [])
      ],
      leases: state.leases.map((lease) =>
        lease.metered
          ? { ...lease, spentUnits: lease.spentUnits + rateOf(lease.accelerator, lease.highRam) * hours }
          : lease
      ),
      settledAt: until
    };
    if (!next || next.at > now) break;
    const gone = state.leases.find(({ id }) => id === next.lease.id) ?? next.lease;
    ended.push({ ...next, lease: gone });
    state = { ...state, leases: state.leases.filter(({ id }) => id !== gone.id) };
  }
  return { ledger: { ...state, freeUse: joinUse(state.freeUse) }, ended };
}

/** Stretches that touch become one, or a tick every half minute would leave thousands. */
function joinUse(use: FreeUse[]): FreeUse[] {
  const out: FreeUse[] = [];
  for (const piece of [...use].sort((a, b) => a.from - b.from)) {
    const last = out.at(-1);
    if (last && last.to === piece.from) out[out.length - 1] = { from: last.from, to: piece.to };
    else out.push(piece);
  }
  return out;
}

export type Refusal = 'units' | 'usage' | 'stock' | 'sessions' | 'accelerated';
/** Why a runtime of this kind cannot start now, or null. */
export function refusal(
  ledger: Ledger,
  want: { accelerator: AcceleratorId; highRam: boolean },
  now: Ms
): Refusal | null {
  const units = balance(ledger.grants, now);
  const metered = units > 0;
  const limits = limitsOf(ledger.tier, metered);
  if ((accelerator(want.accelerator).paid || want.highRam) && !metered) return 'units';
  if (ledger.leases.length >= limits.sessions) return 'sessions';
  if (want.accelerator === 'cpu') return null;
  if (ledger.leases.filter((lease) => lease.accelerator !== 'cpu').length >= limits.accelerated)
    return 'accelerated';
  if (!metered && freeUsed(ledger.freeUse, now) >= freeAllowance(now)) return 'usage';
  return inStock(want.accelerator, now, metered) ? null : 'stock';
}

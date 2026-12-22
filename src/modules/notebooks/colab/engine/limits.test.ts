import { describe, expect, it } from 'vitest';
import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { balance, endingOf, exhaustedAt, freeAllowance, freeUsed, inStock, refusal, settle } from './limits';
import type { Grant, Lease, Ledger } from './limits';

const T = 1_900_000_000_000;
const lease = (patch: Partial<Lease> = {}): Lease => ({
  id: 'a',
  accelerator: 'cpu',
  highRam: false,
  startedAt: T,
  lastActiveAt: T,
  metered: false,
  spentUnits: 0,
  ...patch
});
const grant = (patch: Partial<Grant> = {}): Grant => ({
  id: 'g',
  units: 100,
  left: 100,
  at: T,
  expiresAt: T + 90 * DAY,
  ...patch
});
const ledger = (patch: Partial<Ledger> = {}): Ledger => ({
  tier: 'free',
  leases: [],
  grants: [],
  freeUse: [],
  settledAt: T,
  ...patch
});
const stockedAt = (id: 't4' | 'a100', paying: boolean): number => {
  for (let at = T; ; at += HOUR) if (inStock(id, at, paying)) return at;
};

describe('ends of a runtime', () => {
  it('idle after 90 minutes', () => {
    const { ended, ledger: after } = settle(ledger({ leases: [lease()] }), T + DAY);
    expect(ended).toMatchObject([{ reason: 'idle', at: T + 90 * MINUTE }]);
    expect(after).toMatchObject({ leases: [], settledAt: T + DAY });
  });
  it('12 hours at the latest, however busy', () => {
    const busy = lease({ lastActiveAt: T + 11.9 * HOUR });
    expect(settle(ledger({ leases: [busy] }), T + 11.95 * HOUR).ended).toEqual([]);
    expect(settle(ledger({ leases: [busy] }), T + 13 * HOUR).ended).toMatchObject([
      { reason: 'longest', at: T + 12 * HOUR }
    ]);
  });
  it('Pro+ keeps it for 24 hours without anybody there', () =>
    expect(
      endingOf(lease({ metered: true }), ledger({ tier: 'pro+', leases: [lease()], grants: [grant()] }), T).at
    ).toBe(T + DAY));
  it('a free GPU ends with the allowance', () => {
    const gpu = lease({ accelerator: 't4', lastActiveAt: T + 11 * HOUR });
    const { ended, ledger: after } = settle(ledger({ leases: [gpu] }), T + 11 * HOUR);
    expect(ended[0].reason).toBe('usage');
    expect(ended[0].at - T).toBeCloseTo(freeAllowance(T), 0);
    expect(freeUsed(after.freeUse, ended[0].at)).toBeCloseTo(freeAllowance(T), 0);
  });
});

describe('compute units', () => {
  it('are spent by the hour', () => {
    const l4 = lease({ accelerator: 'l4', metered: true, lastActiveAt: T + 2 * HOUR });
    const { ledger: after } = settle(ledger({ leases: [l4], grants: [grant()] }), T + 2 * HOUR);
    expect(balance(after.grants, T + 2 * HOUR)).toBeCloseTo(100 - 3.08);
    expect(after.leases[0].spentUnits).toBeCloseTo(3.08);
  });
  it('give the same result in one step and in many', () => {
    const start = ledger({
      leases: [
        lease({ accelerator: 'a100', metered: true, lastActiveAt: T + 3 * HOUR }),
        lease({ id: 'b', metered: true, lastActiveAt: T + 3 * HOUR })
      ],
      grants: [grant({ left: 30 }), grant({ id: 'soon', left: 4, expiresAt: T + 30 * MINUTE })]
    });
    const once = settle(start, T + 3 * HOUR).ledger;
    let many = start;
    for (let at = T; at <= T + 3 * HOUR; at += 7 * MINUTE) many = settle(many, at).ledger;
    many = settle(many, T + 3 * HOUR).ledger;
    expect(balance(many.grants, T + 3 * HOUR)).toBeCloseTo(balance(once.grants, T + 3 * HOUR), 6);
    expect(many.leases[0].spentUnits).toBeCloseTo(once.leases[0].spentUnits, 6);
  });
  it('soonest to expire first, and expired ones are gone', () => {
    const grants = [grant({ left: 10 }), grant({ id: 'soon', left: 5, expiresAt: T + HOUR })];
    expect(exhaustedAt(grants, T, 10)).toBe(T + 1.5 * HOUR);
    expect(exhaustedAt(grants, T, 1)).toBe(T + 11 * HOUR);
    expect(balance(grants, T + 2 * HOUR)).toBe(10);
  });
  it('disconnect when they are used up', () => {
    const a100 = lease({ accelerator: 'a100', metered: true, lastActiveAt: T + 5 * HOUR });
    const { ended } = settle(ledger({ leases: [a100], grants: [grant({ left: 5.3 })] }), T + 5 * HOUR);
    expect(ended).toMatchObject([{ reason: 'units', at: T + HOUR }]);
    expect(ended[0].lease.spentUnits).toBeCloseTo(5.3);
  });
});

describe('starting', () => {
  it('needs units for better machines and high RAM', () => {
    expect(refusal(ledger(), { accelerator: 'a100', highRam: false }, T)).toBe('units');
    expect(refusal(ledger(), { accelerator: 'cpu', highRam: true }, T)).toBe('units');
    const at = stockedAt('a100', true);
    expect(
      refusal(
        ledger({ grants: [grant({ expiresAt: at + DAY })] }),
        { accelerator: 'a100', highRam: true },
        at
      )
    ).toBeNull();
  });
  it('allows one free GPU at a time and none after the allowance', () => {
    const at = stockedAt('t4', false);
    expect(refusal(ledger(), { accelerator: 't4', highRam: false }, at)).toBeNull();
    expect(
      refusal(ledger({ leases: [lease({ accelerator: 't4' })] }), { accelerator: 't4', highRam: false }, at)
    ).toBe('accelerated');
    const used = ledger({ freeUse: [{ from: at - 9 * HOUR, to: at - HOUR }] });
    expect(refusal(used, { accelerator: 't4', highRam: false }, at)).toBe('usage');
    expect(refusal(used, { accelerator: 'cpu', highRam: false }, at)).toBeNull();
    expect(freeUsed(used.freeUse, at + DAY)).toBe(0);
  });
});

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { bus } from '@/kernel/bus';
import { onTask, runDueTasks, schedule } from '@/kernel/scheduler';
import { createSlice, slices } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';
import {
  charge,
  credit,
  issueCard,
  looksLikeRealCard,
  money,
  openAccount,
  refund,
  subscribe
} from '@/world/money';
import { costUsd, priceOf } from '@/brain/models';
import { persona } from '@/world/personas';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'test.ping': { n: number };
  }
}

const start = clock.now();
beforeEach(() => money.reset());
afterEach(() => bus.clear());

describe('money', () => {
  it('takes money once, declines what is not there, and refunds', () => {
    const account = openAccount({
      kind: 'checking',
      institution: 'chase',
      name: 'Checking',
      balanceCents: 10_000
    });
    const card = issueCard({ accountId: account.id, kind: 'debit', label: 'Debit' });
    const paid = charge({
      source: { cardId: card.id },
      amountCents: 4_000,
      merchant: 'Shop',
      category: 'shopping'
    });
    expect(paid.ok).toBe(true);
    expect(money.get().accounts[account.id].balanceCents).toBe(6_000);
    const declined = charge({
      source: { cardId: card.id },
      amountCents: 6_001,
      merchant: 'Shop',
      category: 'shopping'
    });
    expect(declined).toMatchObject({ ok: false, reason: 'insufficient_funds' });
    expect(money.get().accounts[account.id].balanceCents).toBe(6_000);
    if (paid.ok) refund(paid.txn.id);
    expect(money.get().accounts[account.id].balanceCents).toBe(10_000);
  });

  it('never issues a card number that could be real', () => {
    const account = openAccount({ kind: 'checking', institution: 'chase', name: 'Checking' });
    for (let i = 0; i < 400; i++)
      for (const network of ['visa', 'mastercard', 'amex'] as const)
        expect(
          looksLikeRealCard(issueCard({ accountId: account.id, kind: 'virtual', label: 'x', network }).pan)
        ).toBe(false);
    expect(looksLikeRealCard('4242 4242 4242 4242')).toBe(true);
  });

  it('renews subscriptions on schedule and cancels them when the money is gone', async () => {
    const account = openAccount({
      kind: 'checking',
      institution: 'chase',
      name: 'Checking',
      balanceCents: 5_000
    });
    const sub = subscribe({
      merchant: 'Pro',
      plan: 'Monthly',
      amountCents: 2_000,
      interval: 'month',
      source: { accountId: account.id },
      category: 'software'
    });
    expect(sub.ok).toBe(true);
    for (let i = 0; i < 80; i++) {
      clock.advance(DAY);
      while (runDueTasks(clock.now())) await Promise.resolve();
    }
    // 2,000 at once, 2,000 after a month, then 1,000 is not enough: dunning runs out and it is cancelled.
    expect(money.get().accounts[account.id].balanceCents).toBe(1_000);
    expect(Object.values(money.get().subscriptions)[0].status).toBe('canceled');
    credit({ accountId: account.id, amountCents: 100, merchant: 'Interest', category: 'interest' });
    expect(money.get().accounts[account.id].balanceCents).toBe(1_100);
  });
});

describe('scheduler', () => {
  it('runs due work in order, replaces by key and retries', async () => {
    const seen: number[] = [];
    let failures = 1;
    onTask('test.ping', ({ n }) => {
      if (n === 3 && failures--) return { retryIn: HOUR };
      seen.push(n);
    });
    schedule('test.ping', { n: 1 }, { in: 2 * HOUR });
    schedule('test.ping', { n: 99 }, { in: HOUR, key: 'k' });
    schedule('test.ping', { n: 2 }, { in: HOUR, key: 'k' });
    schedule('test.ping', { n: 3 }, { in: HOUR });
    clock.advance(3 * HOUR);
    runDueTasks(clock.now());
    await Promise.resolve();
    expect(seen).toEqual([2, 1]);
    clock.advance(2 * HOUR);
    runDueTasks(clock.now());
    await Promise.resolve();
    expect(seen).toEqual([2, 1, 3]);
  });
});

describe('storage', () => {
  it('keeps slices and secrets apart in exports', () => {
    createSlice('t_open', () => ({ a: 1 }));
    createSlice('t_secret', () => ({ key: 'sk-ant-x' }), { secret: true });
    const dump = slices.exportAll();
    expect(dump.t_open).toEqual({ a: 1 });
    expect(JSON.stringify(dump)).not.toContain('sk-ant');
  });

  it('behaves like a filesystem', async () => {
    await vfs.write('t', '/workspace/a/b.txt', 'hello');
    expect((await vfs.list('t', '/workspace')).map((e) => e.name)).toEqual(['a']);
    await vfs.copy('t', '/workspace/a', 't2', '/copy');
    expect(await vfs.readText('t2', '/copy/b.txt')).toBe('hello');
    await vfs.move('t', '/workspace/a/b.txt', '/workspace/c.txt');
    expect(await vfs.exists('t', '/workspace/a/b.txt')).toBe(false);
    await expect(vfs.read('t', '/nope')).rejects.toThrow('ENOENT');
    await vfs.rm('t', '/workspace');
    expect(await vfs.exists('t', '/workspace/c.txt')).toBe(false);
  });
});

describe('claude pricing', () => {
  it('matches the published Haiku 5.5 rates', () => {
    const price = priceOf('claude-haiku-5-5');
    expect(costUsd(price, { input_tokens: 1_000, output_tokens: 1_000 })).toBeCloseTo(0.0006, 8);
    expect(costUsd(price, { input_tokens: 200_000, output_tokens: 0 })).toBeCloseTo(0.1, 8);
  });
});

it('invents the same person for the same seed', () => {
  expect(persona('abc')).toMatchObject({ id: persona('abc').id, name: persona('abc').name });
  expect(clock.now()).toBeGreaterThanOrEqual(start);
});

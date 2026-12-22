import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { brain } from '@/brain';
import { bus } from '@/kernel/bus';
import { DAY } from '@/kernel/clock';
import { headlines, publishHeadline } from '@/world/headlines';
import { addJump, factorOf, judge, jumps, startJumps, worldFactor } from './jumps';

const jump = (move: number, lasting = 0.5) =>
  addJump({ ticker: 'NVDA', at: 0, move, lasting, halfLife: 10 * DAY, why: 'x' });

beforeEach(() => {
  jumps.reset();
  headlines.reset();
});
afterEach(() => {
  vi.restoreAllMocks();
  bus.clear();
});

describe('worldFactor', () => {
  it('is one without events, before them, and for other shares', () => {
    jump(0.1);
    expect(worldFactor('AAPL', DAY)).toBe(1);
    expect(worldFactor('NVDA', -1)).toBe(1);
  });

  it('jumps, wears off and keeps the lasting part', () => {
    jump(0.2);
    expect(worldFactor('NVDA', 0)).toBeCloseTo(1.2);
    expect(worldFactor('NVDA', 10 * DAY)).toBeCloseTo(1.15);
    expect(worldFactor('NVDA', 1000 * DAY)).toBeCloseTo(1.1);
  });

  it('multiplies and stays within bounds', () => {
    for (let i = 0; i < 40; i++) jump(-0.35, 1);
    expect(worldFactor('NVDA', 0)).toBe(0.2);
    expect(factorOf([], 'NVDA', 0)).toBe(1);
  });

  it('gives small news a small say', () => {
    expect(
      addJump({ ticker: 'A', move: 0.9, lasting: 1, halfLife: DAY, why: '', importance: 0.1 }).move
    ).toBeCloseTo(0.06);
  });
});

describe('judging events', () => {
  it('asks once per event and ignores nonsense', async () => {
    startJumps();
    publishHeadline({ title: 'Tiny', facts: '', kind: 'other', about: 'player', importance: 0.02, tags: [] });
    const { at } = publishHeadline({
      title: 'Acme orders 40,000 chips from NVIDIA',
      facts: '$1.2B',
      kind: 'other',
      about: 'world',
      importance: 0.6,
      tags: []
    });
    expect(jumps.get().waiting).toHaveLength(1);
    const json = vi.spyOn(brain, 'json').mockResolvedValue({
      moves: [
        { event: 1, ticker: 'nvda', percent: 3, lasting: 0.6, halfLifeDays: 5, why: 'big order' },
        { event: 1, ticker: 'NVDA', percent: 9, lasting: 0.6, halfLifeDays: 5, why: 'twice' },
        { event: 7, ticker: 'AMD', percent: 3, lasting: 0.6, halfLifeDays: 5, why: 'no such event' },
        { event: 1, ticker: 'not a ticker', percent: 3, lasting: 0.6, halfLifeDays: 5, why: '' }
      ]
    } as never);
    await judge();
    await judge();
    expect(json).toHaveBeenCalledTimes(1);
    expect(jumps.get().items).toHaveLength(1);
    expect(worldFactor('NVDA', at)).toBeCloseTo(1.03);
  });
});

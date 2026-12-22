// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { relatedNames } from '../../engine/tlds';
import { blend, useFreeNames } from './free-names';
import type { DomainQuote } from '@/contracts/web';

const check = vi.hoisted(() => vi.fn<(name: string) => Promise<DomainQuote>>());
vi.mock('@/kernel/services', () => ({ service: () => ({ checkDomain: check }) }));

const quote = (name: string, more: Partial<DomainQuote>): DomainQuote => ({
  name,
  available: false,
  premium: false,
  priceCents: 1000,
  renewalCents: 1000,
  minYears: 1,
  ...more
});
const settle = (): Promise<void> => act(() => new Promise<void>((done) => setTimeout(done, 20)));

type Found = ReturnType<typeof useFreeNames>;
let result: Found;
let root: ReturnType<typeof createRoot>;
function Probe({
  others,
  want,
  tell
}: {
  others: string[];
  want: number;
  tell: (found: Found) => void;
}): null {
  tell(useFreeNames('n.com', others, want, 'Namecheap'));
  return null;
}
const tell = (found: Found): void => void (result = found);
const show = (others: string[], want: number): Promise<void> =>
  act(async () => root.render(createElement(Probe, { others, want, tell })));

describe('names that can be had', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    check.mockReset();
    root = createRoot(document.createElement('div'));
  });
  afterEach(() => act(() => root.unmount()));

  it('looks further until enough of them are free and keeps the taken ones apart', async () => {
    const others = Array.from({ length: 30 }, (_, i) => `n${i}.com`);
    check.mockImplementation((name) =>
      Promise.resolve(quote(name, { available: name === 'n9.com' || Number(name.slice(1, -4)) > 14 }))
    );
    await show(others, 4);
    for (let i = 0; i < 12; i++) await settle();
    expect(result.free).toEqual(['n9.com', 'n15.com', 'n16.com', 'n17.com']);
    expect(result.taken).toHaveLength(14);
    expect(result.quotes['n.com']?.available).toBe(false);
    expect(result.more).toBe(true);
    expect(check).toHaveBeenCalledTimes(19);
    await show(others, 100);
    for (let i = 0; i < 6; i++) await settle();
    expect(result.free).toHaveLength(16);
    expect(result.more).toBe(false);
  });

  it('does not run through the whole list when nobody answers', async () => {
    const others = Array.from({ length: 30 }, (_, i) => `n${i}.com`);
    check.mockImplementation((name) =>
      name === 'n1.com'
        ? Promise.reject(new Error('offline'))
        : Promise.resolve(quote(name, { unknown: true }))
    );
    await show(others, 5);
    for (let i = 0; i < 4; i++) await settle();
    expect(check).toHaveBeenCalledTimes(6);
    expect(result.taken).toEqual([]);
  });

  it('finds names around a word without saying a word twice', () => {
    const names = relatedNames('corxlabs');
    expect(names.slice(0, 3)).toEqual(['corxlabsapp.com', 'corxlabshq.com', 'getcorxlabs.com']);
    expect(names.some((name) => name.includes('labslabs'))).toBe(false);
    expect(new Set(names).size).toBe(names.length);
    expect(blend(['a', 'b', 'c', 'd'], ['1', '2', '3'])).toEqual(['a', 'b', '1', 'c', 'd', '2', '3']);
  });
});

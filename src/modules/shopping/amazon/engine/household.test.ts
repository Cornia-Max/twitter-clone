import { afterEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { arrive, presents } from '@/modules/brands/engine/gifts';
import { brands } from '@/modules/brands/engine/state';
import { provide } from '@/kernel/services';
import { household } from './household';
import type { Gift } from '@/modules/brands/engine/state';

const gift = (id: string, change: Partial<Gift>): Gift => ({
  id,
  actorId: 'org:wendys.com',
  accountId: 'me',
  handle: 'Wendys',
  name: 'Wendy’s',
  what: 'a chili',
  kind: 'food',
  valueCents: 600,
  at: clock.now(),
  until: clock.now() + DAY,
  sentAt: clock.now(),
  ...change
});

describe('what brands send', () => {
  afterEach(() => void vi.useRealTimers());

  it('stands at home once it has arrived: a meal for the evening, shoes for good', () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-23T18:00:00Z'), toFake: ['Date'] });
    provide('brands', { presents } as never);
    brands.set((s) => {
      s.gifts = [
        gift('g1', { sent: 'a large chili, 14 Hope Road, Kingston' }),
        gift('g2', { name: 'Brooks', kind: 'parcel', what: 'running shoes', sent: undefined }),
        gift('g3', { name: 'Runpod', kind: 'credits', what: '$50 in credits' })
      ];
    });
    expect(household.things()).toEqual([]);
    for (const id of ['g1', 'g2', 'g3']) arrive(id, clock.now());
    expect(household.things().toSorted()).toEqual([
      'a large chili, sent by Wendy’s for free',
      'running shoes, sent by Brooks for free'
    ]);
    vi.setSystemTime(Date.now() + 14 * HOUR);
    expect(household.things()).toEqual(['running shoes, sent by Brooks for free']);
  });
});

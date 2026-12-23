import { expect, it } from 'vitest';
import { clock, HOUR } from '@/kernel/clock';
import { phoneTalks } from './calls/state';
import { addSource, matters } from './registry';
import type { Matter, Pilot } from './types';

it('decides about one thing once, and knows in writing what was said on the phone', async () => {
  const matter = {
    id: 'talk:messages:1',
    area: 'mail',
    title: 'Marcus',
    actorId: 'marcus',
    facts: 'He asks.',
    acts: []
  };
  const stop = addSource({ id: 'talk', list: () => [matter, { ...matter }] as unknown as Matter[] });
  const talk = {
    id: 'call_1',
    actorId: 'marcus',
    state: 'done',
    title: 'Loan of $90,000',
    result: 'Said no',
    lines: [{ by: 'bot', text: 'No, we do not take the loan of $90,000.' }]
  };
  phoneTalks.set((s) => void (s.talks = [{ ...talk, at: clock.now() - HOUR } as never]));
  const found = await matters({ companyId: 'co' } as Pilot);
  expect(found).toHaveLength(1);
  expect(found[0].facts).toContain('You: No, we do not take the loan of $90,000.');
  phoneTalks.reset();
  expect((await matters({ companyId: 'co' } as Pilot))[0].facts).toBe('He asks.');
  stop();
});

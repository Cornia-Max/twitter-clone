import { expect, it } from 'vitest';
import { clock, HOUR } from '@/kernel/clock';
import { noteCall, phoneFacts } from './calls/after';
import { phoneTalks } from './calls/state';
import { addSource, matters } from './registry';
import { autopilot, usedToday } from './state';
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
  phoneTalks.set((s) => void (s.talks[0].orders = ['Yes, we take it for $2,900.']));
  expect((await matters({ companyId: 'co' } as Pilot))[0].facts).toContain('decided and stands');
  phoneTalks.reset();
  expect((await matters({ companyId: 'co' } as Pilot))[0].facts).toBe('He asks.');
  stop();
});

it('knows that a question from the phone is settled once the player has answered it', () => {
  const talk = {
    id: 'call_2',
    companyId: 'co',
    title: 'Chase: the wire',
    result: 'On hold until you answer'
  };
  phoneTalks.set((s) => void (s.talks = [{ ...talk, open: ['Your answer'], at: clock.now() } as never]));
  expect(phoneFacts('co')[0]).toContain('Still open: Your answer.');
  const ask = { id: 'ask_1', matter: 'call:call_2', status: 'answered', answer: 'Yes, I sent it' };
  autopilot.set((s) => void (s.asks = [ask as never]));
  expect(phoneFacts('co')[0]).not.toContain('Still open');
  expect(phoneFacts('co')[0]).toContain('"Yes, I sent it"');
  phoneTalks.reset();
  autopilot.reset();
});

it('counts what it promises itself against the limit, and not what the player has allowed', () => {
  const talk = { id: 'call_3', companyId: 'co', at: clock.now(), seconds: 40, number: '1' };
  const pilot = { companyId: 'co', run: 'r' } as Pilot;
  const says = { title: 'Frames', what: 'Said yes', why: 'It fits.', promised: 2300_00 };
  noteCall(pilot, { ...talk, orders: ['Yes, we take them at $2,300.'] } as never, says);
  expect(usedToday('co')).toBe(0);
  noteCall(pilot, { ...talk, id: 'call_4', orders: ['Be friendly.'] } as never, says);
  expect(usedToday('co')).toBe(2300_00);
  autopilot.reset();
});

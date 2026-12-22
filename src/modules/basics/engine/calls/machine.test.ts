import { describe, expect, it } from 'vitest';
import { outcomeOf, step, talkTime } from './machine';
import type { Call, CallEvent } from './machine';

const fresh = (over: Partial<Call> = {}): Call => ({
  id: 'c',
  direction: 'out',
  number: '+1 (415) 555-0142',
  party: 'number:14155550142',
  phase: 'dialing',
  startedAt: 0,
  muted: false,
  lines: [],
  digits: '',
  ...over
});
const run = (call: Call, ...events: CallEvent[]): Call => events.reduce(step, call);
const says = (text: string): CallEvent => ({ type: 'say', line: { id: text, from: 'them', text, at: 0 } });

describe('a call', () => {
  it('is dialled, rings, is answered and ends', () => {
    const call = run(
      fresh(),
      { type: 'ring' },
      { type: 'connect', at: 1000, stage: 'person' },
      says('Hello?'),
      { type: 'end', at: 61_000, reason: 'hung_up' }
    );
    expect(call).toMatchObject({ phase: 'ended', end: 'hung_up', stage: 'person' });
    expect(call.lines).toHaveLength(1);
    expect(talkTime(call, 999_999)).toBe(60_000);
    expect(outcomeOf(call)).toBe('answered');
  });

  it('ignores what comes too late or makes no sense', () => {
    const cancelled = run(fresh(), { type: 'ring' }, { type: 'end', at: 5, reason: 'cancelled' });
    expect(step(cancelled, { type: 'connect', at: 6, stage: 'person' })).toBe(cancelled);
    expect(step(cancelled, says('Hi'))).toBe(cancelled);
    expect(step(cancelled, { type: 'end', at: 9, reason: 'remote' })).toBe(cancelled);
    expect(outcomeOf(cancelled)).toBe('cancelled');

    const ringing = run(fresh(), { type: 'ring' });
    expect(step(ringing, { type: 'mute', on: true })).toBe(ringing);
    expect(step(ringing, { type: 'digit', digit: '1' })).toBe(ringing);
    expect(step(ringing, { type: 'end', at: 1, reason: 'missed' })).toBe(ringing);
  });

  it('can be put on hold once, and taken back once', () => {
    const live = run(fresh(), { type: 'connect', at: 0, stage: 'person' });
    const held = step(live, { type: 'hold', at: 10 });
    expect(held.heldAt).toBe(10);
    expect(step(held, { type: 'hold', at: 20 })).toBe(held);
    const back = step(held, { type: 'hold', at: null });
    expect(back.heldAt).toBeUndefined();
    expect(step(back, { type: 'hold', at: null })).toBe(back);
  });

  it('takes keys on an open line only, and no letters', () => {
    const menu = run(fresh(), { type: 'connect', at: 0, stage: 'menu' });
    expect(run(menu, { type: 'digit', digit: '2' }, { type: 'digit', digit: '#' }).digits).toBe('2#');
    expect(step(menu, { type: 'digit', digit: 'a' })).toBe(menu);
  });

  it('is missed, declined or screened when it comes in', () => {
    const incoming = fresh({ direction: 'in', phase: 'incoming' });
    expect(outcomeOf(run(incoming, { type: 'end', at: 1, reason: 'missed' }))).toBe('missed');
    expect(outcomeOf(run(incoming, { type: 'end', at: 1, reason: 'declined' }))).toBe('declined');
    expect(step(incoming, says('Hi'))).toBe(incoming);
    const screened = run(incoming, { type: 'stage', stage: 'screening' }, says('It is about the parcel'));
    expect(screened).toMatchObject({ phase: 'incoming', stage: 'screening' });
    expect(run(screened, { type: 'connect', at: 3, stage: 'person' })).toMatchObject({
      phase: 'connected',
      stage: 'person'
    });
  });

  it('that only reached voicemail or a recording was no conversation', () => {
    const at = (stage: 'voicemail' | 'announcement'): Call =>
      run(
        fresh(),
        { type: 'ring' },
        { type: 'connect', at: 0, stage },
        { type: 'end', at: 9, reason: 'remote' }
      );
    expect(outcomeOf(at('voicemail'))).toBe('voicemail');
    expect(outcomeOf(at('announcement'))).toBe('failed');
    expect(outcomeOf(run(fresh(), { type: 'end', at: 1, reason: 'busy' }))).toBe('busy');
  });
});

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { earState } from '@/world/voice';
import { hangUp, pressKey, setHeld, setMuted, setTyping } from './calls';
import { callNow, calls } from './state';
import type * as Voice from '@/world/voice';
import type { Call } from './machine';

/* A call that is running, with a microphone that has heard something nobody has answered yet. */
let heard = '';
const asked = vi.hoisted(() => vi.fn());
vi.mock('@/world/voice', async (actual) => ({
  ...(await actual<typeof Voice>()),
  takeWords: () => {
    const words = heard;
    heard = '';
    return words;
  },
  talk: (question: unknown) => (asked(question), new Promise(() => undefined))
}));

const lines = (): string[] => (callNow.get().call?.lines ?? []).map(({ from, text }) => `${from}: ${text}`);
function connect(stage: Call['stage'] = 'person'): void {
  callNow.set((s) => {
    s.typing = false;
    s.call = {
      id: 'call_1',
      direction: 'out',
      number: '+14155550184',
      party: 'number:+14155550184',
      phase: 'connected',
      stage,
      startedAt: 0,
      connectedAt: 0,
      muted: false,
      lines: [],
      digits: ''
    };
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  heard = '';
  asked.mockClear();
});
afterEach(() => {
  callNow.set((s) => void (s.call = null));
  vi.useRealTimers();
});

it.each(['person', 'voicemail'] as const)('ends with what was just being said (%s)', (stage) => {
  connect(stage);
  heard = 'see you at six';
  hangUp();
  expect(calls.get().log[0].lines?.at(-1)).toMatchObject({ from: 'player', text: 'see you at six' });
});

it('sends the last words before it mutes, holds, or opens the keyboard', () => {
  connect();
  heard = 'one moment';
  setMuted(true);
  expect(lines()).toEqual(['player: one moment']);
  expect(callNow.get().call?.muted).toBe(true);
  setMuted(false);
  heard = 'wait for me';
  setHeld(true);
  expect(lines()).toContain('player: wait for me');
  setHeld(false);
  heard = 'it is written';
  setTyping(true);
  expect(lines()).toContain('player: it is written');
  expect(callNow.get().typing).toBe(true);
});

it('hands a number that was typed on the keypad to whoever asked for it, in one piece', async () => {
  connect();
  for (const key of '4607') pressKey(key);
  expect(lines()).toEqual([]);
  await vi.advanceTimersByTimeAsync(1600);
  expect(lines()).toEqual(['player: Keypad: 4607']);
  expect(earState.get().words).toBe('');
});

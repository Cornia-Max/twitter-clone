import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MAC } from './devices.fixture';
import type * as Voice from './index';

type Kit = typeof Voice;

/* The microphone and the voices of a browser, acted out: what is heard, when, and who answers what. */

interface Result extends Array<{ transcript: string }> {
  isFinal: boolean;
}
let live: FakeRecognition | null = null;
class FakeRecognition {
  results: Result[] = [];
  onstart?: () => void;
  onresult?: (event: { results: Result[] }) => void;
  onend?: () => void;
  start(): void {
    this.results = [];
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    live = this;
    setTimeout(() => live === this && this.onstart?.(), 40);
  }
  abort(): void {
    if (live === this) live = null;
    setTimeout(() => this.onend?.(), 5);
  }
}
class FakeUtterance {
  rate = 1;
  onstart?: () => void;
  onend?: () => void;
  onboundary?: (event: { name: string; charIndex: number }) => void;
  constructor(readonly text: string) {}
}
let timers: ReturnType<typeof setTimeout>[] = [];
const synthesis = {
  speaking: false,
  pending: false,
  getVoices: () => MAC,
  resume: () => undefined,
  cancel: () => {
    timers.forEach(clearTimeout);
    synthesis.speaking = false;
  },
  speak: (words: FakeUtterance) => {
    synthesis.speaking = true;
    const each = 300;
    const starts = [...words.text.matchAll(/\S+/g)].map(({ index }) => index);
    timers = [
      setTimeout(() => words.onstart?.(), 20),
      ...starts.map((charIndex, i) =>
        setTimeout(() => words.onboundary?.({ name: 'word', charIndex }), 20 + i * each)
      ),
      setTimeout(
        () => {
          synthesis.speaking = false;
          words.onend?.();
        },
        40 + starts.length * each
      )
    ];
  }
};

let kit: Kit;
let turns: string[] = [];
let begun = 0;
const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0) Chrome/143.0.0.0 Safari/537.36';
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) Chrome/143.0.0.0 Mobile Safari/537.36';

async function open(agent = DESKTOP): Promise<void> {
  vi.stubGlobal('SpeechRecognition', FakeRecognition);
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  vi.stubGlobal('speechSynthesis', synthesis);
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(agent);
  vi.resetModules();
  kit = await import('./index');
  kit.openEar({
    onSpeech: () => {
      begun++;
      kit.hush();
    },
    onTurn: (text) => void turns.push(text)
  });
  await pass(100);
}
const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
/** The service sends what it understands so far. `piece`: which part of the talk it is about. */
function hear(
  text: string,
  isFinal = false,
  piece = live?.results.length ? live.results.length - 1 : 0
): void {
  if (!live) return;
  live.results[piece] = Object.assign([{ transcript: text }], { isFinal });
  live.onresult?.({ results: live.results });
}
const they = (text: string): void =>
  void kit.say({ text, who: { seed: 'a', gender: 'female', accents: ['en-US'] } });

beforeEach(() => {
  vi.useFakeTimers();
  turns = [];
  begun = 0;
});
afterEach(() => {
  kit.closeEar();
  kit.hush();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('hands over what was said right before the player hangs up', async () => {
  await open();
  hear('hi this is Alex call me back before six');
  await pass(200);
  expect(turns).toEqual([]);
  expect(kit.takeWords()).toBe('hi this is Alex call me back before six');
  await pass(3000);
  expect(turns).toEqual([]);
  expect(kit.takeWords()).toBe('');
});

it('is not asked twice because the service corrects itself', async () => {
  await open();
  hear('I wanna come over today');
  await pass(1000);
  hear('I want to come over today', true);
  await pass(3000);
  expect(turns).toEqual(['I wanna come over today']);
  expect(begun).toBe(1);
});

it('takes an answer that repeats the question', async () => {
  await open();
  they('Cash or card?');
  await pass(1500);
  hear('card');
  await pass(1200);
  expect(turns).toEqual(['card']);
});

it('stops a recording when one of its choices is named', async () => {
  await open();
  they(
    'Thank you for calling. For billing and payments, press 1. For lost or stolen cards, press 2. To speak'
  );
  await pass(4200);
  hear('billing and payments');
  expect(begun).toBe(1);
  expect(kit.isSpeaking()).toBe(false);
  await pass(1200);
  expect(turns).toEqual(['billing and payments']);
});

it('hears a yes that is said into the last word of a question', async () => {
  await open();
  they('So is this about the couch then?');
  await pass(1900);
  hear('yes');
  expect(begun).toBe(0);
  await pass(700);
  hear('Yes.', true);
  await pass(900);
  expect(turns).toEqual(['Yes.']);
});

it('lets them go on when the player only nods', async () => {
  await open();
  they('So I went there and I waited for about an hour and then nobody came to the door.');
  await pass(1500);
  hear('yeah');
  await pass(1800);
  hear('yeah okay');
  await pass(6000);
  expect(begun).toBe(0);
  hear('did you ring the bell', false, 1);
  await pass(1200);
  expect(turns).toEqual(['did you ring the bell']);
});

it('does not answer the voices that come back through the loudspeaker', async () => {
  await open();
  they('Thanks for calling Chase, this is Dana.');
  they('How can I help you today?');
  const words = 'thanks for calling chase this is dana how can I help you today'.split(' ');
  await pass(900);
  for (let i = 1; i <= words.length; i++) {
    hear(words.slice(0, i).join(' '));
    await pass(300);
  }
  await pass(3000);
  expect([begun, turns]).toEqual([0, []]);
  hear('my card is gone', false, 1);
  await pass(1200);
  expect(turns).toEqual(['my card is gone']);
});

it('takes turns with the voices on a phone, and a tap opens the microphone', async () => {
  await open(ANDROID);
  they('Well let me tell you a very long story about my week.');
  await pass(900);
  expect(kit.earState.get().status).toBe('waiting');
  expect(live).toBeNull();
  kit.cutIn();
  await pass(100);
  expect([begun, kit.isSpeaking(), kit.earState.get().status]).toEqual([1, false, 'on']);
  hear('sorry I have to go');
  await pass(1200);
  expect(turns).toEqual(['sorry I have to go']);
});

it('comes back to a voice channel after a phone call, and is muted when it was', async () => {
  await open();
  const said: string[] = [];
  kit.joinRoom({ id: 'channel', people: [], hear: { onTurn: (text) => void said.push(text) } });
  await pass(100);
  kit.joinRoom({ id: 'phone' });
  expect(kit.inRoom('channel')).toBe(false);
  expect(live).toBeNull();
  kit.leaveRoom('phone');
  await pass(100);
  hear('I am back');
  // Nobody loses the end of a sentence by muting themselves.
  kit.openMicrophone('channel', false);
  expect(said).toEqual(['I am back']);
  expect(live).toBeNull();
  kit.leaveRoom('channel');
});

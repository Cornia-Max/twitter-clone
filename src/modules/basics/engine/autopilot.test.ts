import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { service } from '@/kernel/services';
import { os } from '@/os/api';
import { actors, rememberActor } from '@/world/actors';
import { autopilot, goodLimits, pilotOf, startPilot, stopPilot } from '@/world/autopilot';
import { liveCall, onTheLine, phoneTalks } from '@/world/autopilot/calls';
import { matterOf } from '@/world/autopilot/registry';
import { persona } from '@/world/personas';
import { player } from '@/world/player';
import { callKind } from '@/world/ringing';
import { startAutopilotCalls } from './autopilot';
import { startCalls } from './calls/calls';
import { callNow, calls } from './calls/state';
import { isBlocked } from './contacts';
import { contactsState } from './contacts-state';
import type { Player } from '@/contracts/identity';
import type * as Voice from '@/world/voice';

/* Autopilot on the phone, with Claude played by a few fixed answers: who speaks when, and when nothing more may happen. */

const asked: { task: string; prompt: string }[] = [];
const words: { says: string; over?: boolean; costs_usd?: number; kind?: string }[] = [];
let settled: object | undefined;
vi.mock('@/brain', () => ({
  brain: {
    json: async ({ task, prompt }: { task: string; prompt: string }) => {
      asked.push({ task, prompt });
      if (task === 'autopilot.call')
        return {
          kind: 'routine',
          costs_usd: 0,
          comes_in: false,
          sure: true,
          theirs: false,
          trick: false,
          over: false,
          says: 'Go on.',
          ...words.shift()
        };
      if (task === 'autopilot.call.after' && settled) return settled;
      return new Promise(() => undefined);
    }
  },
  brainAvailable: () => true,
  usage: { get: () => ({ days: {} }) },
  BrainError: class extends Error {}
}));
vi.mock('@/world/voice', async (actual) => ({
  ...(await actual<typeof Voice>()),
  openEar: () => undefined,
  talk: async ({ onSentence }: { onSentence?: (text: string) => void }) => {
    onSentence?.('We have an offer.');
    return { actions: [], says: 'We have an offer.' };
  }
}));

let stops: (() => void)[] = [];
const pass = async (ms: number): Promise<void> => {
  for (let i = 0; i < ms; i += 500) await vi.advanceTimersByTimeAsync(500);
  runDueTasks(clock.now());
  await vi.advanceTimersByTimeAsync(0);
};
beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 5, 3, 18) });
  for (const slice of [calls, callNow, player, actors, os, autopilot, phoneTalks, liveCall, contactsState])
    slice.reset();
  asked.length = words.length = 0;
  settled = undefined;
  player.set(
    (s) =>
      void (s.me = {
        firstName: 'Alex',
        lastName: 'Rivera',
        phone: '(415) 555-0142',
        home: { city: 'San Francisco', country: 'United States', timezone: 'America/Los_Angeles' },
        setupComplete: true
      } as Player)
  );
  rememberActor({ ...persona('ann'), id: 'ann', name: 'Ann Lee' });
  stops = [...startCalls(), ...startAutopilotCalls()];
  startPilot('co', 'Larkfield', goodLimits(5_000_000));
});
afterEach(() => {
  stops.splice(0).forEach((end) => end());
  callNow.set((s) => void (s.call = null));
  vi.useRealTimers();
});
const ring = (more = {}): void =>
  service('calls').ring({ actorId: 'ann', situation: 'She wants to sell something.', ...more });
const lines = (): [string, string][] => (phoneTalks.get().talks[0]?.lines ?? []).map((l) => [l.by, l.text]);

it('picks up after one ring, says what it is, and the phone goes on undisturbed', async () => {
  ring();
  expect(callNow.get()).toMatchObject({
    minimized: true,
    call: { phase: 'incoming', bot: { audible: false } }
  });
  expect(liveCall.get().call).toMatchObject({ step: 'ringing' });
  await pass(3000);
  expect(callNow.get().call?.phase).toBe('connected');
  expect(lines()[0]).toEqual([
    'bot',
    'Hi, this is Autopilot, the assistant of Alex at Larkfield. How can I help?'
  ]);
});

it('leaves friends to the player, and everybody when it is set to nobody', async () => {
  actors.set((s) => void (s.byId.ann.relation.familiarity = 60));
  ring();
  expect(callNow.get().call?.bot).toBeUndefined();
  // Nobody picks up: it takes a message instead of the voicemail box.
  await pass(26_000);
  expect(callNow.get().call).toMatchObject({ phase: 'connected', bot: { name: 'Autopilot' } });
  expect(lines()[0][1]).toContain('Can I take a message?');
  callNow.set((s) => void (s.call = null));
  phoneTalks.set((s) => void (s.takes = 'none'));
  actors.set((s) => void (s.byId.ann.relation.familiarity = 0));
  ring();
  expect(callNow.get().call?.bot).toBeUndefined();
});

it('hangs up on a robot, blocks the number and needs no Claude for it', async () => {
  callKind('test.robot', { quiet: true, recording: () => ({ says: ['Your account is suspended.'] }) });
  ring({ spam: true, matter: { kind: 'test.robot', ref: 'x' } });
  const { number } = callNow.get().call!;
  await pass(20_000);
  expect(callNow.get().call?.phase ?? 'ended').toBe('ended');
  expect(isBlocked(number)).toBe(true);
  expect(asked).toEqual([]);
  expect(autopilot.get().log[0].what).toContain('blocked');
});

it('tells the bank of the player whether the payment was made here, and what is private otherwise it does not', async () => {
  callKind('test.bank', { records: () => 'The wire of $90,000.00 to Harbor Point stands in the bank app.' });
  const answer = { kind: 'private', says: 'Yes, we sent the $90,000 to Harbor Point ourselves.' };
  words.push(answer);
  ring({ matter: { kind: 'test.bank', ref: 'p' } });
  await pass(30_000);
  expect(lines().filter(([by]) => by === 'bot')[1][1]).toBe(answer.says);
});

it('takes down what the police want and says nothing of the matter', async () => {
  const kind = 'police_or_court';
  words.push({ kind, says: 'Yes, we sent that order in November.' });
  words.push({
    kind,
    says: "I can't talk about the order. Alex decides that himself. What is his case number?"
  });
  ring({ situation: 'A detective asks about an order.' });
  await pass(30_000);
  const said = lines().filter(([by]) => by === 'bot');
  expect(said[1][1]).toBe(
    "I can't talk about the order. Alex decides that themselves. What is their case number?"
  );
});

it('sits in on an appointment, also with somebody the player knows well', async () => {
  actors.set((s) => void (s.byId.ann.relation.familiarity = 60));
  callKind('seat.meeting', {});
  ring({ matter: { kind: 'seat.meeting', ref: 'co:1' } });
  await pass(3000);
  expect(lines()[0][1]).toContain('I sit in for them today.');
});

it('says goodbye and nothing more once it is stopped in the middle', async () => {
  ring();
  await pass(4000);
  stopPilot('co');
  await pass(200);
  await pass(20_000);
  expect(callNow.get().call?.phase ?? 'ended').toBe('ended');
  expect(lines().at(-1)![1]).toMatch(/Goodbye/);
  // The caller may still think about it, it does not.
  expect(asked.filter(({ task }) => task.startsWith('autopilot'))).toEqual([]);
  expect(autopilot.get().log[0]).toMatchObject({ what: 'Broke off the call' });
});

it('does what was agreed, also when nothing is left for the player to answer', async () => {
  const act = {
    matter: 'm1',
    act: 'date',
    text: 'Talk with Ann about the shelf',
    usd: null,
    pick: '2026-06-04 14:00'
  };
  settled = {
    title: 'Ann Lee: the shelf',
    wanted: 'A date.',
    result: 'Agreed on Thursday',
    why: 'It fits.',
    open: [],
    kind: 'routine',
    costs_usd: 0,
    comes_in: true,
    acts: [act],
    ask: null
  };
  words.push({ says: 'Thursday at two it is. Goodbye.', over: true });
  ring();
  await pass(60_000);
  const line = autopilot.get().log.find((l) => l.act === 'date')!;
  expect(line).toMatchObject({ title: 'Ann Lee: the shelf', income: true });
  // The log looks the call up again when its turn comes, and calls everything off that is not found.
  const found = await matterOf(pilotOf('co')!, line.matter);
  expect(found?.stamp).toBe(line.stamp);
  expect(found?.acts.map(({ id }) => id)).toContain('date');
});

it('gives the call to the player who takes it over', async () => {
  ring();
  await pass(4000);
  onTheLine()?.takeOver();
  await pass(4000);
  expect(callNow.get().call).toMatchObject({ phase: 'connected', tookOver: 'Autopilot' });
  expect(callNow.get().call?.bot).toBeUndefined();
  expect(callNow.get().call?.lines.at(-1)).toMatchObject({ bot: true, text: 'One moment, here is Alex.' });
  expect(liveCall.get().call).toBeNull();
});

it('a page that was closed in the middle of a call still thinks about what was said', async () => {
  ring();
  await pass(8000);
  stops.splice(0).forEach((end) => end());
  callNow.set((s) => void (s.call = null));
  expect(phoneTalks.get().talks[0].state).toBe('on');
  stops = [...startCalls(), ...startAutopilotCalls()];
  await pass(6000);
  expect(asked.at(-1)?.task).toBe('autopilot.call.after');
});

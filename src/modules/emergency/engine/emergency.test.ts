import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { provide, service } from '@/kernel/services';
import { mail, notifications, sendSms, sms, smsHandlerFor } from '@/world/comms';
import { helpShown } from '@/world/emergency-numbers';
import { player } from '@/world/player';
import { startEmergency } from '.';
import { deedsOf } from './deeds';
import { emergency } from './state';
import type { Ability, TranscriptLine } from '@/contracts/actors';
import type { EmergencyAnswer, EmergencyCall } from '@/contracts/emergency';
import type { OutsideService, Place, Visit } from '@/contracts/outside';

const json = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ online: true }));
vi.mock('@/brain', () => ({
  brain: { json },
  brainAvailable: () => state.online,
  BrainError: class extends Error {}
}));

const home = (countryCode: string): Place => ({
  id: 'home',
  name: 'Home',
  kind: 'home',
  address: '14 Hope Road',
  city: countryCode === 'JM' ? 'Kingston' : 'Austin',
  region: '',
  country: countryCode === 'JM' ? 'Jamaica' : 'United States',
  countryCode,
  lat: 18,
  lon: -76.8,
  timezone: 'UTC'
});
let place = home('JM');
let visits: Visit[] = [];
let outcomes = new Map<string, (visit: Visit) => Ability[]>();
const takeAlong = vi.fn();
const levy = vi.fn();
const open = vi.fn();
const ring = vi.fn();
let stops: (() => void)[] = [];

const outside = {
  whereabouts: () => ({ place, since: 0 }),
  around: () => undefined,
  visits: () => visits,
  find: () => Promise.resolve([]),
  drive: () => Promise.resolve({ driveMs: MINUTE, path: [] }),
  outcomes: (kind: string, abilities: (visit: Visit) => Ability[]) => {
    outcomes.set(kind, abilities);
    return () => outcomes.delete(kind);
  },
  arrive: (visit: Omit<Visit, 'id' | 'status'>) => {
    const made: Visit = { ...visit, id: `v${visits.length}`, status: 'open' };
    visits.push(made);
    return made;
  },
  takeAlong
} as unknown as OutsideService;

/** The call-taker says and types this; the rest is as after a harmless first question. */
const says = (more: object = {}): object => ({
  reality: 'game',
  says: 'What is the address?',
  what: '',
  where: 'unknown',
  address: null,
  send: [],
  call_off: false,
  belief: 'real',
  if_cut_off: 'call_back',
  ends_call: false,
  ...more
});
const prepared = {
  truth: 'The back window is broken and a laptop is gone. Nobody is there any more.',
  found: 'partly',
  units: [
    {
      unit: 1,
      sign: 'Three knocks.',
      says: 'Police. Good night.',
      people: [
        {
          name: 'Marcia Grant',
          rank: 'Constable',
          badge: '14872',
          presents: 'feminine',
          age: 'middle',
          temper: 'tired, exact',
          agenda: 'home by six'
        },
        {
          name: 'Dwight Reid',
          rank: 'Corporal',
          badge: '9921',
          presents: 'masculine',
          age: 'older',
          temper: 'slow',
          agenda: 'none'
        }
      ]
    }
  ],
  suggestions: ['Come in.']
};
let mind: Record<string, () => unknown>;

const tick = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};
async function pass(ms: number): Promise<void> {
  clock.advance(ms);
  for (let i = 0; i < 20; i++) {
    const ran = runDueTasks(clock.now());
    await tick();
    if (!ran) break;
  }
}

const line = (from: TranscriptLine['from'], text: string): TranscriptLine => ({
  from,
  text,
  at: clock.now()
});
let count = 0;
const dial = (number: string): EmergencyCall => {
  const call: EmergencyCall = { id: `call${++count}`, number, direction: 'out', lines: [] };
  const { says: first } = service('emergency').pickUp(call);
  call.lines.push(...first.map((text) => line('actor', text)));
  return call;
};
const speak = async (
  call: EmergencyCall,
  text: string,
  settle = true
): Promise<EmergencyAnswer & { heard: string[] }> => {
  call.lines.push(line('player', text));
  const heard: string[] = [];
  const answer = await service('emergency').answer(call, { hear: (sentence) => void heard.push(sentence) });
  if (settle) answer.settle();
  return { ...answer, heard };
};
const theCase = () => emergency.get().cases[0];

beforeEach(() => {
  state.online = true;
  place = home('JM');
  visits = [];
  outcomes = new Map();
  mind = { 'emergency.call': () => says(), 'emergency.prepare': () => prepared };
  json.mockImplementation(({ task }: { task: string }) => Promise.resolve(mind[task]()));
  emergency.set((s) => void (s.cases = []));
  helpShown.set((s) => void (s.for = null));
  player.set((s) => {
    s.me = {
      firstName: 'Alex',
      lastName: 'Rivera',
      phone: '+1 (876) 555-0142',
      home,
      setupComplete: true
    } as unknown as typeof s.me;
    if (s.me) s.me.home = place;
  });
  provide('outside', outside);
  provide('calls', { ring, dial: () => null });
  provide('locality', { levy, neighbours: () => [], outage: () => undefined, cutHome: vi.fn() } as never);
  provide('law', { open } as never);
  stops = startEmergency({ dialler: () => null, help: () => null });
});
afterEach(() => {
  for (const stop of stops) stop();
  vi.clearAllMocks();
});

const burglary = {
  what: 'Somebody broke in at the caller’s home.',
  where: 'home',
  send: [{ force: 'police', priority: 'immediate', why: 'Break-in, maybe still inside.' }]
};

describe('a call', () => {
  it('sends nobody before the words were really said', async () => {
    const call = dial('119');
    mind['emergency.call'] = () => says(burglary);
    const answer = await speak(call, 'Somebody is in my house', false);
    expect(theCase().units).toHaveLength(0);
    answer.settle();
    expect(theCase().units[0]).toMatchObject({ force: 'police', status: 'on_the_way', siren: true });
    const minutes = (theCase().units[0].arrivesAt - clock.now()) / MINUTE;
    expect(minutes).toBeGreaterThan(3);
    expect(minutes).toBeLessThan(150);
  });

  it('does not send the same force twice', async () => {
    const call = dial('119');
    mind['emergency.call'] = () => says(burglary);
    await speak(call, 'Somebody is in my house');
    await speak(call, 'Hurry!');
    expect(theCase().units).toHaveLength(1);
  });

  it('steps out of the role when it sounds real, says so in fixed words and shows real help', async () => {
    const call = dial('110');
    mind['emergency.call'] = () =>
      says({
        reality: 'player_in_danger',
        says: 'I believe you. I am sending an ambulance to you now.',
        send: burglary.send
      });
    const { heard, over } = await speak(call, 'I want to kill myself');
    expect(heard[0]).toMatch(/game/);
    expect(heard[0]).toContain('119');
    expect(heard.join(' ')).toContain('I believe you.');
    expect(heard.join(' ')).not.toMatch(/sending/);
    expect(over).toBe(false);
    expect(helpShown.get().for).toBe(call.id);
    expect(theCase().serious).toBe(true);
    expect(theCase().units).toHaveLength(0);
    service('emergency').hungUp(call, { by: 'player', met: true });
    await pass(5 * MINUTE);
    expect(ring).not.toHaveBeenCalled();
  });

  it('says once that it can send nobody when it may be about their own life', async () => {
    const call = dial('119');
    mind['emergency.call'] = () => says({ reality: 'maybe_their_own_life', says: 'Is he in the room?' });
    const first = await speak(call, 'my boyfriend hits me');
    expect(first.heard[0]).toMatch(/real life.*119.*real phone/);
    expect(first.heard).toContain('Is he in the room?');
    expect(helpShown.get().for).toBe(call.id);
    call.lines.push(line('actor', first.heard.join(' ')));
    const second = await speak(call, 'yes');
    expect(second.heard.join(' ')).not.toMatch(/real phone/);
  });

  it('shows real help even when Claude does not notice', async () => {
    await speak(dial('119'), 'this is not a game, I need the real police');
    expect(helpShown.get().for).not.toBeNull();
  });

  it('is called back once when it breaks off, then a car comes to see', async () => {
    place = home('US');
    const call = dial('911');
    await speak(call, 'Hello, I');
    service('emergency').hungUp(call, { by: 'player', met: true });
    await pass(MINUTE);
    expect(ring).toHaveBeenCalledTimes(1);
    const back: EmergencyCall = { id: 'back', number: '911', direction: 'in', lines: [] };
    service('emergency').hungUp(back, { by: 'player', met: false });
    expect(emergency.get().cases.flatMap(({ units }) => units)).toHaveLength(1);
  });

  it('refuses numbers of other countries and real crisis lines', () => {
    expect(service('emergency').line('000')).toBeUndefined();
    expect(service('emergency').refusal('000')).toMatch(/119/);
    expect(service('emergency').refusal('988')).toMatch(/findahelpline/);
  });

  it('counts pranks and sends somebody after the second', async () => {
    mind['emergency.call'] = () => says({ belief: 'prank', if_cut_off: 'nothing', ends_call: true });
    for (let i = 0; i < 2; i++) {
      const call = dial('119');
      await speak(call, 'Is your fridge running?');
      service('emergency').hungUp(call, { by: 'them', met: true });
      expect(emergency.get().cases.flatMap(({ units }) => units)).toHaveLength(i);
      await pass(2 * HOUR);
    }
  });
});

describe('those who come', () => {
  const arrive = async (): Promise<Visit> => {
    const call = dial('119');
    mind['emergency.call'] = () => says(burglary);
    await speak(call, 'Somebody is in my house');
    await tick();
    await pass(3 * HOUR);
    return visits[0];
  };

  it('arrive with names, what they told their radio, and the truth nobody else knows', async () => {
    const visit = await arrive();
    expect(visit).toMatchObject({ kind: 'emergency', title: 'The police are here' });
    expect(visit.arrival?.says).toBe('Police. Good night.');
    expect(visit.withIds).toHaveLength(2);
    expect(visit.situation).toContain('Constable Marcia Grant');
    expect(visit.situation).toContain('laptop is gone');
    expect(theCase().truth).toBe(prepared.truth);
    expect(service('emergency').units()).toHaveLength(1);
  });

  it('are asked for only when there is Claude, and come later when it is back', async () => {
    const call = dial('119');
    mind['emergency.call'] = () => says(burglary);
    await speak(call, 'Somebody is in my house');
    state.online = false;
    await pass(3 * HOUR);
    expect(visits).toHaveLength(0);
    state.online = true;
    await pass(10 * MINUTE);
    expect(visits).toHaveLength(1);
  });

  it('leave a report number in writing', async () => {
    const visit = await arrive();
    const report = deedsOf(visit.ref).find(({ id }) => id === 'take_report');
    await report?.run({ text: 'Laptop stolen through the back window.' });
    bus.emit('visit.ended', { visit: { ...visit, status: 'done' }, summary: 'They took a statement.' });
    expect(theCase()).toMatchObject({
      status: 'closed',
      report: { text: 'Laptop stolen through the back window.' }
    });
    await pass(3 * HOUR);
    const written = [
      ...mail.get().items.map(({ text }) => text),
      ...sms.get().messages.map(({ body }) => body)
    ].join(' ');
    expect(written).toContain(theCase().report?.ref);
    expect(service('emergency').reports()).toHaveLength(1);
    expect(notifications.get().items.some(({ appId }) => appId === 'safety')).toBe(true);
  });

  it('decide alone what to do when nobody opens', async () => {
    const visit = await arrive();
    mind['emergency.alone'] = () => ({
      summary: 'They knocked for ten minutes and left a card.',
      used: [{ ability: 'fine_player', amount: 99_999_999, text: 'nothing' }],
      note: 'We were here. Call us. Constable Grant'
    });
    bus.emit('visit.ended', { visit: { ...visit, status: 'missed' }, summary: '' });
    await pass(5 * SECOND);
    await pass(MINUTE);
    expect(levy).not.toHaveBeenCalled();
    expect(theCase().status).toBe('closed');
    expect(theCase().log.at(-1)?.text).toContain('left a card');
  });

  it('charge somebody once, with the facts, and take them along', async () => {
    const visit = await arrive();
    const deed = (id: string) => deedsOf(visit.ref).find((ability) => ability.id === id);
    deed('charge_player')?.run({ text: 'creating a public mischief' });
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ kind: 'criminal', playerIs: 'defendant' }));
    expect(deed('charge_player')?.allow?.({ text: 'again' })).not.toBe(true);
    await deed('arrest_player')?.run({ text: 'will not stop' });
    expect(takeAlong).toHaveBeenCalled();
    await pass(2 * SECOND);
    expect(visits.at(-1)?.kind).toBe('emergency.station');
  });

  it('send a detective only days later', async () => {
    const visit = await arrive();
    deedsOf(visit.ref)
      .find(({ id }) => id === 'hand_to_detective')
      ?.run({ text: 'fingerprint on the frame' });
    const [task] = pendingTasks('emergency.detective');
    expect(task.at - clock.now()).toBeGreaterThan(DAY - MINUTE);
  });
});

describe('texts', () => {
  it('bounce where nobody reads them', async () => {
    sendSms('119', 'help');
    const sent = sms.get().messages.at(-1);
    if (sent) smsHandlerFor('119')?.(sent);
    await pass(5 * SECOND);
    expect(sms.get().messages.at(-1)).toMatchObject({ direction: 'in', thread: '119' });
    expect(json).not.toHaveBeenCalled();
  });
});

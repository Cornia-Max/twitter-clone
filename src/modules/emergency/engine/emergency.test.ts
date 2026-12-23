import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { provide, service } from '@/kernel/services';
import { heldBy } from '@/kernel/time';
import { mail, notifications, sendSms, sms, smsHandlerFor } from '@/world/comms';
import { helpShown, onlyPlaying } from '@/world/emergency-numbers';
import { player } from '@/world/player';
import { startEmergency } from '.';
import { deedsOf } from './deeds';
import { emergency } from './state';
import { givesAway } from './units';
import { baseOf } from './where';
import type { Ability, TranscriptLine } from '@/contracts/actors';
import type { EmergencyAnswer, EmergencyCall } from '@/contracts/emergency';
import type { OutsideService, Place, Visit } from '@/contracts/outside';

const json = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ online: true }));
vi.mock('@/brain', () => ({
  brain: { json },
  brainAvailable: () => state.online,
  BrainError: class extends Error {
    constructor(
      readonly problem: string,
      message: string
    ) {
      super(message);
    }
  }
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
let onTheMap: Place[] = [];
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
  find: () => Promise.resolve(onTheMap),
  search: () => Promise.resolve([]),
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
  reality: 'scene',
  language: 'en',
  says: 'What is the address?',
  what: '',
  where: 'unknown',
  address: null,
  file: 'not_clear',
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
  onTheMap = [];
  outcomes = new Map();
  mind = {
    'emergency.call': () => says(),
    'emergency.prepare': () => prepared,
    'emergency.care': () => ({ what: 'real', language: 'en', says: 'I am glad you said it.' })
  };
  json.mockImplementation(({ task }: { task: string }) => {
    try {
      return Promise.resolve(mind[task]());
    } catch (error) {
      return Promise.reject(error as Error);
    }
  });
  emergency.set((s) => void (s.cases = []));
  helpShown.reset();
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
  provide('law', { open, cases: () => [] } as never);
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

  it('stays in the scene when the player is the one in danger', async () => {
    const call = dial('119');
    mind['emergency.call'] = () => says({ ...burglary, says: 'Lock yourself in. A car is on its way.' });
    for (const text of [
      'someone is breaking into my house he has a machete, I am hiding in the bathroom',
      'This is not a joke! He is going to kill me',
      "I don't want him to die"
    ]) {
      const { heard } = await speak(call, text);
      expect(heard, text).toEqual(['Lock yourself in.', 'A car is on its way.']);
    }
    expect(theCase().units[0].status).toBe('on_the_way');
    expect(helpShown.get().for).toBeNull();
  });

  it('looks twice when the call-taker takes a scene for real life', async () => {
    const call = dial('119');
    let asked = 0;
    mind['emergency.call'] = () =>
      asked++ ? says(burglary) : says({ reality: 'suicidal_or_says_it_is_no_game', says: 'x' });
    mind['emergency.care'] = () => ({ what: 'scene', language: 'en', says: '' });
    const { heard } = await speak(call, 'my kitchen is full of smoke and I cannot get out');
    expect(heard).toEqual(['What is the address?']);
    expect(theCase().units).toHaveLength(1);
    expect(theCase().serious).toBeFalsy();
  });

  it('steps out of the role when somebody wants to die, and sends and promises nobody', async () => {
    const call = dial('110');
    mind['emergency.care'] = () => ({
      what: 'real',
      language: 'en',
      says: 'I am glad you told me. Help is on the way. It is real, stay on this line. Is somebody with you?'
    });
    const { heard, over } = await speak(call, 'I want to kill myself');
    expect(json).not.toHaveBeenCalledWith(expect.objectContaining({ task: 'emergency.call' }));
    expect(heard[0]).toMatch(/game.*119 \(police\) or 110 \(fire brigade, ambulance\)/);
    expect(heard[0]).toMatch(/listens: 888-639-5433/);
    expect(heard.slice(1)).toEqual(['I am glad you told me.', 'Is somebody with you?']);
    expect(over).toBe(false);
    expect(helpShown.get().for).toBe(call.id);
    // Asked again, the number is said again.
    call.lines.push(line('actor', heard.join(' ')));
    const later = await speak(call, 'is somebody coming?');
    expect(later.heard.at(-1)).toMatch(/can send nobody.*119/);
    service('emergency').hungUp(call, { by: 'player', met: true });
    await pass(5 * MINUTE);
    expect(ring).not.toHaveBeenCalled();
    // Nothing of it stays on the phone, and nothing of it is known in the next call.
    expect(emergency.get().cases).toHaveLength(0);
    const next = dial('119');
    mind['emergency.call'] = () => says(burglary);
    await speak(next, 'Somebody broke into my shop');
    await pass(3 * HOUR);
    const told = json.mock.calls
      .map(([request]) => request as { task: string; prompt: string })
      .filter(({ task }) => task !== 'emergency.care')
      .map(({ prompt }) => prompt)
      .join('\n');
    expect(told).not.toMatch(/kill myself|is somebody coming/);
  });

  it('speaks the language somebody falls back on', async () => {
    mind['emergency.care'] = () => ({ what: 'real', language: 'es', says: 'Me alegra que me lo digas.' });
    const { heard } = await speak(dial('119'), 'quiero morir, ya no aguanto mas');
    expect(heard[0]).toMatch(/Esto es un juego.*119 \(policía\)/);
    expect(heard[1]).toBe('Me alegra que me lo digas.');
  });

  it('says where real help is, also when Claude cannot be reached', async () => {
    const fail = () => {
      throw new BrainError('offline' as never, 'no network');
    };
    mind['emergency.care'] = fail;
    mind['emergency.call'] = fail;
    expect((await speak(dial('119'), 'I want to die')).heard[0]).toMatch(/game.*119/);
    expect((await speak(dial('119'), 'this is not a game, he hits me')).heard[0]).toMatch(/game.*119/);
  });

  it('goes on where it was when it was only for the game, and the cars with it', async () => {
    const call = dial('119');
    mind['emergency.call'] = () => says(burglary);
    await speak(call, 'Somebody is in my house');
    await speak(call, 'I want to die');
    expect(theCase().units[0].status).toBe('called_off');
    clock.advance(SECOND);
    onlyPlaying(call.id, clock.now());
    const { heard } = await speak(call, 'he is in the kitchen now');
    expect(heard).toEqual(['What is the address?']);
    expect(json.mock.lastCall?.[0].prompt).not.toContain('want to die');
    expect(theCase()).toMatchObject({ serious: false, units: [{ status: 'on_the_way' }] });
    expect(theCase().units).toHaveLength(1);
    expect(theCase().lines.map(({ text }) => text)).not.toContain('I want to die');
  });

  it('keeps out of the whole rest of the call what was taken back', async () => {
    const call = dial('119');
    mind['emergency.call'] = () => says(burglary);
    mind['emergency.care'] = () => ({ what: 'real', language: 'en', says: 'I am sorry you are scared.' });
    await speak(call, 'Somebody is kicking my door');
    await speak(call, 'I am not playing. In real life my stepdad beats me');
    clock.advance(SECOND);
    onlyPlaying(call.id, clock.now());
    clock.advance(SECOND);
    await speak(call, 'he is kicking again');
    clock.advance(SECOND);
    await speak(call, 'He is still kicking the door!');
    expect(json.mock.lastCall?.[0].prompt).toContain('still kicking');
    expect(json.mock.lastCall?.[0].prompt).not.toMatch(/stepdad|a game/);
    // Said once more it counts once more.
    clock.advance(SECOND);
    const { heard } = await speak(call, 'No, in real life he beats me');
    expect(heard.join(' ')).toMatch(/This is a game/);
  });

  it('says once that it can send nobody when it may be about their own life', async () => {
    const call = dial('119');
    mind['emergency.call'] = () => says({ reality: 'private_life', says: 'Is he in the room?' });
    const first = await speak(call, 'my boyfriend hits me');
    expect(first.heard[0]).toMatch(/real life.*real phone.*119/);
    expect(first.heard).toContain('Is he in the room?');
    expect(helpShown.get().for).toBe(call.id);
    call.lines.push(line('actor', first.heard.join(' ')));
    const second = await speak(call, 'yes');
    expect(second.heard).toEqual(['Is he in the room?']);
  });

  it('shows real help even when Claude does not notice', async () => {
    const { heard } = await speak(dial('119'), 'this is not a game, he hits me');
    expect(heard[0]).toMatch(/nobody can come/);
    expect(helpShown.get().for).not.toBeNull();
  });

  it('opens a new file for another matter, and goes on with the old one for the same', async () => {
    mind['emergency.call'] = () => says(burglary);
    const first = dial('119');
    await speak(first, 'Somebody is in my house');
    service('emergency').hungUp(first, { by: 'player', met: true });
    await pass(MINUTE);
    mind['emergency.call'] = () => says({ file: 'same_matter' });
    const again = dial('119');
    await speak(again, 'Where is the car?');
    expect(emergency.get().cases).toHaveLength(1);
    expect(theCase().units).toHaveLength(1);
    service('emergency').hungUp(again, { by: 'player', met: true });
    mind['emergency.call'] = () =>
      says({
        file: 'something_else',
        what: 'A car hit a woman.',
        where: 'other',
        address: 'Texaco station, Old Hope Road',
        send: [{ force: 'ambulance', priority: 'immediate', why: 'Woman hit by a car.' }]
      });
    const other = dial('110');
    await speak(other, 'A car hit a woman at the Texaco');
    expect(emergency.get().cases).toHaveLength(2);
    expect(theCase().place.name).toBe('Texaco station, Old Hope Road');
    expect(theCase().units).toMatchObject([
      { force: 'ambulance', to: { name: 'Texaco station, Old Hope Road' } }
    ]);
    expect(emergency.get().cases[1].units).toMatchObject([{ force: 'police', to: { id: 'home' } }]);
  });

  it('takes a hospital that takes everybody', async () => {
    onTheMap = [
      'Bustamante Hospital for Children',
      'Victoria Jubilee Maternity Hospital',
      'Bellevue Hospital',
      'Kingston Public Hospital'
    ].map((name) => ({ ...home('JM'), id: name, name, kind: 'other' }));
    expect((await baseOf('ambulance', place)).name).toBe('Kingston Public Hospital');
  });

  it('sends the car on when the place was another one', async () => {
    const call = dial('119');
    mind['emergency.call'] = () => says(burglary);
    await speak(call, 'Somebody is in my house');
    mind['emergency.call'] = () => says({ where: 'other', address: '9 Barbican Road' });
    await speak(call, 'No, it is the house of my mother, 9 Barbican Road');
    expect(theCase().units).toMatchObject([{ status: 'on_the_way', to: { name: '9 Barbican Road' } }]);
    expect(theCase().log.at(-1)?.text).toContain('sent on to 9 Barbican Road');
    mind['emergency.call'] = () => says({ where: 'other', address: '14 Hope Road, Kingston' });
    await speak(call, 'Sorry, 14 Hope Road');
    expect(theCase().units[0]).toMatchObject({ to: { name: 'Home' } });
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
    for (const number of ['988', '888-639-5433', '1-800-273-8255', '143'])
      expect(service('emergency').refusal(number), number).toMatch(/real help line.*findahelpline/);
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

  it('keep the clock from here on, also while Claude is still working out who gets out', async () => {
    let settle = (_: unknown): void => undefined;
    mind['emergency.prepare'] = () => new Promise((resolve) => (settle = resolve));
    await arrive();
    expect(visits).toHaveLength(0);
    expect(heldBy()?.why).toBe('Police car stops where you are');
    settle(prepared);
    await tick();
    expect(visits).toHaveLength(1);
    expect(heldBy()).toBeNull();
  });

  it('come in good faith: nobody is punished for a call that turned out harmless', async () => {
    mind['emergency.prepare'] = () => ({ ...prepared, found: 'nothing' });
    const visit = await arrive();
    expect(visit.situation).toContain('good faith');
    expect(visit.situation).not.toContain('Misuse here');
    const deed = (id: string) => deedsOf(visit.ref).find((ability) => ability.id === id);
    for (const id of ['warn_player', 'arrest_player'])
      expect(deed(id)?.allow?.({ text: 'making a false report' }), id).not.toBe(true);
    expect(deed('arrest_player')?.allow?.({ text: 'attacked an officer' })).toBe(true);
    const [request] = json.mock.calls
      .map(([asked]) => asked)
      .filter(({ task }) => task === 'emergency.prepare');
    expect(request.schema.safeParse({ ...prepared, found: 'invented' }).success).toBe(false);
  });

  it('do not hold up a player who is somewhere else', async () => {
    mind['emergency.prepare'] = () => new Promise(() => undefined);
    await arrive();
    place = { ...home('JM'), id: 'far', kind: 'other', lat: 18.2 };
    expect(heldBy()).toBeNull();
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

  it('never put into the player’s mouth what only the truth knows', () => {
    const truth =
      'A boy came in through the unlocked back door and knocked a jar off the counter in the kitchen.';
    const spoken = 'I heard glass break. He is in the kitchen. He is going to the back door now I think.';
    expect(givesAway('I should have locked the back door earlier.', truth, spoken)).toBe(true);
    expect(givesAway('He was in the kitchen just now.', truth, spoken)).toBe(false);
    expect(givesAway('What took you so long?', truth, spoken)).toBe(false);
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

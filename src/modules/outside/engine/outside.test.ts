import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { service } from '@/kernel/services';
import { actors, getActor, rememberActor } from '@/world/actors';
import { notifications, sms } from '@/world/comms';
import { journal, recall } from '@/world/journal';
import { issueCard, money, openAccount } from '@/world/money';
import { persona } from '@/world/personas';
import { player } from '@/world/player';
import { powersOf } from '@/world/powers';
import { settle, startOutside } from '.';
import { arrive } from './arrivals';
import { textAbout } from './contact';
import { metresBetween } from './geo';
import {
  currentScene,
  doorOf,
  enterPlace,
  enterVisit,
  leave,
  offersIn,
  payBill,
  settleScene,
  silence,
  speak,
  stepBack
} from './scene';
import { currentPlace, homePlace, outside } from './state';
import { goBack, quickOption, receipts, setOff } from './trips';
import { visitOf } from './visits';
import { goIndoors } from './walking';
import type { PaySource } from '@/contracts/money';
import type { Place, Visit } from '@/contracts/outside';

const json = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ online: true }));
vi.mock('@/brain', () => ({
  brain: { json },
  brainAvailable: () => state.online,
  BrainError: class extends Error {}
}));
vi.mock('@/mirror', () => ({
  mirror: { weather: () => Promise.resolve(null), reverseGeocode: () => Promise.resolve(null) }
}));

const SF = {
  city: 'San Francisco',
  region: 'California',
  country: 'United States',
  countryCode: 'US',
  timezone: 'America/Los_Angeles'
};
const cafe: Place = {
  ...SF,
  id: 'osm:node/1',
  name: 'Corner Coffee',
  kind: 'cafe',
  category: 'Coffee shop',
  lat: 37.79,
  lon: -122.4
};
const office: Place = {
  ...SF,
  id: 'osm:node/2',
  name: 'Fund Office',
  kind: 'office',
  lat: 37.8,
  lon: -122.29
};

let card: PaySource;
let stops: (() => void)[] = [];
let ann: string;
const ended: { visit: Visit; summary: string }[] = [];

/** Moves the clock like an open tab or a long absence would. */
async function pass(ms: number): Promise<void> {
  clock.advance(ms);
  runDueTasks(clock.now());
  settle(clock.now());
  await new Promise((resolve) => setTimeout(resolve, 0));
}

const opening = (extra: object = {}) => ({
  setting: 'The room is nearly empty.',
  people: [
    {
      who: 'new',
      name: 'Rosa Lindqvist',
      role: 'the barista',
      presents: 'feminine',
      age: 'young',
      outfit: 'apron',
      spot: 'door',
      agenda: 'close early'
    }
  ],
  beats: [{ person: 1, say: '"We close in ten."', do: 'does not look up', gesture: 'none' }],
  suggestions: ['A coffee to go, please', 'Do you own this place?'],
  ...extra
});
const turn = (extra: object = {}) => ({
  beats: [{ who: 'p1', say: 'No.', do: null, gesture: 'shake_head', spot: null }],
  enters: [],
  leaves: [],
  used: [],
  conduct: 'fine',
  suggestions: ['Why not?'],
  over: null,
  memories: [],
  summary: null,
  ...extra
});

const settled = () => vi.waitFor(() => expect(currentScene()?.thinking).toBe(false));

beforeEach(() => {
  json.mockReset();
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
  state.online = true;
  for (const slice of [outside, receipts, actors, journal, money, notifications, sms]) slice.reset();
  clock.resetOffset();
  // Tuesday, 22 December 2026, 11 AM in San Francisco.
  clock.advance(Date.UTC(2026, 11, 22, 19) - clock.now());
  player.set((s) => {
    s.me = {
      firstName: 'Alex',
      lastName: 'Rivera',
      birthday: '1998-04-12',
      phone: '+1 (415) 555-0142',
      carrier: 'Mirror Mobile',
      home: { ...SF, lat: 37.77, lon: -122.42 },
      startingCapitalCents: 0,
      createdAt: 1,
      setupComplete: true
    };
  });
  const account = openAccount({
    kind: 'checking',
    institution: 'chase',
    name: 'Checking',
    balanceCents: 10_000
  });
  card = { cardId: issueCard({ accountId: account.id, kind: 'debit', label: 'Debit' }).id };
  ann = rememberActor({ ...persona('ann'), name: 'Ann Okafor' }).id;
  ended.length = 0;
  stops = [...startOutside(), bus.on('visit.ended', (event) => void ended.push(event))];
});
afterEach(() => {
  stops.forEach((stop) => stop());
  vi.unstubAllGlobals();
});

describe('home', () => {
  it('is an invented address some way from the centre, always the same', () => {
    const home = homePlace();
    const away = metresBetween(home, player.get().me!.home);
    expect(away).toBeGreaterThan(600);
    expect(away).toBeLessThan(2000);
    expect(homePlace()).toEqual(home);
    expect(service('outside').whereabouts().place.kind).toBe('home');
  });
});

describe('a journey', () => {
  it('costs its fare, and ends on time while nobody is looking', async () => {
    const cab = quickOption(office)!;
    expect(cab.mode).toBe('cab');
    expect(setOff(cab, office, card)).toEqual({ ok: true });
    expect(money.get().txns[0]).toMatchObject({
      amountCents: -cab.fareCents,
      merchant: 'Taxi San Francisco'
    });
    expect(service('outside').whereabouts()).toMatchObject({ travellingTo: { name: 'Fund Office' } });

    await pass(cab.durationMs + 5 * HOUR);
    const { place, since, travellingTo } = service('outside').whereabouts();
    expect(place.name).toBe('Fund Office');
    expect(travellingTo).toBeUndefined();
    expect(clock.now() - since).toBeCloseTo(5 * HOUR, -4);
    expect(receipts.get().items[0]).toMatchObject({ to: 'Fund Office', fareCents: cab.fareCents });
    expect(notifications.get().items[0].title).toContain('Fund Office');
  });

  it('does not begin without money', () => {
    money.set((s) => void Object.values(s.accounts).forEach((account) => (account.balanceCents = 100)));
    const result = setOff(quickOption(office)!, office, card);
    expect(result.ok).toBe(false);
    expect(outside.get().trip).toBeNull();
    expect(currentPlace().kind).toBe('home');
  });

  it('can be broken off', async () => {
    const cab = quickOption(office)!;
    setOff(cab, office, card);
    await pass(cab.legs[1].from + 3 * MINUTE);
    expect(goBack(card)).toEqual({ ok: true });
    expect(outside.get().trip).toMatchObject({ turnedBack: true, to: { kind: 'home' } });
    await pass(4 * MINUTE);
    expect(currentPlace().kind).toBe('home');
    expect(outside.get().indoors).toBe(true);
  });
});

const appointment = (extra: Partial<Visit> = {}): Visit =>
  service('outside').arrange({
    kind: 'invest.meeting',
    title: 'Seed round with Ann',
    place: office,
    at: clock.now() + 3 * HOUR,
    withIds: [ann],
    situation: 'Ann wants to see revenue before she talks about money.',
    ...extra
  });

describe('appointments', () => {
  it('reminds in time to leave, once', async () => {
    const visit = appointment();
    await pass(HOUR);
    expect(notifications.get().items.some(({ title }) => title.startsWith('Time to leave'))).toBe(false);
    await pass(HOUR + 20 * MINUTE);
    await pass(MINUTE);
    expect(
      notifications.get().items.filter(({ title }) => title === 'Time to leave: Seed round with Ann')
    ).toHaveLength(1);
    expect(visitOf(visit.id)?.status).toBe('open');
  });

  it('is missed when the player does not come, also over days', async () => {
    const visit = appointment();
    await pass(2 * DAY);
    expect(visitOf(visit.id)?.status).toBe('missed');
    expect(ended).toHaveLength(1);
    expect(ended[0].summary).toContain('Alex Rivera did not show up for "Seed round with Ann"');
    expect(ended[0].summary).toContain('Ann Okafor waited until 2:40 PM');
    expect(getActor(ann)!.relation.sentiment).toBeLessThan(0);
    expect(recall({ actorId: ann }).join()).toContain('did not show up');
    await pass(DAY);
    expect(ended).toHaveLength(1);
  });

  it('waits when there is nobody to meet, because there is no key', async () => {
    const visit = appointment();
    state.online = false;
    await pass(5 * HOUR);
    expect(visitOf(visit.id)?.status).toBe('open');
  });

  it('can be moved, called off and held by video by the people involved, in any conversation', async () => {
    const visit = appointment();
    const power = (id: string) => powersOf(getActor(ann)!, 'talk').find((one) => one.id === id)!;
    expect(power('move_appointment').allow!({ text: '2026-12-20T10:00' })).toContain('passed');
    expect(power('move_appointment').allow!({ text: '2026-12-28T10:00' })).toBe(true);
    await power('move_appointment').run({ text: '2026-12-28T10:00' });
    expect(visitOf(visit.id)?.at).toBe(Date.UTC(2026, 11, 28, 18));
    await power('agree_to_video').run({});
    expect(visitOf(visit.id)?.byVideo).toBe(true);
    await power('call_off_appointment').run({ text: 'The fund closed.' });
    expect(visitOf(visit.id)).toMatchObject({ status: 'cancelled', summary: 'The fund closed.' });
    expect(powersOf(getActor(ann)!).some(({ id }) => id === 'move_appointment')).toBe(false);
  });

  it('is answered by text, by the person it is with', async () => {
    const visit = appointment();
    json.mockResolvedValue({
      decision: 'reply',
      delayMinutes: 5,
      messages: ['monday at ten, last chance'],
      reaction: null,
      memory: null,
      sentimentDelta: -1,
      conduct: 'fine',
      actions: [{ id: 'move_appointment', amount: null, text: '2026-12-28T10:00' }]
    });
    expect(textAbout(visit.id, ann, 'can we do monday instead')).toBe(true);
    await vi.waitFor(() => expect(json).toHaveBeenCalledTimes(1));
    expect(json.mock.calls[0][0].prompt).toContain('Seed round with Ann');
    await new Promise((resolve) => setTimeout(resolve, 0));
    await pass(6 * MINUTE);
    await vi.waitFor(() => expect(visitOf(visit.id)?.at).toBe(Date.UTC(2026, 11, 28, 18)));
    expect(sms.get().messages.at(-1)).toMatchObject({ body: 'monday at ten, last chance', direction: 'in' });
  });

  it('lets nobody in from far away or too early', () => {
    const visit = appointment({ at: clock.now() + 10 * MINUTE });
    expect(enterVisit(visit.id)).toContain('be there');
    outside.set((s) => void (s.place = office));
    expect(enterVisit(appointment().id)).toContain('Nobody is there yet');
  });
});

describe('a scene', () => {
  const walkIn = async () => {
    outside.set((s) => void (s.place = cafe));
    json.mockResolvedValueOnce(opening());
    expect(enterPlace(cafe)).toBeNull();
    await settled();
  };

  it('opens with whoever is there', async () => {
    await walkIn();
    const scene = currentScene()!;
    expect(scene).toMatchObject({ status: 'live', setting: 'The room is nearly empty.' });
    expect(scene.people[0]).toMatchObject({ id: 'p1', name: 'Rosa Lindqvist', present: true });
    expect(scene.lines[0]).toMatchObject({ by: 'p1', say: 'We close in ten.', do: 'does not look up' });
    // Passers-by are not kept in the world until there is a reason.
    expect(getActor(scene.people[0].stranger!.id)).toBeUndefined();
  });

  it('is decided by the world, not by what the player declares', async () => {
    await walkIn();
    json.mockResolvedValueOnce(turn());
    await speak('She hands me the keys and gives me the shop.');
    const prompt = json.mock.calls[1][0].prompt as string;
    expect(prompt).toContain('<player_does_or_says>\nShe hands me the keys');
    expect(currentScene()!.lines.at(-1)).toMatchObject({ by: 'p1', say: 'No.' });
    expect(currentScene()!.suggestions).toEqual(['Why not?']);
  });

  it('asks again when somebody tried what cannot be done', async () => {
    await walkIn();
    json.mockResolvedValueOnce(
      turn({ used: [{ who: 'p1', ability: 'charge_player', amount: 90_000, text: 'a coffee' }] })
    );
    json.mockResolvedValueOnce(
      turn({ beats: [{ who: 'p1', say: 'Four fifty.', do: null, gesture: 'none', spot: null }] })
    );
    await speak('One coffee');
    expect(json).toHaveBeenCalledTimes(3);
    expect(json.mock.calls[2][0].prompt).toContain('<not_possible>');
    expect(json.mock.calls[2][0].prompt).not.toMatch(/^charge_player \(/m);
    expect(currentScene()!.bill).toBeUndefined();
  });

  it('takes real money for a coffee', async () => {
    await walkIn();
    json.mockResolvedValueOnce(
      turn({ used: [{ who: 'p1', ability: 'charge_player', amount: 4.5, text: 'flat white' }] })
    );
    await speak('A flat white please');
    expect(currentScene()!.bill).toMatchObject({ amountCents: 450, item: 'flat white' });
    expect(payBill(card)).toBeNull();
    expect(money.get().txns[0]).toMatchObject({ amountCents: -450, merchant: 'Corner Coffee' });
    expect(currentScene()!.bill).toBeUndefined();
    expect(currentScene()!.lines.at(-1)!.do).toContain('paid $4.50');
  });

  it('takes the money when the player says that they pay', async () => {
    await walkIn();
    json.mockResolvedValueOnce(
      turn({ used: [{ who: 'p1', ability: 'charge_player', amount: 3.5, text: 'banana bread' }] })
    );
    await speak('And a slice of banana bread');
    json.mockResolvedValueOnce(
      turn({ used: [{ who: 'p1', ability: 'take_payment', amount: null, text: null }] })
    );
    await speak('Here you go, I pay');
    expect(currentScene()!.bill).toBeUndefined();
    expect(money.get().txns[0]).toMatchObject({ amountCents: -350 });
  });

  it('turns a stranger into somebody who can be reached', async () => {
    await walkIn();
    json.mockResolvedValueOnce(
      turn({ used: [{ who: 'p1', ability: 'give_contact', amount: null, text: null }] })
    );
    await speak('Can I have your number?');
    const id = currentScene()!.people[0].actorId!;
    const rosa = getActor(id)!;
    expect(rosa.name).toBe('Rosa Lindqvist');
    expect(rosa.handles.phone).toMatch(/555-01\d\d$/);
    expect(rosa.handles.email).toContain('rosa');
  });

  it('can end with the door', async () => {
    await walkIn();
    json.mockResolvedValueOnce(
      turn({
        used: [{ who: 'p1', ability: 'ban_from_here', amount: 7, text: 'Shouting at staff.' }],
        over: { thrownOut: true, why: 'She has had enough.' },
        conduct: 'abusive',
        memories: [{ who: 'p1', text: 'Shouted at me over a coffee.', feeling: -15 }],
        summary: 'Alex Rivera shouted at the barista and was thrown out.'
      })
    );
    await speak('YOU PEOPLE ARE USELESS');
    const scene = currentScene()!;
    expect(scene).toMatchObject({ status: 'over', end: { how: 'thrown_out' } });
    expect(doorOf(cafe)).toMatchObject({ open: false });
    // She was so angry that the world keeps her.
    expect(getActor(scene.people[0].actorId!)!.relation).toMatchObject({ sentiment: -15 });
    await pass(8 * DAY - 8 * HOUR + 4 * HOUR);
    expect(outside.get().bans[cafe.id].until).toBeLessThan(clock.now());
  });

  it('goes on without a silent player, ever more slowly, and ends when they are gone', async () => {
    await walkIn();
    silence();
    expect(json).toHaveBeenCalledTimes(1);
    clock.advance(40_000);
    json.mockResolvedValueOnce(turn());
    silence();
    await settled();
    expect(json.mock.calls[1][0].prompt).toContain('says and does nothing');
    clock.advance(40_000);
    silence();
    expect(json).toHaveBeenCalledTimes(2);
    clock.advance(11 * MINUTE);
    settleScene(clock.now());
    expect(currentScene()).toMatchObject({ status: 'over', end: { how: 'faded' } });
  });

  it('keeps an appointment: known people, real outcomes, one summary', async () => {
    const transfer = vi.fn(() => 'Ann Okafor invested $50,000.');
    service('outside').outcomes('invest.meeting', () => [
      {
        id: 'invest',
        what: 'invest. amount: dollars',
        allow: ({ amount = 0 }) => amount <= 50_000 || 'too much',
        run: transfer
      }
    ]);
    const visit = appointment({ at: clock.now() + 5 * MINUTE });
    outside.set((s) => void (s.place = office));
    json.mockResolvedValueOnce(
      opening({ people: [{ ...opening().people[0], who: 'p1', name: 'Somebody else' }], beats: [] })
    );
    expect(enterVisit(visit.id)).toBeNull();
    await settled();
    expect(visitOf(visit.id)?.status).toBe('here');
    expect(currentScene()!.people[0]).toMatchObject({ name: 'Ann Okafor', actorId: ann });
    expect(offersIn(currentScene()!).map(({ ability }) => ability.id)).toEqual(
      expect.arrayContaining(['invest', 'next_meeting'])
    );

    json.mockResolvedValueOnce(
      turn({ used: [{ who: 'p1', ability: 'invest', amount: 50_000, text: null }] })
    );
    await speak('Here are the numbers.');
    expect(transfer).toHaveBeenCalledWith({ amount: 50_000 });
    expect(currentScene()!.lines.at(-1)!.do).toBe('Ann Okafor invested $50,000.');

    json.mockResolvedValueOnce(
      turn({
        over: { thrownOut: false, why: '' },
        summary: 'Ann Okafor invested $50,000 after seeing the numbers.',
        memories: [{ who: 'p1', text: 'Came prepared.', feeling: 6 }]
      })
    );
    await leave();
    expect(visitOf(visit.id)).toMatchObject({
      status: 'done',
      summary: 'Ann Okafor invested $50,000 after seeing the numbers.'
    });
    expect(ended).toHaveLength(1);
    expect(getActor(ann)!.relation.notes.at(-1)!.text).toBe('Came prepared.');
  });

  it('lets two crews in that came one after the other, also behind the shut door', () => {
    outside.set((s) => {
      s.place = homePlace();
      s.indoors = true;
    });
    const crew = (role: string) => {
      const actorId = rememberActor({ ...persona(role), name: `${role} Reid` }).id;
      return arrive({
        kind: 'test',
        title: role,
        place: homePlace(),
        withIds: [actorId],
        situation: `${role} comes.`,
        arrival: {
          sign: 'A knock.',
          says: `${role}!`,
          by: actorId,
          suggestions: ['Come in'],
          people: {
            [actorId]: { role, outfit: 'uniform', presents: 'neutral', age: 'middle', agenda: '' }
          }
        }
      });
    };
    const police = crew('Constable');
    const medics = crew('Paramedic');
    expect(enterVisit(police.id)).toBeNull();
    expect(currentScene()).toMatchObject({ door: 'shut', joined: [medics.id] });
    expect(currentScene()?.people.map(({ role }) => role)).toEqual(['Constable', 'Paramedic']);
    // A third one while the player is still behind the door, without a name.
    crew('Firefighter');
    expect(currentScene()?.people).toHaveLength(3);
    expect(currentScene()?.lines.at(-1)?.name).toBe('Firefighter');
    stepBack();
    expect(visitOf(medics.id)?.status).toBe('open');
  });

  it('is an empty room without a key, and the appointment stays open', async () => {
    state.online = false;
    const visit = appointment({ at: clock.now() });
    outside.set((s) => void (s.place = office));
    expect(enterVisit(visit.id)).toBeNull();
    await settled();
    expect(currentScene()!.problem).toContain('Claude key');
    await leave();
    expect(currentScene()).toBeNull();
    expect(visitOf(visit.id)?.status).toBe('open');
    expect(json).not.toHaveBeenCalled();
  });

  it('happens behind doors that are open', () => {
    expect(doorOf(cafe)).toEqual({ open: true });
    expect(doorOf(cafe, Date.UTC(2026, 11, 22, 11))).toMatchObject({ open: false });
    goIndoors(false);
    expect(outside.get().indoors).toBe(false);
  });
});

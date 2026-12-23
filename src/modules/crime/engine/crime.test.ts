import { beforeEach, describe, expect, it, vi } from 'vitest';
import { brain } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { provide, service } from '@/kernel/services';
import { slices } from '@/kernel/slice';
import { startLocal } from '@/modules/local/engine';
import { settleIn } from '@/modules/local/engine/dwelling';
import { cutOff, followPower } from '@/modules/local/engine/power';
import { local } from '@/modules/local/engine/state';
import { notifications, sms } from '@/world/comms';
import { createAccount } from '@/world/accounts';
import { player } from '@/world/player';
import { hoursLeft, powerAt, phoneAt, startGenerator } from './energy';
import { gearOf } from './gear';
import { plan, startCrime } from './index';
import { homeRisk, sentAway } from './risk';
import { crime } from './state';
import { riskAtHome } from './visits';
import { SAFETY } from '@/modules/shopping/amazon/engine/catalogue/safety';
import type { OwnedNode } from '@/contracts/compute';
import type { GeoPlace } from '@/contracts/common';

const json = vi.hoisted(() => vi.fn());
vi.mock('@/brain', () => ({
  brain: { json, research: vi.fn(() => Promise.resolve(null)) },
  brainAvailable: () => true,
  BrainError: class extends Error {}
}));
vi.mock('@/mirror', () => ({
  mirror: {
    raw: () => Promise.resolve(null),
    weather: () => Promise.resolve(null),
    hazards: () => Promise.resolve([]),
    domain: () => Promise.resolve(null)
  }
}));

const place = (city: string, country: string, countryCode: string, timezone: string): GeoPlace => ({
  lat: 18,
  lon: -76.79,
  city,
  region: city,
  country,
  countryCode,
  timezone
});
const KINGSTON = place('Kingston', 'Jamaica', 'JM', 'America/Jamaica');
const TOKYO = place('Tokyo', 'Japan', 'JP', 'Asia/Tokyo');

const flush = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};
async function away(ms: number): Promise<void> {
  clock.advance(ms);
  for (let i = 0; i < 100; i++) {
    const ran = runDueTasks(clock.now());
    await flush();
    if (!ran) break;
  }
}
let nodes: OwnedNode[] = [];
const node = (watts: number): OwnedNode =>
  ({
    id: 'n1',
    kind: 'owned',
    name: 'rack-01',
    status: 'running',
    watts,
    units: 4,
    gpuCount: 2,
    costCents: 9_000_00,
    serial: 'SN1',
    modelId: 'm',
    volume: 'dcnode_n1',
    datacenterId: 'home1'
  }) as OwnedNode;

const blank = structuredClone(slices.exportAll());
let started = false;
async function moveInto(home: GeoPlace): Promise<void> {
  slices.importAll(structuredClone(blank));
  vi.stubGlobal('fetch', () => Promise.resolve({ ok: false }));
  if (!started) {
    provide('datacenter', {
      sites: () => [
        { id: 'home1', kind: 'home', status: 'ready', upsMinutes: 0, generatorHours: 0, fibreCarriers: 1 }
      ],
      nodes: () => nodes.filter(({ status }) => status !== 'terminated'),
      catalogue: () => [],
      stock: () => [],
      power: (id: string, action: string) => {
        nodes = nodes.map((one) =>
          one.id === id ? { ...one, status: action === 'on' ? 'running' : 'stopped' } : one
        );
        return { ok: true };
      },
      reach: (_: string, problem: string | null) => {
        nodes = nodes.map((one) => (one.gone ? one : { ...one, status: problem ? 'offline' : 'running' }));
      },
      steal: (id: string, at: number) => {
        nodes = nodes.map((one) => (one.id === id ? { ...one, gone: at, status: 'offline' } : one));
        return true;
      },
      writeOff: (ids: string[]) => {
        nodes = nodes.map((one) => (ids.includes(one.id) ? { ...one, status: 'terminated' } : one));
      }
    } as never);
    startLocal();
    startCrime(() => null as never);
    started = true;
  }
  player.set((s) => {
    s.me = {
      firstName: 'Alex',
      lastName: 'Rivera',
      birthday: '2001-04-12',
      phone: '+1 876 555 0123',
      home,
      createdAt: clock.now(),
      setupComplete: true
    } as typeof s.me;
  });
  await createAccount({ service: 'google', displayName: 'Alex Rivera', email: 'alex@gmail.com' });
  await settleIn();
  local.set((s) => void (s.town = { place: s.dwelling?.id ?? '', people: [], at: clock.now() }));
  await flush();
}
const deliver = (title: string, priceCents = 1000_00): void =>
  bus.emit('order.delivered', {
    orderId: title,
    at: clock.now(),
    items: [{ title, category: 'Electronics', quantity: 1, priceCents }]
  } as never);

const VISIT = {
  name: 'Devon Clarke',
  who: 'Owes rent.',
  voice: 'short',
  takes: ['s1'],
  found: 'The door frame is broken.',
  traces: 'A muddy shoe print.',
  face: 'partly',
  moments: [
    { after: 0, text: 'Person at the door' },
    { after: 9, text: 'Person carries something out' }
  ],
  neighbour_words: 'Yo your door open, everything alright?'
};

beforeEach(async () => {
  nodes = [];
  json.mockReset().mockRejectedValue(new Error('nothing to say'));
  await moveInto(KINGSTON);
});

describe('things from the shop', () => {
  it('knows what every one of them does', () => {
    expect(
      SAFETY.map(({ title }) =>
        gearOf(title)
          .map(({ kind }) => kind)
          .join('+')
      )
    ).toEqual([
      'camera',
      'camera',
      'camera+light',
      'light',
      'lock',
      'alarm',
      'station',
      'station',
      'generator',
      'satellite',
      'backup-line'
    ]);
    expect(gearOf(SAFETY[6].title)[0]).toMatchObject({ wh: 1024, watts: 1800 });
    expect(gearOf(SAFETY[8].title)[0]).toMatchObject({ watts: 1800 });
    expect(gearOf('CyberPower CP1500PFCLCD PFC Sinewave UPS Battery Backup, 1500VA/1000W')[0]).toMatchObject({
      kind: 'ups',
      watts: 1000
    });
    expect(gearOf('Logitech Brio 4K Webcam')).toEqual([]);
  });
});

describe('risk', () => {
  const base = { at: 0, country: 'JM', worth: 500, seen: [], gear: [], broken: false };
  it('is low for somebody ordinary and higher for whoever shows it and does not lock it', () => {
    const ordinary = homeRisk(base);
    const shown = homeRisk({
      ...base,
      worth: 60_000,
      seen: [
        { at: 0, kind: 'post' },
        { at: 0, kind: 'address' }
      ]
    });
    expect(ordinary).toBeLessThan(0.05);
    expect(shown).toBeGreaterThan(0.2);
    expect(homeRisk({ ...base, country: 'JP' })).toBeLessThan(0.003);
    expect(homeRisk({ ...base, worth: 60_000, gear: [{ kind: 'lock' }, { kind: 'alarm' }] })).toBeLessThan(
      homeRisk({ ...base, worth: 60_000 }) / 2
    );
    expect(sentAway([{ kind: 'lock' }, { kind: 'alarm' }], null, false)).toBeGreaterThan(0.6);
  });
  it('comes seldom: half a year in 30 homes of a quiet and of a rough place', async () => {
    const count = async (home: GeoPlace): Promise<{ thefts: number; cables: number }> => {
      // Fixed days: the dice are the same at every run.
      const from = Date.UTC(2027, 0, 1);
      let thefts = 0;
      let cables = 0;
      for (let world = 0; world < 30; world++) {
        slices.importAll(structuredClone(blank));
        player.set((s) => void (s.me = { home: { ...home, lat: 10 + world / 7 } } as typeof s.me));
        crime.set((s) => void (s.plannedTo = from));
        plan(from + 182 * DAY);
        thefts += pendingTasks('crime.visit').filter(
          ({ payload, at }) => payload.roll < riskAtHome(at) / 365
        ).length;
        cables += pendingTasks('crime.cable').length;
      }
      return { thefts, cables };
    };
    const quiet = await count(TOKYO);
    const rough = await count(KINGSTON);
    // eslint-disable-next-line no-console
    console.info('half a year, 30 homes', { quiet, rough });
    expect(quiet.thefts + quiet.cables).toBeLessThan(3);
    expect(rough.thefts).toBeLessThan(4);
    expect(rough.cables).toBeGreaterThan(0);
    expect(rough.cables).toBeLessThan(12);
  }, 60_000);
  it('rests when the player wants quiet', () => {
    service('crime').setQuiet(true);
    plan(clock.now() + 900 * DAY);
    expect(crime.get().plannedTo).toBeGreaterThan(clock.now());
    service('crime').setQuiet(false);
  });
});

describe('a stolen cable', () => {
  it('cuts the internet, not the power, and comes back with a crew', async () => {
    nodes = [node(400)];
    service('crime').cable({ what: 'line', hours: 20 });
    await away(MINUTE);
    expect(cutOff()).toEqual(['internet']);
    expect(nodes[0].status).toBe('offline');
    await away(19 * HOUR);
    const told = sms
      .get()
      .messages.map(({ body }) => body)
      .join('\n');
    expect(told).toMatch(/cable stolen along the street/);
    expect(told).toMatch(/crew is in your area/);
    await away(2 * HOUR);
    expect(cutOff()).toEqual([]);
    expect(nodes[0].status).toBe('running');
  });
  it('does not matter to somebody with a second line', async () => {
    nodes = [node(400)];
    deliver(SAFETY[10].title);
    service('crime').cable({ what: 'line', hours: 20 });
    await away(MINUTE);
    expect(cutOff()).toEqual([]);
    expect(nodes[0].status).toBe('running');
  });
});

describe('no power', () => {
  it('runs on the battery until it is empty, then on the generator', async () => {
    nodes = [node(400)];
    deliver(SAFETY[6].title);
    await away(5 * HOUR);
    expect(powerAt().wh).toBeCloseTo(1024, 0);
    service('crime').cable({ what: 'power', hours: 30 });
    await away(MINUTE);
    expect(cutOff()).toEqual([]);
    expect(nodes[0].status).toBe('running');
    expect(hoursLeft()).toBeGreaterThan(1.8);
    expect(hoursLeft()).toBeLessThan(2.3);
    await away(3 * HOUR);
    expect(cutOff()).toContain('electricity');
    followPower();
    expect(nodes[0].status).toBe('stopped');
    await away(3 * HOUR);
    expect(phoneAt(1)).toBeLessThan(0.93);
    deliver(SAFETY[8].title);
    expect(startGenerator(true).ok).toBe(true);
    expect(cutOff()).toEqual([]);
    expect(nodes[0].status).toBe('running');
    await away(20 * HOUR);
    expect(powerAt().fuelL).toBe(0);
  });
  it('leaves servers off that need more than the battery can give', async () => {
    nodes = [node(5000)];
    deliver(SAFETY[6].title);
    await away(5 * HOUR);
    service('crime').cable({ what: 'power', hours: 10 });
    await away(MINUTE);
    expect(cutOff()).toEqual([]);
    expect(nodes[0].status).toBe('stopped');
  });
});

describe('a break-in', () => {
  const night = async (): Promise<void> => {
    const { schedule } = await import('@/kernel/scheduler');
    schedule('crime.visit', { target: 'home', roll: -1 }, { at: clock.now() + MINUTE });
    await away(2 * MINUTE);
  };
  it('is seen by the camera, takes the server and is kept for the police', async () => {
    nodes = [node(400)];
    json.mockResolvedValue(VISIT);
    deliver(SAFETY[0].title, 149_99);
    for (let i = 0; i < 12 && !crime.get().thefts.some(({ outcome }) => outcome === 'taken'); i++)
      await night();
    await away(2 * HOUR);
    const theft = crime.get().thefts.find(({ outcome }) => outcome === 'taken')!;
    expect(theft.taken[0]).toMatchObject({ machineId: 'n1', serial: 'SN1' });
    expect(theft.knownAt).toBeDefined();
    expect(nodes[0].status).toBe('terminated');
    expect(notifications.get().items.some(({ title }) => title === 'Front door: person seen')).toBe(true);
    expect(service('crime').truth().join()).toMatch(/there is a recording/);
    expect(service('crime').claim(clock.now()).join()).toMatch(/NO police report on file/);
    expect(service('crime').look({ kind: 'home' }).join()).toMatch(/door frame is broken/);
  });
  it('is found by the neighbour in the morning when nothing watches', async () => {
    nodes = [node(400)];
    json.mockResolvedValue(VISIT);
    for (let i = 0; i < 12 && !crime.get().thefts.some(({ outcome }) => outcome === 'taken'); i++)
      await night();
    expect(nodes[0].status).toBe('offline');
    await away(DAY);
    expect(nodes[0].status).toBe('terminated');
    expect(sms.get().messages.some(({ body }) => body.includes('your door open'))).toBe(true);
    expect(brain.json).toHaveBeenCalled();
  });
});

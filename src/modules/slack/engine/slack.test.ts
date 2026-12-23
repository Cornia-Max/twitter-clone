import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { provide, tryService } from '@/kernel/services';
import { getActor, rememberActor } from '@/world/actors';
import { notifications } from '@/world/comms';
import { toolsFor } from '@/world/hands';
import { grantPowers } from '@/world/powers';
import { startSlack, slackTicks } from './index';
import { resolve } from './markup';
import { archive, createChannel, deactivate, runCommand, search, send, whenIn } from './player';
import { dmWith } from './setup';
import { chats, editWs, messagesIn, plans, slack, unreadOf, wsOf } from './state';
import { channelFor } from './bots';
import { decide } from './acts';
import type { ToolResult, Worker } from '@/contracts/hands';
import type { FirmInside, FirmRequest, HqService } from '@/contracts/hq';
import type { Workspace } from './types';

const brain = vi.hoisted(() => ({
  key: true,
  calls: [] as { task: string; prompt: string; lane: string }[],
  answers: {} as Record<string, (prompt: string) => unknown>
}));
vi.mock('@/brain', () => {
  class BrainError extends Error {
    constructor(readonly problem: string) {
      super(problem);
    }
  }
  return {
    BrainError,
    brainAvailable: () => brain.key,
    usage: { get: () => ({ days: {} }) },
    brain: {
      json: async ({ task, prompt, lane }: { task: string; prompt: string; lane: string }) => {
        if (!brain.key) throw new BrainError('no_key');
        brain.calls.push({ task, prompt, lane });
        const answer = brain.answers[task]?.(prompt);
        if (!answer) throw new BrainError('bad_output');
        return answer;
      }
    }
  };
});

const FIRM = 'org:acme.test';
const NOON = new Date('2026-12-22T17:00:00Z').getTime();
let staff: { actorId: string; title: string; department: string; lead: boolean }[];
let requests: FirmRequest[];
let runs: boolean;
const moods: [string, number][] = [];
let stops: (() => void)[] = [];

const person = (id: string, name: string): void =>
  void rememberActor({
    id,
    kind: 'persona',
    name,
    real: false,
    simulatable: true,
    handles: {},
    avatarUrl: '',
    voice: 'short',
    interests: [],
    traits: {
      warmth: 0.5,
      skepticism: 0.5,
      humor: 0.5,
      generosity: 0.5,
      techSavvy: 0.5,
      temper: 0.5,
      activity: 0.5
    },
    reach: 10,
    relation: { sentiment: 0, familiarity: 0, notes: [] }
  } as Parameters<typeof rememberActor>[0]);

const inside: FirmInside = {
  id: FIRM,
  name: 'Acme',
  domain: 'acme.test',
  real: true,
  own: false,
  ready: true,
  since: NOON,
  accent: '#123456',
  tool: 'Deck',
  description: 'Makes anvils.',
  sector: 'Tools',
  offices: ['New York'],
  products: [{ name: 'Anvil', what: 'heavy' }],
  departments: [{ name: 'Ops', count: 20 }],
  headcount: 40
};
const hq = {
  firms: () =>
    runs ? [{ id: FIRM, name: 'Acme', own: false, since: NOON, url: 'https://admin.acme.test' }] : [],
  staff: (id: string) => (runs && id === FIRM ? staff : []),
  mind: (id: string) => (runs && id === FIRM ? FIRM : null),
  inside: (id: string) => (runs && id === FIRM ? inside : null),
  facts: () => 'Acme makes anvils.',
  insider: (id: string) => `insider ${id}`,
  requests: () => requests,
  incidents: () => [],
  enlist: (_: string, people: { name: string }[]) =>
    people.map(({ name }) => {
      if (name === 'Real Founder') return null;
      const id = `hq:${name}`;
      person(id, name);
      staff.push({ actorId: id, title: 'Cook', department: 'Ops', lead: false });
      return id;
    }),
  propose: ({ actorId, wanted, plan }: Parameters<HqService['propose']>[0]) => {
    requests.push({
      id: `r${requests.length}`,
      companyId: FIRM,
      title: wanted,
      text: wanted,
      withId: actorId,
      stage: 'proposed',
      plan,
      movedAt: clock.now(),
      url: ''
    });
    return requests.at(-1)!.id;
  },
  decide: (id: string, yes: boolean) => {
    requests.find((r) => r.id === id)!.stage = yes ? 'running' : 'dropped';
    return { ok: true as const };
  },
  moveMood: (id: string, by: number) => void moods.push([id, by]),
  affect: vi.fn(),
  dismiss: () => true
} as unknown as HqService;

const flush = async (ms = 0): Promise<void> => {
  if (ms) vi.setSystemTime(Date.now() + ms);
  for (let i = 0; i < 14; i++) {
    runDueTasks(clock.now());
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};
const quiet = { lines: [], reactions: [], to_boss: [], statuses: [] };
const silent = { lines: [], reactions: [], computer: [], plans: [], deeds: [], memory: [], round: null };
const ws = (): Workspace => wsOf(FIRM)!;
const channel = (name: string) => Object.values(ws().channels).find((c) => c.name === name)!;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOON });
  runs = true;
  requests = [];
  moods.length = 0;
  staff = [
    { actorId: 'hq:a', title: 'Head of Ops', department: 'Ops', lead: true },
    { actorId: 'hq:b', title: 'Lawyer', department: 'Ops', lead: false }
  ];
  person('hq:a', 'Maya Chen');
  person('hq:b', 'Tom Okafor');
  provide('hq', hq);
  brain.key = true;
  brain.calls.length = 0;
  brain.answers = {
    'slack.found': () => ({
      people: [
        {
          name: 'Lena Fuchs',
          title: 'Cook',
          department: 'Ops',
          picture: 'woman',
          age: 30,
          city: 'New York',
          sinceYear: 2020,
          salaryUsd: 50000,
          voice: 'x',
          stance: 'y',
          mood: 0.5,
          temper: 0.5
        },
        {
          name: 'Real Founder',
          title: 'x',
          department: 'Ops',
          picture: 'man',
          age: 30,
          city: '',
          sinceYear: 2020,
          salaryUsd: 1,
          voice: 'x',
          stance: 'y',
          mood: 0.5,
          temper: 0.5
        }
      ],
      places: ['maya.chen', 'tom.okafor', 'Lena Fuchs'].map((who) => ({
        who,
        zone: who === 'tom.okafor' ? 'Mars/Base' : 'America/New_York',
        office: 'New York',
        status: null
      })),
      channels: [
        { name: '#General', purpose: 'All of us', everyone: true, private: false, members: [], size: 40 },
        {
          name: 'incidents',
          purpose: 'things that are broken',
          everyone: false,
          private: false,
          members: ['maya.chen', 'Lena Fuchs'],
          size: 12
        },
        {
          name: 'legal',
          purpose: 'contracts',
          everyone: false,
          private: true,
          members: ['tom.okafor'],
          size: 3
        }
      ]
    }),
    'slack.first': (prompt) => ({
      ...quiet,
      lines: [
        {
          in: 'general',
          by: 'maya.chen',
          minute: 60 * 24,
          text: 'maya.chen: the anvils are late, #incidents',
          thread: null,
          link: 'none'
        },
        {
          in: 'general',
          by: 'tom.okafor',
          minute: 60 * 24 + 2,
          text: 'again?',
          thread: Number(/<next>(\d+)/.exec(prompt)?.[1]),
          link: 'none'
        }
      ],
      reactions: [{ to: Number(/<next>(\d+)/.exec(prompt)?.[1]), emoji: '👀', by: ['lena.fuchs'] }]
    }),
    'slack.life': () => quiet,
    'slack.answer': () => silent,
    'slack.event': () => silent
  };
  slack.set((s) => {
    s.byId = {};
    s.current = null;
  });
  chats.set((s) => void (s.byChannel = {}));
  plans.set((s) => {
    s.byChannel = {};
    s.scheduled = {};
  });
  stops = startSlack();
  slackTicks![0].run(clock.now());
  await flush();
});
afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  bus.clear();
  vi.useRealTimers();
});

describe('a workspace', () => {
  it('gets the people and channels of this very company, and no real name', () => {
    expect(ws().stage).toBe('ready');
    expect(channel('general').all).toBe(true);
    expect(channel('general').members).toHaveLength(3);
    expect(channel('incidents')).toMatchObject({ members: ['hq:a', 'hq:Lena Fuchs'], more: 10 });
    expect(staff.some(({ actorId }) => actorId.includes('Founder'))).toBe(false);
    expect(ws().profiles['hq:b'].zone).toBeUndefined();
    expect(tryService('slack')?.has(FIRM)).toBe(true);
  });

  it('has a past with threads when the player first looks', () => {
    const list = messagesIn(channel('general').id).filter(({ kind }) => kind === 'text');
    expect(list).toHaveLength(2);
    expect(list[0].text).toBe(`the anvils are late, <#${channel('incidents').id}>`);
    expect(list[1].thread).toBe(list[0].id);
    expect(list[0].reactions).toEqual([{ emoji: '👀', by: ['hq:Lena Fuchs'] }]);
  });

  it('goes with the company', async () => {
    runs = false;
    expect(tryService('slack')?.has(FIRM)).toBe(false);
    expect(tryService('slack')?.dm({ companyId: FIRM, actorId: 'hq:a', text: 'hi' })).toBe(false);
    const before = brain.calls.length;
    slackTicks![0].run(clock.now() + DAY);
    await flush(DAY);
    expect(brain.calls).toHaveLength(before);
  });
});

describe('answers', () => {
  it('lets people answer in the thread, take a plan to the boss and does what the button says', async () => {
    editWs(FIRM, (w) => void (w.entered = true));
    brain.answers['slack.answer'] = () => ({
      ...silent,
      lines: [{ by: 'maya.chen', text: 'on it, **today**', thread: null, wait: 2 }],
      plans: [
        { by: 'maya.chen', wanted: 'Faster anvils', what: 'Second shift for a week', costUsd: 9000, days: 5 }
      ]
    });
    send(channel('general').id, { text: '@Maya can we get the anvils out faster?' });
    await flush(5000);
    const call = brain.calls.at(-1)!;
    expect(call.task).toBe('slack.answer');
    expect(call.prompt).toContain('@maya.chen can we get');
    await flush(2 * MINUTE);
    const list = messagesIn(channel('general').id);
    expect(list.some((m) => m.text === 'on it, *today*')).toBe(true);
    const plan = list.find((m) => m.request)!;
    expect(requests[0]).toMatchObject({ stage: 'proposed', plan: { cents: 900000, days: 5 } });
    expect(decide(ws(), plan, true)).toBeNull();
    expect(requests[0].stage).toBe('running');
  });

  it('says what is wrong when Claude cannot be reached, and answers later', async () => {
    brain.key = false;
    send(channel('general').id, { text: 'anybody here?' });
    await flush(5000);
    brain.key = true;
    brain.answers['slack.answer'] = () => ({
      ...silent,
      lines: [{ by: 'tom.okafor', text: 'yes', thread: null, wait: 1 }]
    });
    await flush(16 * MINUTE);
    await flush(MINUTE);
    expect(messagesIn(channel('general').id).at(-1)?.text).toBe('yes');
  });

  it('a careless line goes round and moves the mood', async () => {
    brain.answers['slack.answer'] = () => ({
      ...silent,
      round: { mood: -8, words: 'the boss called us lazy', leaks: 'no', post: null }
    });
    send(channel('general').id, { text: 'you are all lazy' });
    await flush(5000);
    await flush(3 * MINUTE);
    expect(hq.affect).toHaveBeenCalledWith(FIRM, expect.objectContaining({ on: 'mood' }));
    expect(moods.length).toBeGreaterThan(1);
  });

  it('never lets the closed app cost more than a few calls a day', async () => {
    editWs(FIRM, (w) => void (w.entered = true));
    brain.calls.length = 0;
    for (let i = 0; i < 24 * 4; i++) {
      slackTicks![0].run(clock.now());
      await flush(15 * MINUTE);
    }
    expect(brain.calls.length).toBeGreaterThan(0);
    expect(brain.calls.length).toBeLessThanOrEqual(5);
  }, 20_000);
});

describe('the player', () => {
  it('is told about direct messages and can answer from the shade', async () => {
    tryService('slack')?.dm({ companyId: FIRM, actorId: 'hq:b', text: 'got a minute?' });
    await flush(1000);
    const item = notifications.get().items.find(({ body }) => body === 'got a minute?')!;
    expect(item.actions?.[0].input).toBe(true);
    expect(unreadOf(ws())).toBe(1);
    bus.emit('notification.action', { item, action: 'reply', text: 'sure' });
    expect(messagesIn(dmWith(ws(), 'hq:b').id).at(-1)).toMatchObject({ by: 'me', text: 'sure' });
    expect(unreadOf(ws())).toBe(0);
  });

  it('has working commands', () => {
    const general = channel('general').id;
    expect(runCommand(general, '/topic late anvils')).toBeTruthy();
    expect(ws().channels[general].topic).toBe('late anvils');
    runCommand(general, '/nonsense');
    expect(messagesIn(general).at(-1)).toMatchObject({ onlyMe: true });
    expect(runCommand(general, 'no command')).toBeNull();
    runCommand(general, '/msg @tom.okafor hello');
    expect(messagesIn(dmWith(ws(), 'hq:b').id).at(-1)?.text).toBe('hello');
  });

  it('makes channels, once per name, and finds messages', () => {
    const made = createChannel(ws(), { name: 'Launch Week', members: ['hq:a'] });
    expect(made).toMatchObject({ name: 'launch-week' });
    expect(typeof createChannel(ws(), { name: 'launch week', members: [] })).toBe('string');
    send((made as { id: string }).id, { text: 'where is the banana file' });
    expect(search(ws(), 'banana from:me in:launch')).toHaveLength(1);
    expect(search(ws(), 'banana from:tom')).toHaveLength(0);
    archive((made as { id: string }).id, true);
    expect(ws().channels[(made as { id: string }).id].archived).toBe(true);
  });

  it('switches an account off, and that person feels it', () => {
    deactivate(ws(), 'hq:b');
    expect(tryService('slack')?.dm({ companyId: FIRM, actorId: 'hq:b', text: 'x' })).toBe(false);
    expect(moods).toContainEqual(['hq:b', -0.2]);
  });
});

it('finds the channel a tool belongs to', () => {
  expect(channelFor(ws(), 'incidents')?.name).toBe('incidents');
  expect(channelFor(ws(), 'press')?.name).toBe('general');
});

it('turns names into mentions, but not in code', () => {
  expect(resolve('@Maya Chen and @tom.okafor. `@maya` @here a@b.c', ws())).toBe(
    '<@hq:a> and <@hq:b>. `@maya` <!here> a@b.c'
  );
});

it('understands moments', () => {
  const now = new Date(2026, 11, 22, 10, 0).getTime();
  expect(whenIn('call them in 20 minutes', now)).toEqual({ at: now + 20 * MINUTE, rest: 'call them' });
  expect(whenIn('tomorrow at 3pm', now)?.at).toBe(new Date(2026, 11, 23, 15, 0).getTime());
  expect(whenIn('2 hours', now)?.at).toBe(now + 2 * HOUR);
  expect(whenIn('soon', now)).toBeNull();
});

it('gives everybody who works there the accounts of the company, and nothing is done twice in a row', async () => {
  person(FIRM, 'Acme');
  const said: string[] = [];
  const stop = grantPowers('toy', (actor) =>
    actor.id === FIRM
      ? [
          {
            id: 'toy_post',
            when: 'ordered',
            what: 'posts',
            run: ({ text = '' }) => {
              said.push(text);
              return `Posted ${said.length}.`;
            }
          }
        ]
      : []
  );
  const worker = (id: string): Worker => ({ actor: getActor(id)! }) as Worker;
  const tools = (id: string) => toolsFor(worker(id));
  const post = async (text: string): Promise<ToolResult> =>
    tools('hq:b')
      .find(({ name }) => name === 'as_company')!
      .run(
        { action: 'toy_post', text, amount: 0 },
        worker('hq:b'),
        new AbortController().signal
      ) as Promise<ToolResult>;
  const words = 'channel: general\nOffice hours start on Friday at six, bring your own anvil.';
  expect(await post(words)).toMatchObject({ did: 'Posted 1.' });
  expect((await post(words)).text).toContain('stands there already');
  expect(await post(words.replace('six', 'six.\nAsk for number 12'))).toMatchObject({ did: 'Posted 2.' });
  // Once it was taken away, it may go up again.
  await post('delete: the last one');
  expect(await post(words)).toMatchObject({ did: 'Posted 4.' });
  runs = false;
  expect(tools('hq:b').some(({ name }) => name === 'as_company')).toBe(false);
  stop();
});

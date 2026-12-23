import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { slices } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';
import { containerVolume } from '@/contracts/runtime';
import { createAccount, setPassword, updateAccount } from '@/world/accounts';
import { getActor, rememberActor } from '@/world/actors';
import { mail, sms } from '@/world/comms';
import { companies } from '@/world/company';
import { headlines } from '@/world/headlines';
import { debit, money, openAccount } from '@/world/money';
import { perform } from '@/world/deeds';
import { airKeys, openDoor } from '@/world/hands';
import { persona } from '@/world/personas';
import { player } from '@/world/player';
import { powersOf } from '@/world/powers';
import { award, bounty, comment, launch, reportByNumber, setState, submit } from './bounty';
import { addCrew } from './crews';
import { roomCents } from './incidents';
import { look } from './look';
import { putUp } from './pages';
import { pull, sight } from './prowl';
import { refresh, security, startThreats } from './index';
import { allIncidents, loot, openings, threats } from './state';
import type { Services } from '@/kernel/services';
import type { Machine } from '@/contracts/compute';
import type { SimRequest, SimResponse } from '@/contracts/web';
import type { Crew, Trade } from './state';

const brain = vi.hoisted(() => ({
  key: true,
  calls: [] as { task: string; prompt: string }[],
  answers: {} as Record<string, unknown>
}));
vi.mock('@/brain', () => ({
  brainAvailable: () => brain.key,
  BrainError: class extends Error {},
  brain: {
    json: async ({ task, prompt }: { task: string; prompt: string }) => {
      brain.calls.push({ task, prompt });
      return brain.answers[task];
    }
  }
}));

/** Shaped like a token, made up on the spot. */
const TOKEN = `hf_${Array.from({ length: 34 }, (_, i) => String.fromCharCode((i % 2 ? 97 : 65) + (i % 26))).join('')}`;
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 15));

/* A small world that behaves like the real one where it matters. */
let machines: Machine[] = [];
let valid = new Set<string>();
let project: ReturnType<typeof site>;
let route: SimResponse;
let cash = 0;
let handlers = new Map<string, (req: SimRequest) => Promise<SimResponse>>();
const stirred: { actorIds: string[]; about: string }[] = [];
/** Who has something to think about, and what. */
const roused = () => pendingTasks('threats.turn').map(({ payload }) => payload);
const complaints: { about: string }[] = [];
const visitors = vi.fn();
let stop: () => void = () => undefined;
const fresh = structuredClone(slices.exportAll());

const site = () => ({
  id: 'prj',
  name: 'lumen',
  volume: 'src_lumen',
  root: '/',
  defaultHost: 'lumen.vercel.app',
  domains: [],
  env: {},
  createdAt: 0,
  framework: 'static',
  productionId: 'd1',
  deployments: [
    {
      id: 'd1',
      createdAt: 0,
      status: 'ready',
      message: 'first',
      log: [],
      volume: 'live_lumen',
      host: 'lumen-d1.vercel.app',
      output: { files: 1, bytes: 1, functions: ['/api/users', '/api/users/[id]'] }
    }
  ]
});

const machine = (over: Partial<Machine> = {}): Machine =>
  ({
    id: 'm1',
    name: 'trainer-1',
    kind: 'pod',
    provider: 'runpod',
    status: 'running',
    hourlyCents: 250,
    ssh: { user: 'root', host: '192.0.2.9', port: 22 },
    load: [],
    ports: [
      { port: 22, protocol: 'tcp' },
      { port: 8888, protocol: 'http', url: 'https://m1-8888.proxy.runpod.net' }
    ],
    env: { JUPYTER_PASSWORD: 'k3Jd83jslPq0aZxu72Qe' },
    ...over
  }) as Machine;

const part = <K extends keyof Services>(name: K, fake: unknown): void => provide(name, fake as Services[K]);

function world(): void {
  part('compute', {
    machines: () => machines,
    machine: (id: string) => machines.find((m) => m.id === id),
    attach: (id: string, work: Machine['load'][number]) => {
      machines = machines.map((m) => (m.id === id ? { ...m, load: [...m.load, work] } : m));
      return { ok: true };
    },
    detach: (id: string, workId: string) => {
      machines = machines.map((m) =>
        m.id === id ? { ...m, load: m.load.filter((l) => l.workId !== workId) } : m
      );
    },
    terminate: vi.fn(async () => undefined)
  });
  part('cloud', {
    editPod: (id: string, patch: { env?: Record<string, string>; ports?: string }) => {
      machines = machines.map((m) =>
        m.id === id
          ? {
              ...m,
              ...(patch.env && { env: patch.env }),
              ...(patch.ports && { ports: m.ports?.filter((p) => patch.ports!.includes(String(p.port))) })
            }
          : m
      );
      return { ok: true };
    }
  });
  part('hub', {
    verifyToken: (t: string) => (valid.has(t) ? { username: 'arivera', role: 'write' } : null),
    repos: () => [{ id: 'arivera/moe', type: 'model', private: false, volume: 'hf_moe', downloads: 9 }],
    exposures: () => [],
    uploadFolder: async ({ volume }: { volume: string }) => {
      await vfs.write('hf_moe', '/README.md', await vfs.readText(volume, '/README.md'));
      return { ok: true, commit: 'abcdef1234' };
    }
  });
  part('web', {
    projects: () => [project],
    project: (id: string) => (id === project.id ? project : undefined),
    domains: () => [],
    domainStage: () => 'active',
    traffic: () => [{ visitors: 5000 }],
    sendVisitors: visitors
  });
  part('net', {
    handle: (host: string, handler: (req: SimRequest) => Promise<SimResponse>) => {
      handlers.set(host, handler);
      return () => handlers.delete(host);
    },
    fetch: async (req: SimRequest) => handlers.get(new URL(req.url).host)?.(req) ?? route
  });
  part('hq', {
    firms: () => [{ id: 'co', name: 'Lumen' }],
    staff: () => [{ actorId: 'ann', title: 'Accountant' }],
    cash: () => cash,
    book: ({ cents }: { cents: number }) => ((cash += cents), true)
  });
  part('agency', { stir: (input: { actorIds: string[]; about: string }) => stirred.push(input) });
  part('law', { complain: (input: { about: string }) => complaints.push(input) });
}

const crew = (trades: Trade[], role: Crew['role'] = 'crook'): Crew =>
  addCrew(
    {
      name: `Test ${role} ${trades.join('')}`,
      role,
      motive: 'Money.',
      voice: 'short',
      trades,
      patience_days: 4,
      skill: 0.6
    },
    clock.now()
  )!;
const offered = (c: Crew): string[] => powersOf(getActor(c.actorId)!, 'alone').map(({ id }) => id);
const does = (c: Crew, power: string, args = {}, at = clock.now()): Promise<unknown> =>
  Promise.resolve(perform(c.actorId, power, args, at));
const kinds = async (): Promise<string[]> => (await look(true)).map(({ kind }) => kind).sort();

beforeEach(async () => {
  slices.importAll(structuredClone(fresh));
  loot.set(() => ({ keys: {} }));
  clock.resetOffset();
  brain.key = true;
  brain.calls = [];
  brain.answers = {};
  machines = [];
  valid = new Set();
  project = site();
  route = {
    status: 200,
    headers: { 'content-type': 'application/json' },
    body: '{"error":"login required"}'
  };
  cash = 10_000_000;
  handlers = new Map();
  stirred.length = 0;
  complaints.length = 0;
  visitors.mockClear();
  for (const volume of await vfs.volumes()) await vfs.removeVolume(volume);
  player.set((s) => {
    s.me = {
      firstName: 'Alex',
      lastName: 'Rivera',
      phone: '+1 415 555 0142',
      home: {
        city: 'Oakland',
        region: 'CA',
        country: 'United States',
        countryCode: 'US',
        lat: 0,
        lon: 0,
        timezone: 'America/Los_Angeles'
      }
    } as never;
  });
  await createAccount({
    service: 'google',
    displayName: 'Alex',
    email: 'alex.sim@gmail.com',
    password: 'a long password',
    twoFactor: true
  });
  openAccount({ institution: 'Chase', name: 'Checking', kind: 'checking', balanceCents: 2_000_000 });
  world();
  stop = startThreats();
  await flush();
});
afterEach(() => stop());

describe('openings', () => {
  it('sees nothing where nothing is open', async () => {
    machines = [machine()];
    security.setShield('lumen.vercel.app', { proxy: true });
    expect(await kinds()).toEqual([]);
  });

  it('finds a working key in a public repository, and only until it is revoked', async () => {
    await vfs.write('hf_moe', '/train.py', `login("${TOKEN}")`);
    expect(await kinds()).not.toContain('leaked_key');
    expect(loot.get().keys).toEqual({});
    valid.add(TOKEN);
    const found = (await look(true)).find(({ kind }) => kind === 'leaked_key')!;
    expect(found.where).toBe('in train.py of arivera/moe on Hugging Face');
    expect(JSON.stringify(threats.get())).not.toContain(TOKEN);
    await vfs.rm('hf_moe', '/train.py');
    expect(await kinds()).toContain('leaked_key');
    valid.clear();
    expect(await kinds()).not.toContain('leaked_key');
    expect(loot.get().keys).toEqual({});
  });

  it('finds a working key somebody said in a public channel', async () => {
    const close = openDoor({
      service: 'huggingface',
      keysIn: (text) =>
        text.includes(TOKEN)
          ? [{ secret: TOKEN, shown: 'hf_…', works: valid.has(TOKEN), what: 'a token' }]
          : [],
      rights: () => []
    });
    valid.add(TOKEN);
    airKeys(`use this ${TOKEN}`, 'a message in #general on the Discord server Lowtide');
    const found = (await look(true)).find(({ kind }) => kind === 'leaked_key')!;
    expect(found.where).toBe('in a message in #general on the Discord server Lowtide');
    valid.clear();
    expect(await kinds()).not.toContain('leaked_key');
    close();
  });

  it('finds and closes password logins', async () => {
    machines = [machine()];
    await vfs.write(
      containerVolume('m1'),
      '/etc/ssh/sshd_config',
      'PasswordAuthentication yes\nPermitRootLogin yes\n'
    );
    expect(await kinds()).toContain('open_ssh');
    expect((await security.secure('open_ssh:m1')).ok).toBe(true);
    expect(await kinds()).not.toContain('open_ssh');
  });

  it('finds and closes notebooks anybody can open', async () => {
    machines = [machine({ env: { JUPYTER_PASSWORD: 'admin' } })];
    expect(await kinds()).toContain('open_notebook');
    expect((await security.secure('open_notebook:m1')).ok).toBe(true);
    expect(machines[0].env!.JUPYTER_PASSWORD).toHaveLength(24);
    expect(await kinds()).not.toContain('open_notebook');
    machines = [machine({ startCommand: "jupyter lab --ServerApp.token='' --port 8888", env: {} })];
    expect(await kinds()).toContain('open_notebook');
    await security.secure('open_notebook:m1');
    expect(machines[0].ports!.map(({ port }) => port)).toEqual([22]);
    expect(await kinds()).not.toContain('open_notebook');
  });

  it('finds routes that answer anybody, asks each deployment once, and cannot fix code', async () => {
    route.body = JSON.stringify([{ email: 'a@a.example' }, { email: 'b@b.example' }]);
    threats.set((s) => void (s.probed = {}));
    const [data] = (await look(true)).filter(({ kind }) => kind === 'open_data');
    expect(data).toMatchObject({ records: 2, where: 'https://lumen.vercel.app/api/users' });
    expect((await security.secure(data.id)).ok).toBe(false);
    project.deployments = [{ ...project.deployments[0], id: 'd2' }];
    project.productionId = 'd2';
    route.body = '{"error":"login required"}';
    expect(await kinds()).not.toContain('open_data');
  });

  it('knows accounts without a second factor and people who left', async () => {
    const x = await createAccount({ service: 'x', displayName: 'Alex', username: 'alex', password: 'p' });
    expect(await kinds()).toContain('no_second_factor');
    updateAccount(x.id, { twoFactor: true });
    expect(await kinds()).not.toContain('no_second_factor');
    rememberActor({ ...persona('gone'), id: 'gone', name: 'Bo Gone' });
    companies.set(
      (s) =>
        void (s.employees.e1 = {
          id: 'e1',
          actorId: 'gone',
          title: 'Engineer',
          status: 'fired',
          endedAt: clock.now() - DAY
        } as never)
    );
    expect(await kinds()).toContain('former_access');
    await security.secure('former_access:e1');
    expect(await kinds()).not.toContain('former_access');
  });
});

describe('attacks', () => {
  it('nobody can do anything where nothing is open', async () => {
    machines = [machine()];
    security.setShield('lumen.vercel.app', { proxy: true });
    await look(true);
    expect(offered(crew(['machines', 'keys', 'data']))).toEqual([]);
    expect(offered(crew(['sites', 'cards', 'people']))).toEqual([]);
  });

  it('fails when the opening was closed in the meantime', async () => {
    machines = [machine()];
    await vfs.write(
      containerVolume('m1'),
      '/etc/ssh/sshd_config',
      'PasswordAuthentication yes\nPermitRootLogin yes\n'
    );
    await look(true);
    const miner = crew(['machines']);
    expect(offered(miner)).toEqual(['use_their_machine']);
    machines = [machine({ status: 'stopped' })];
    await does(miner, 'use_their_machine');
    expect(allIncidents()).toEqual([]);
  });

  it('a miner is a process one can stop, and stays gone', async () => {
    machines = [machine({ load: [{ workId: 'w', label: 'python train.py', gpuUtil: 0.6, vramGb: 10 }] })];
    await vfs.write(
      containerVolume('m1'),
      '/etc/ssh/sshd_config',
      'PasswordAuthentication yes\nPermitRootLogin yes\n'
    );
    await vfs.mkdir(containerVolume('m1'), '/var/log');
    await look(true);
    const miner = crew(['machines']);
    await does(miner, 'use_their_machine');
    expect(machines[0].load).toHaveLength(2);
    expect(await vfs.readText(containerVolume('m1'), '/var/log/auth.log')).toMatch(
      /Failed password[\s\S]+Accepted password for root from/
    );
    expect(security.incidents()[0]).toMatchObject({ kind: 'miner', status: 'active', noticed: false });
    expect(JSON.stringify(security.incidents())).not.toContain(miner.actorId);
    machines[0].load = [machines[0].load[0]];
    await refresh();
    expect(security.incidents()[0]).toMatchObject({ status: 'over', noticed: true });
    expect(getActor(miner.actorId)!.relation.sentiment).toBeLessThan(0);
  });

  it('ends by itself after an absence, at the time it ended', async () => {
    machines = [machine({ env: { JUPYTER_PASSWORD: 'admin' } })];
    await look(true);
    await does(crew(['machines']), 'use_their_machine');
    const { until } = allIncidents()[0];
    clock.advance(40 * DAY);
    await refresh();
    expect(allIncidents()[0]).toMatchObject({ status: 'over', endedAt: until });
    expect(machines[0].load).toEqual([]);
  });

  it('a flood slows the site down until something stands in front of it', async () => {
    await look(true);
    const vandal = crew(['sites'], 'vandal');
    await does(vandal, 'flood_site');
    expect(visitors).toHaveBeenCalledOnce();
    const ask = async (): Promise<number[]> =>
      Promise.all(
        Array.from(
          { length: 10 },
          async () =>
            (await handlers.get('lumen.vercel.app')!({ url: 'https://lumen.vercel.app/' } as SimRequest))
              .status
        )
      );
    const answers = await ask();
    expect(answers.filter((s) => s === 503)).toHaveLength(6);
    await security.secure('unshielded_site:prj');
    expect(handlers.has('lumen.vercel.app')).toBe(false);
    expect(allIncidents()[0].status).toBe('over');
    expect(offered(vandal)).not.toContain('flood_site');
  });

  it('a stolen token rewrites the model page, and the old text ends it', async () => {
    valid.add(TOKEN);
    await vfs.write('hf_moe', '/README.md', '# moe');
    await vfs.write('hf_moe', '/train.py', TOKEN);
    await look(true);
    await does(crew(['keys']), 'use_found_key', { text: 'owned <script>x</script>' });
    expect(await vfs.readText('hf_moe', '/README.md')).toBe('owned scriptx/script');
    await vfs.write('hf_moe', '/README.md', '# moe');
    await refresh();
    expect(allIncidents()[0]).toMatchObject({ kind: 'defacement', status: 'over' });
  });

  it('a GitHub token that stood in one commit opens the private repositories, and the key in them', async () => {
    const pat = ['ghp', 'aB3dE5gH7jK9mN1pQ2rS4tU6vW8xY0zAbCdE'].join('_');
    let live = true;
    const close = security.issuer({
      id: 'github',
      name: 'GitHub',
      looksLike: /^ghp_/,
      check: async () => (live ? { label: 'the GitHub token "ci" of arivera', can: ['read', 'write'] } : null)
    });
    part('github', {
      opens: () => [
        { fullName: 'arivera/engine', volume: 'gh_engine', private: true, defaultBranch: 'main' },
        { fullName: 'arivera/site', volume: 'gh_site', private: false, defaultBranch: 'main' }
      ]
    });
    await vfs.write('gh_engine', '/main.py', 'print(1)');
    await vfs.write('gh_engine', '/deploy.sh', `export HF_TOKEN=${TOKEN}`);
    valid.add(TOKEN);
    bus.emit('github.secret', {
      fullName: 'arivera/site',
      issuer: 'GitHub',
      path: 'ci.yml',
      secret: pat,
      at: clock.now()
    });
    await vi.waitFor(() => expect(openings().some(({ ref }) => ref === 'github')).toBe(true));
    const thief = crew(['keys']);
    await does(thief, 'use_found_key');
    expect(allIncidents()[0]).toMatchObject({
      kind: 'data_theft',
      status: 'held',
      target: 'arivera/engine',
      taken: { records: 2 }
    });
    await vi.waitFor(() =>
      expect(openings().find(({ ref }) => ref === 'huggingface')?.where).toBe(
        'in deploy.sh of the private repository arivera/engine'
      )
    );
    live = false;
    expect((await look(true)).map(({ ref }) => ref)).not.toContain('github');
    close();
  });
});

describe('a leaked cloud key', () => {
  it('orders what the credits allow, costs what is billed and ends when the machine is gone', async () => {
    const KEY = `sai_pk_${'0123456789abcdef'.repeat(4)}`;
    let billed = 0;
    let balance = 20_000;
    const offer = (offerId: string, price: number, instanceType = 'DEDICATED') => ({
      provider: 'p',
      offerId,
      gpuCount: 1,
      price,
      name: offerId,
      available: true,
      clusters: ['c'],
      os_options: ['Ubuntu'],
      instanceType
    });
    const json = (status: number, body: unknown): SimResponse => ({
      status,
      headers: {},
      body: JSON.stringify(body)
    });
    const ordered: string[] = [];
    handlers.set('app.spheron.ai', async ({ url, method, headers = {}, body }) => {
      if (headers.authorization !== `Bearer ${KEY}`) return json(401, {});
      if (url.includes('gpu-offers'))
        return json(200, {
          data: [
            {
              gpuType: 'G',
              offers: [offer('huge', 90), offer('fits', 12), offer('spot', 13, 'SPOT'), offer('small', 1)]
            }
          ]
        });
      if (method !== 'POST') return json(200, {});
      ordered.push((JSON.parse(body!) as { offerId: string }).offerId);
      machines = [machine({ id: 'stolen', name: 'node-x', hourlyCents: 1200 })];
      return json(201, { id: 'stolen' });
    });
    part('cloud', {
      balanceCents: () => balance,
      usage: () => [
        { resourceId: 'stolen', cents: billed },
        { resourceId: 'other', cents: 999 }
      ]
    });
    openAccount({ institution: 'Chase', name: 'Savings', kind: 'savings', balanceCents: 8_000_000 });
    await vfs.write('live_lumen', '/app.js', `const KEY = '${KEY}'`);
    await look(true);
    await does(crew(['keys']), 'use_found_key');
    expect(ordered).toEqual(['fits']);
    billed = 4800.4;
    expect(security.incidents()[0]).toMatchObject({
      kind: 'key_misuse',
      status: 'active',
      noticed: true,
      lossCents: 4800
    });
    balance = 0;
    machines = [];
    await refresh();
    expect(security.incidents()[0]).toMatchObject({
      status: 'over',
      lossCents: 4800,
      end: expect.stringContaining('the credits are used up') as string
    });
  });

  it('never sends a key to a host outside this world', async () => {
    const asked: SimRequest[] = [];
    handlers.set(
      'app.spheron.ai',
      async (req) => (asked.push(req), { status: 405, headers: { 'x-mirrorworld': 'read-only' }, body: '' })
    );
    await vfs.write('live_lumen', '/app.js', `const KEY = 'sai_pk_${'0123456789abcdef'.repeat(4)}'`);
    expect(await kinds()).not.toContain('leaked_key');
    expect(asked.length).toBeGreaterThan(0);
    expect(JSON.stringify(asked)).not.toContain('sai_pk_');
  });
});

describe('data, demands and what follows', () => {
  const steal = async (): Promise<Crew> => {
    route.body = JSON.stringify(Array.from({ length: 40 }, (_, i) => ({ email: `p${i}@a.example` })));
    threats.set((s) => void (s.probed = {}));
    await look(true);
    const thief = crew(['data']);
    await does(thief, 'copy_data');
    return thief;
  };

  it('asks for what can be paid, and lets go when it was', async () => {
    const thief = await steal();
    expect(allIncidents()[0]).toMatchObject({ status: 'held', taken: { records: 40 } });
    await does(thief, 'demand_money', { amount: 900_000, text: 'Subject: Hi\n\nWe have it.' });
    expect(allIncidents()[0].demand).toBeUndefined();
    await does(thief, 'demand_money', { amount: 2000, text: 'Subject: Hi\n\nWe have it.' });
    const letter = mail.get().items.find(({ subject }) => subject === 'Hi')!;
    expect(letter.text).toContain('$2,000');
    const [account] = Object.values(money.get().accounts);
    debit({
      accountId: account.id,
      amountCents: 200_000,
      merchant: `Zelle payment to ${letter.from.email}`,
      category: 'transfer'
    });
    expect(allIncidents()[0]).toMatchObject({ status: 'over', lossCents: 200_000 });
    expect(threats.get().crews[thief.actorId].earnedCents).toBe(200_000);
    expect(roused().map(({ actorId }) => actorId)).toEqual([thief.actorId]);
    expect(offered(thief)).not.toContain('publish_data');
  });

  it('tells them when the time is over, and publishing reaches the papers and the authority', async () => {
    const thief = await steal();
    await does(thief, 'demand_money', { amount: 2000, text: 'Subject: Hi\n\nWe have it.' });
    clock.advance(allIncidents()[0].demand!.dueAt - clock.now() + MINUTE);
    runDueTasks(clock.now());
    await flush();
    expect(roused().some(({ about }) => /time you gave/.test(about))).toBe(true);
    await does(thief, 'publish_data');
    expect(headlines.get().items[0].title).toContain('40 records');
    expect(complaints).toHaveLength(1);
    expect(allIncidents()[0].status).toBe('over');
  });

  it('caps what all of them together may take', () => {
    const first = roomCents('fraud');
    expect(first).toBe(160_000);
    expect(roomCents('key_misuse')).toBeLessThanOrEqual(400_000);
    threats.set(
      (s) =>
        void (s.incidents.a = {
          id: 'a',
          startedAt: clock.now(),
          lossCents: 160_000,
          capCents: 160_000,
          status: 'over'
        } as never)
    );
    expect(roomCents('fraud')).toBeLessThan(15_000);
  });

  it('a careless accountant pays once, within the cap, and learns', async () => {
    rememberActor({
      ...persona('ann'),
      id: 'ann',
      name: 'Ann Lee',
      traits: { ...persona('ann').traits, skepticism: 0.1 }
    });
    await look(true);
    const fraud = crew(['people']);
    await does(fraud, 'fool_employee', { text: 'printer toner' });
    expect(cash).toBeLessThan(10_000_000);
    expect(cash).toBeGreaterThanOrEqual(10_000_000 * 0.92);
    await security.secure('careless_staff:ann');
    expect(offered(fraud)).not.toContain('fool_employee');
  });
});

describe('fake sign-ins', () => {
  const visit = (host: string, method: string): Promise<SimResponse> =>
    handlers.get(host)!({ url: `https://${host}/`, method, headers: {}, body: 'secret', origin: 'site' });
  const lure = async (twoFactor: boolean): Promise<string> => {
    const { id } = await createAccount({
      service: 'chase',
      displayName: 'Alex',
      username: 'alex',
      password: 'first'
    });
    updateAccount(id, { twoFactor });
    const { host } = putUp('chase', crew(['people']).actorId, clock.now());
    const page = await visit(host, 'GET');
    expect(page.body).toContain('Simulated sign-in. Don&#39;t use a real password.');
    expect(page.body).not.toMatch(/<input[^>]+name=/);
    await visit(host, 'POST');
    expect(JSON.stringify(threats.get())).not.toContain('secret');
    clock.advance(HOUR);
    runDueTasks(clock.now());
    await flush();
    return id;
  };

  it('a second factor stops it, and shows as a code nobody asked for', async () => {
    await lure(true);
    expect(allIncidents()).toEqual([]);
    expect(sms.get().messages.at(-1)!.body).toMatch(/verification code/);
  });

  it('without one money leaves, within the cap, until the password changes', async () => {
    const id = await lure(false);
    const [incident] = allIncidents();
    expect(incident).toMatchObject({ kind: 'takeover', status: 'active' });
    expect(incident.lossCents).toBeGreaterThan(0);
    expect(incident.lossCents).toBeLessThanOrEqual(incident.capCents);
    expect(mail.get().items.some(({ subject }) => /New sign-in to your Chase/.test(subject))).toBe(true);
    await setPassword(id, 'another one');
    await refresh();
    expect(allIncidents()[0].status).toBe('over');
  });

  it('is taken down after a report and never leads outside', async () => {
    const { host } = putUp('google', crew(['people']).actorId, clock.now());
    security.report({ about: `this is fake: https://${host}/login` });
    expect(pendingTasks('threats.takedown')).toHaveLength(1);
    clock.advance(2 * DAY);
    runDueTasks(clock.now());
    expect((await visit(host, 'GET')).body).toContain('Account Suspended');
  });
});

describe('who comes, and how often', () => {
  it('depends on what is open and how known the player is', async () => {
    expect(pull([], 0, 0)).toBeCloseTo(0.03);
    await look(true);
    const open = openings();
    expect(pull(open, 1_000_000, 0)).toBeGreaterThan(pull(open, 10, 0));
    expect(pull(open, 10, 500_000)).toBeGreaterThan(pull(open, 10, 0));
  });

  it('invents people only with Claude there, and never somebody who exists', async () => {
    rememberActor({ ...persona('real'), id: 'org:x', name: 'Known Name' });
    const person = {
      role: 'crook',
      motive: 'm',
      voice: 'v',
      trades: ['sites'],
      patience_days: 3,
      skill: 0.4
    };
    brain.answers['threats.cast'] = {
      people: [
        { ...person, name: 'Known Name' },
        { ...person, name: 'Ferret' }
      ]
    };
    brain.key = false;
    clock.advance(60 * DAY);
    runDueTasks(clock.now());
    await flush();
    expect(brain.calls).toEqual([]);
    brain.key = true;
    clock.advance(4 * HOUR);
    runDueTasks(clock.now());
    await flush();
    await flush();
    expect(Object.keys(threats.get().crews)).toEqual(['crew:ferret']);
    expect(roused().map(({ actorId }) => actorId)).toEqual(['crew:ferret']);
    expect(pendingTasks('threats.prowl')).toHaveLength(1);
  });

  it('a program uses a found key whatever its owner thinks, and tells them of the catch', async () => {
    await vfs.write('hf_secret', '/model.bin', 'weights');
    part('hub', {
      exposures: () => [],
      verifyToken: (t: string) => (valid.has(t) ? { username: 'arivera', role: 'write' } : null),
      repos: () => [
        { id: 'arivera/moe', type: 'model', private: false, volume: 'hf_moe', downloads: 9 },
        { id: 'arivera/closed', type: 'model', private: true, volume: 'hf_secret', downloads: 0 }
      ]
    });
    valid.add(TOKEN);
    await vfs.write('hf_moe', '/train.py', TOKEN);
    await look(true);
    const thief = crew(['keys']);
    // They were last here long ago.
    threats.set((s) => void (s.crews[thief.actorId].lastAt = 0));
    brain.answers['threats.cast'] = { people: [] };
    clock.advance(60 * DAY);
    runDueTasks(clock.now());
    await vi.waitFor(() => expect(roused().length).toBeGreaterThan(0));
    expect(allIncidents().find(({ ref }) => ref === 'huggingface')).toMatchObject({
      kind: 'data_theft',
      status: 'held',
      actorId: thief.actorId,
      target: 'arivera/closed',
      taken: { records: 1 }
    });
    expect(roused()[0].about).toContain('has caught something');
    brain.answers['threats.turn'] = {
      thinks: 'worth a try',
      does: 'demand_money',
      amount: 400,
      text: 'Subject: Your files\n\nFour hundred.'
    };
    clock.advance(4 * HOUR);
    runDueTasks(clock.now());
    await vi.waitFor(() =>
      expect(mail.get().items.some(({ subject }) => subject === 'Your files')).toBe(true)
    );
    expect(brain.calls.find(({ task }) => task === 'threats.turn')?.prompt).toContain('- demand_money: ');
  });

  it('tells each only what they have an eye for', async () => {
    await look(true);
    expect(sight(crew(['sites']), openings())).toContain('answers every request');
    expect(sight(crew(['machines']), openings())).toContain('Nothing of theirs is open');
  });
});

describe('the bounty program', () => {
  const start = (): void =>
    launch({
      name: 'Lumen',
      assets: ['lumen.vercel.app'],
      table: { critical: 100_000, high: 50_000, medium: 0, low: 0 },
      method: { accountId: Object.keys(money.get().accounts)[0] }
    });

  it('takes honest reports about what is there, pays for real and hears back', async () => {
    start();
    await look(true);
    const finder = crew(['research'], 'finder');
    await does(finder, 'report_weakness', {
      text: 'Subject: No limits\n\nAnybody can send as much as they like.'
    });
    const [report] = Object.values(bounty.get().reports);
    expect(report).toMatchObject({
      severity: 'low',
      asset: 'lumen.vercel.app',
      openingId: 'unshielded_site:prj'
    });
    expect(reportByNumber(report.number)?.id).toBe(report.id);
    expect(offered(finder)).toEqual([]);
    const [before] = Object.values(money.get().accounts);
    expect(award(report.id, 50_000, 0).ok).toBe(true);
    expect(Object.values(money.get().accounts)[0].balanceCents).toBe(before.balanceCents - 60_000);
    brain.answers['threats.hunter'] = { messages: ['thanks'] };
    clock.advance(2 * DAY);
    runDueTasks(clock.now());
    await flush();
    expect(bounty.get().reports[report.id].activity.at(-1)).toMatchObject({
      kind: 'comment',
      text: 'thanks',
      by: finder.actorId
    });
  });

  it('remembers being brushed off, refuses without money and takes nothing while paused', async () => {
    start();
    await look(true);
    const finder = crew(['research'], 'finder');
    const report = submit({
      actorId: finder.actorId,
      title: 'T',
      body: 'B',
      openingId: 'unshielded_site:prj',
      at: clock.now()
    })!;
    setState(report.id, 'informative');
    expect(getActor(finder.actorId)!.relation.sentiment).toBeLessThan(-10);
    comment(report.id, '  ');
    expect(bounty.get().reports[report.id].activity).toHaveLength(1);
    expect(award(report.id, 900_000_000, 0).ok).toBe(false);
    expect(bounty.get().reports[report.id].bountyCents).toBe(0);
    bounty.set((s) => void (s.program!.open = false));
    expect(submit({ actorId: finder.actorId, title: 'T', body: 'B', at: clock.now() })).toBeNull();
  });
});

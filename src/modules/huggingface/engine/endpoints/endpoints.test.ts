import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { brain } from '@/brain';
import { untouched } from '@/mirror';
import { createAccount } from '@/world/accounts';
import { issueCard, money, openAccount } from '@/world/money';
import { me } from '../me';
import { hub, repos } from '../state';
import { createToken } from '../tokens';
import { answerApi } from './api';
import { computesNow, suggest } from './hardware';
import { lookUp } from './kinds';
import { create, endpointOf, hurry, pause, remove, settle, wake } from './life';
import { answerRouter } from './router';
import { serve } from './runner';
import { answerEndpoint } from './serve';
import { endpoints, newWallet, walletOf } from './state';
import { buyCredits, forgive, setCard } from './wallet';
import type { RuntimeService, ShellSession } from '@/contracts/runtime';
import type { SimRequest, SimResponse } from '@/contracts/web';
import type { RepoFile, RepoRecord } from '../types';
import type { Endpoint, Setup } from './state';

const QWEN = {
  id: 'Qwen/Qwen3-8B',
  author: 'Qwen',
  sha: 'a'.repeat(40),
  pipeline_tag: 'text-generation',
  tags: ['conversational'],
  config: { tokenizer_config: { chat_template: '{{ messages }}' } },
  safetensors: { total: 8_190_735_360 },
  siblings: [{ rfilename: 'model.safetensors' }]
};
const FLUX = { ...QWEN, id: 'black-forest-labs/FLUX.1-dev', pipeline_tag: 'text-to-image' };
const TREE = [{ type: 'file', path: 'model.safetensors', size: 16_381_470_720 }];

const repo = (
  name: string,
  by: RepoRecord['by'],
  files: Partial<RepoFile>[],
  more: Partial<RepoRecord> = {}
): RepoRecord => {
  const record = {
    key: `model:sam/${name}`,
    id: `sam/${name}`,
    type: 'model',
    owner: 'sam',
    by,
    private: true,
    gated: false,
    volume: `repo_${name}`,
    files: files.map((file) => ({ size: 1000, sha: 'c', ...file })),
    meta: {
      languages: [],
      tags: [],
      baseModels: [],
      datasets: [],
      metrics: [],
      arxiv: [],
      results: [],
      gatedFields: [],
      pipeline: 'text-generation'
    },
    inspection: { params: 1000 },
    growth: {},
    head: 'b'.repeat(40),
    ...more
  } as unknown as RepoRecord;
  repos.set((s) => void (s.byKey[record.key] = record));
  return record;
};

const ask = (url: string, input: Partial<SimRequest> = {}): SimRequest => ({
  url,
  method: 'POST',
  headers: {},
  body: '',
  origin: 'terminal',
  ...input
});
const said = (response: SimResponse): Record<string, unknown> =>
  JSON.parse(response.body) as Record<string, unknown>;
const HELLO = JSON.stringify({ model: 'x', messages: [{ role: 'user', content: 'Hi' }] });

let now = 0;
let token = '';
const small = (): Setup['compute'] => computesNow().find(({ id }) => id === 'aws-us-east-1-intel-spr-x1')!;
const setup = (
  repository: string,
  more: Partial<Setup & { name: string }> = {}
): Setup & { owner: string; name: string } => ({
  repository,
  compute: small(),
  access: 'protected',
  scaleToZero: null,
  task: 'text-generation',
  image: 'default',
  args: '',
  env: {},
  secrets: {},
  owner: 'sam',
  name: 'mine',
  ...more
});
const made = async (...input: Parameters<typeof setup>): Promise<Endpoint> => {
  const done = await create(setup(...input));
  if (!done.ok) throw new Error(done.error);
  return done.endpoint;
};
const later = (ms: number): void => {
  now += ms;
  settle(now);
};

beforeEach(async () => {
  now = Date.parse('2026-12-10T12:00:00Z');
  vi.spyOn(clock, 'now').mockImplementation(() => now);
  vi.spyOn(untouched, 'raw').mockImplementation(async (url) => {
    const path = decodeURIComponent(new URL(url).pathname);
    const found = path.includes('/tree/')
      ? TREE
      : path === '/api/models/Qwen/Qwen3-8B'
        ? QWEN
        : path === '/api/models/black-forest-labs/FLUX.1-dev'
          ? FLUX
          : null;
    return { status: found ? 200 : 404, contentType: 'application/json', body: JSON.stringify(found) };
  });
  for (const slice of [endpoints, repos, hub, money]) slice.reset();
  if (!me())
    await createAccount({
      service: 'huggingface',
      displayName: 'Sam',
      username: 'sam',
      email: 'sam@example.com',
      password: 'x'
    });
  token = createToken({ owner: 'sam', name: 't', role: 'write' }).token;
  const account = openAccount({
    kind: 'checking',
    institution: 'chase',
    name: 'Checking',
    balanceCents: 100_000
  });
  const card = issueCard({ accountId: account.id, kind: 'debit', label: 'Card' });
  expect(buyCredits('sam', 500, { cardId: card.id })).toEqual({ ok: true });
});
afterEach(() => vi.restoreAllMocks());

describe('who answers', () => {
  it('never plays a model the player says they have made', async () => {
    repo('empty', 'player', [{ path: 'README.md' }]);
    repo('described', 'player', [{ path: 'model.safetensors', size: 16e9, nominal: true }]);
    repo('real', 'player', [{ path: 'model.safetensors' }]);
    const kind = async (id: string): Promise<string> => {
      const found = await lookUp(id);
      return found.ok ? found.model.kind : String(found.status);
    };
    expect(await kind('sam/empty')).toBe('empty');
    expect(await kind('sam/described')).toBe('empty');
    expect(await kind('sam/real')).toBe('computes');
    expect(await kind('Qwen/Qwen3-8B')).toBe('played');
    expect(await kind('black-forest-labs/FLUX.1-dev')).toBe('empty');
    expect(await kind('sam/none')).toBe('404');
  });
  it('plays what a lab of this world gave away', async () => {
    repo('given', 'simulated', [{ path: 'model.safetensors', size: 9e9, nominal: true }], { private: false });
    expect(await lookUp('sam/given')).toMatchObject({ ok: true, model: { kind: 'played', chat: true } });
  });
  it('keeps private models from strangers', async () => {
    repo('real', 'player', [{ path: 'model.safetensors' }]);
    expect(await lookUp('sam/real', null)).toMatchObject({ ok: false, status: 404 });
  });
});

describe('an endpoint', () => {
  it('needs somebody who pays', async () => {
    endpoints.reset();
    expect(await create(setup('Qwen/Qwen3-8B'))).toMatchObject({ ok: false, status: 402 });
  });
  it('fails with the reason when there is nothing to run, and costs nothing', async () => {
    repo('described', 'player', [{ path: 'model.safetensors', size: 16e9, nominal: true }]);
    const one = await made('sam/described');
    expect(one.stage).toBe('failed');
    expect(one.message).toMatch(/only described by the script/);
    later(HOUR);
    expect(endpointOf(one.id)?.micro).toBe(0);
  });
  it('fails on a machine that is too small', async () => {
    expect((await made('Qwen/Qwen3-8B')).message).toMatch(/Out of memory/);
  });
  it('is billed by the minute, to the cent', async () => {
    const one = await made('Qwen/Qwen3-8B', { compute: suggest(16.4e9)! });
    later(5 * SECOND);
    expect(endpointOf(one.id)?.stage).toBe('initializing');
    later(2 * MINUTE);
    expect(endpointOf(one.id)?.stage).toBe('running');
    const { from } = endpointOf(one.id)!;
    now = from! + 90 * MINUTE;
    pause(one.id);
    const cost = Math.round((one.compute.usdPerHour * 1e6 * 90) / 60);
    expect(endpointOf(one.id)?.micro).toBe(cost);
    expect(walletOf('sam').credits).toBe(5_000_000 - cost);
    later(10 * HOUR);
    expect(walletOf('sam').credits).toBe(5_000_000 - cost);
  });
  it('goes on while nobody looks, and stops where the money ends', async () => {
    const one = await made('Qwen/Qwen3-8B', { compute: suggest(16.4e9)! });
    hurry(one.id);
    later(60 * 24 * HOUR);
    const after = endpointOf(one.id)!;
    expect(after.stage).toBe('paused');
    expect(after.since).toBeLessThan(now - 50 * 24 * HOUR);
    expect(await wake(one.id, 'resume')).toMatchObject({ ok: false, status: 402 });
  });
  it('costs no more than there is, however dear the machine and however long nobody looked', async () => {
    const dear = computesNow().reduce((a, b) => (b.usdPerHour > a.usdPerHour ? b : a));
    const [one, two] = [
      await made('Qwen/Qwen3-8B', { compute: dear }),
      await made('Qwen/Qwen3-8B', { compute: dear, name: 'second' })
    ];
    hurry(one.id);
    hurry(two.id);
    later(3 * 24 * HOUR);
    const { credits, owed } = walletOf('sam');
    expect(owed).toBe(0);
    expect(credits).toBeGreaterThanOrEqual(0);
    const [first, second] = [endpointOf(one.id)!, endpointOf(two.id)!];
    expect([first.stage, second.stage]).toEqual(['paused', 'paused']);
    // Both ran, side by side.
    expect(Math.min(first.micro, second.micro)).toBeGreaterThan(0);
    expect(first.micro + second.micro + credits).toBe(5_000_000);
    endpoints.set((s) => void (s.wallets.sam = { ...newWallet(), credits: 1000 }));
    expect(await wake(one.id, 'resume')).toMatchObject({ ok: false, status: 402 });
  });
  it('charges a card for what credits do not cover', async () => {
    const [card] = Object.values(money.get().cards);
    setCard('sam', { cardId: card.id });
    const one = await made('Qwen/Qwen3-8B', { compute: suggest(16.4e9)! });
    hurry(one.id);
    later(20 * HOUR);
    pause(one.id);
    const { micro } = endpointOf(one.id)!;
    const { owed, payments } = walletOf('sam');
    const charged = payments
      .filter(({ label }) => label === 'Compute usage')
      .reduce((sum, { cents }) => sum + cents, 0);
    expect(micro).toBeGreaterThan(5_000_000);
    expect(5_000_000 + charged * 10_000 + owed).toBe(micro);
  });
  it('falls asleep, wakes with a call and answers 503 meanwhile', async () => {
    const one = await made('Qwen/Qwen3-8B', { compute: suggest(16.4e9)!, scaleToZero: 15, access: 'public' });
    hurry(one.id);
    const since = endpointOf(one.id)!.since;
    later(HOUR);
    expect(endpointOf(one.id)).toMatchObject({ stage: 'scaledToZero', since: since + 15 * MINUTE });
    const url = `https://${one.host}/v1/chat/completions`;
    expect((await answerEndpoint(ask(url, { body: HELLO }))).status).toBe(503);
    expect(endpointOf(one.id)?.stage).toBe('pending');
    later(3 * MINUTE);
    vi.spyOn(brain, 'text').mockResolvedValue('Hello!');
    expect((await answerEndpoint(ask(url, { body: HELLO }))).status).toBe(200);
  });
});

describe('its address', () => {
  const running = async (more: Partial<Setup> = {}): Promise<Endpoint> => {
    const one = await made('Qwen/Qwen3-8B', { compute: suggest(16.4e9)!, ...more });
    hurry(one.id);
    return endpointOf(one.id)!;
  };
  it('asks for a token, and notes every request once', async () => {
    const one = await running();
    const url = `https://${one.host}/v1/chat/completions`;
    const heads = { Authorization: `Bearer ${token}` };
    expect((await answerEndpoint(ask(url, { body: HELLO }))).status).toBe(401);
    expect(
      (await answerEndpoint(ask(url, { body: HELLO, headers: { Authorization: 'Bearer hf_x' } }))).status
    ).toBe(401);
    expect((await answerEndpoint(ask(url, { body: '{}', headers: heads }))).status).toBe(422);
    expect(
      (await answerEndpoint(ask(`https://${one.host}/nowhere`, { body: '{}', headers: heads }))).status
    ).toBe(404);
    vi.spyOn(brain, 'text').mockResolvedValue('Hello!');
    const answer = await answerEndpoint(ask(url, { body: HELLO, headers: heads }));
    expect(said(answer)).toMatchObject({
      object: 'chat.completion',
      model: 'Qwen/Qwen3-8B',
      choices: [{ message: { role: 'assistant', content: 'Hello!' }, finish_reason: 'stop' }]
    });
    expect(endpoints.get().calls[one.id].map(({ status }) => status)).toEqual([200, 404, 422, 401, 401]);
    expect(
      (await answerEndpoint(ask('https://nobody.us-east-1.aws.endpoints.huggingface.cloud/'))).status
    ).toBe(404);
  });
  it('streams', async () => {
    const one = await running({ access: 'public' });
    vi.spyOn(brain, 'text').mockImplementation(async ({ onDelta }) => {
      onDelta?.('Hel');
      onDelta?.('lo');
      return 'Hello';
    });
    const body = JSON.stringify({ ...(JSON.parse(HELLO) as object), stream: true });
    const answer = await answerEndpoint(ask(`https://${one.host}/v1/chat/completions`, { body }));
    let all = '';
    for await (const part of answer.stream!) all += part;
    expect(all.match(/"content":"(Hel|lo)"/g)).toHaveLength(2);
    expect(all.endsWith('data: [DONE]\n\n')).toBe(true);
  });
  it('is gone with the endpoint', async () => {
    const one = await running();
    remove(one.id);
    expect((await answerEndpoint(ask(`https://${one.host}/`))).status).toBe(404);
    expect(endpoints.get().logs[one.id]).toBeUndefined();
  });
});

it('lets the weights answer, whatever Claude would say', async () => {
  repo('real', 'player', [{ path: 'model.safetensors' }]);
  await vfs.write('repo_real', '/model.safetensors', 'numbers');
  const talk = vi.spyOn(brain, 'text');
  const lines: string[] = [];
  provide('runtime', {
    openShell: ({ volume }: { volume: string }) =>
      ({
        run: async (line: string) => {
          lines.push(line);
          if (!line.includes('server.py')) return 0;
          const from = { volume, onEnd: () => () => undefined };
          serve('ready', {}, from);
          for (;;) {
            const event = (await serve('next', null, from)) as {
              id: number;
              body: { inputs: string };
            } | null;
            if (!event) return 0;
            serve('done', { id: event.id, value: [{ generated_text: `${event.body.inputs} 42` }] }, from);
          }
        },
        interrupt: () => undefined,
        dispose: () => undefined
      }) as unknown as ShellSession
  } as unknown as RuntimeService);
  const one = await made('sam/real', { access: 'public', env: { GREETING: "it's" } });
  later(5 * SECOND);
  await vi.waitFor(() => expect(endpointOf(one.id)?.stage).toBe('running'));
  const answer = await answerEndpoint(ask(`https://${one.host}/`, { body: '{"inputs":"6 x 7 ="}' }));
  expect(said(answer)).toEqual([{ generated_text: '6 x 7 = 42' }]);
  expect(talk).not.toHaveBeenCalled();
  expect(lines.at(-1)).toContain(`GREETING='it'\\''s'`);
  remove(one.id);
});

describe('the APIs around it', () => {
  it('takes the calls of huggingface_hub', async () => {
    const api = 'https://api.endpoints.huggingface.cloud/v2/endpoint/sam';
    const headers = { authorization: `Bearer ${token}` };
    const body = JSON.stringify({
      name: 'from-code',
      type: 'protected',
      provider: { vendor: 'aws', region: 'us-east-1' },
      compute: {
        accelerator: 'gpu',
        instanceType: 'nvidia-a10g',
        instanceSize: 'x1',
        scaling: { minReplica: 0, maxReplica: 1, scaleToZeroTimeout: 15 }
      },
      model: {
        repository: 'Qwen/Qwen3-8B',
        task: 'text-generation',
        framework: 'pytorch',
        image: { huggingface: {} }
      }
    });
    expect((await answerApi(ask(api, { body }))).status).toBe(401);
    const born = await answerApi(ask(api, { body, headers }));
    expect(born.status).toBe(202);
    expect(said(born)).toMatchObject({ name: 'from-code', status: { state: 'pending' } });
    expect((await answerApi(ask(api, { body, headers }))).status).toBe(409);
    hurry(Object.keys(endpoints.get().byId)[0]);
    const seen = said(await answerApi(ask(`${api}/from-code`, { method: 'GET', headers })));
    expect(seen).toMatchObject({
      status: { state: 'running', readyReplica: 1 },
      compute: { scaling: { scaleToZeroTimeout: 15 } }
    });
    await answerApi(ask(`${api}/from-code/pause`, { headers }));
    expect(said(await answerApi(ask(`${api}/from-code`, { method: 'GET', headers })))).toMatchObject({
      status: { state: 'paused' }
    });
    expect((await answerApi(ask(`${api}/from-code`, { method: 'DELETE', headers }))).status).toBe(202);
    expect(said(await answerApi(ask(api, { method: 'GET', headers })))).toEqual({ items: [] });
  });
  it('the router takes the price of an answer from the credits', async () => {
    vi.spyOn(brain, 'text').mockImplementation(async () => {
      now += 2000;
      return 'Hello!';
    });
    const url = 'https://router.huggingface.co/v1/chat/completions';
    const body = JSON.stringify({ ...(JSON.parse(HELLO) as object), model: 'Qwen/Qwen3-8B' });
    expect((await answerRouter(ask(url, { body }))).status).toBe(401);
    const headers = { authorization: `Bearer ${token}` };
    expect((await answerRouter(ask(url, { body, headers }))).status).toBe(200);
    expect(walletOf('sam').credits).toBe(5_000_000);
    expect(walletOf('sam').included.used).toBe(Math.round((2 * suggest(16.4e9)!.usdPerHour * 1e6) / 3600));
    endpoints.set(
      (s) => void (s.wallets = { sam: { ...newWallet(), included: { month: '2026-12', used: 100_000 } } })
    );
    expect((await answerRouter(ask(url, { body, headers }))).status).toBe(402);
  });
});

it('takes back the debts of a machine that ran on after the money had ended, once', () => {
  endpoints.set((s) => void (s.wallets.sam = { ...newWallet(), owed: 910_000_000 }));
  forgive();
  expect(walletOf('sam').owed).toBe(0);
  endpoints.set((s) => void (s.wallets.sam.owed = 40_000));
  forgive();
  expect(walletOf('sam').owed).toBe(40_000);
});

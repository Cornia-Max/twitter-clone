import { beforeEach, describe, expect, it, vi } from 'vitest';
import { brain, BrainError } from '@/brain';
import { mirror } from '@/mirror';
import { handleApi, readQuestion } from './api';
import { cut, merge } from './complete';
import { feeFor } from './credits';
import { readEndpoints } from './models';
import { changeKey, createKey, openrouter, periodStart } from './state';
import type { AiModelItem } from '@/contracts/mirror';
import type { SimResponse } from '@/contracts/web';

const model = (id: string, price: number): AiModelItem => ({
  id,
  name: id,
  vendor: 'Maker',
  createdAt: 0,
  contextLength: 1000,
  inputPerMUsd: price,
  outputPerMUsd: price * 5,
  description: '',
  modalities: ['text']
});

const ask = (key: string, body: unknown, path = 'chat/completions', method = 'POST'): Promise<SimResponse> =>
  handleApi({
    url: `https://openrouter.ai/api/v1/${path}`,
    method,
    headers: { Authorization: `Bearer ${key}` },
    body: typeof body === 'string' ? body : JSON.stringify(body),
    origin: 'terminal'
  });
const hello = { model: 'maker/paid', messages: [{ role: 'user', content: 'Hello there' }], max_tokens: 100 };
const errorOf = (r: SimResponse): [number, string] => [
  r.status,
  (JSON.parse(r.body) as { error: { message: string } }).error.message
];

let key = '';
let say = vi.spyOn(brain, 'text');

beforeEach(async () => {
  vi.restoreAllMocks();
  openrouter.set((s) => {
    s.keys = {};
    s.generations = [];
    s.wallets = { me: { bought: 10, used: 0 } };
  });
  key = await createKey('me', { name: 'Test', limitUsd: null, reset: null });
  vi.spyOn(mirror, 'aiModels').mockResolvedValue([model('maker/paid', 2), model('maker/free:free', 0)]);
  say = vi.spyOn(brain, 'text').mockImplementation(({ onDelta }) => {
    onDelta?.('Hi ');
    onDelta?.('STOP you');
    return Promise.resolve('Hi STOP you');
  });
});

describe('chat completions', () => {
  it('answers, counts tokens and takes the cost from the credits', async () => {
    const response = await ask(key, hello);
    const body = JSON.parse(response.body) as Record<string, never>;
    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      model: 'maker/paid',
      object: 'chat.completion',
      choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'Hi STOP you' } }],
      usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 }
    });
    expect(openrouter.get().wallets.me.used).toBeCloseTo((7 * 2 + 3 * 10) / 1e6, 9);
    expect(openrouter.get().generations[0]).toMatchObject({ tokensIn: 7, tokensOut: 3, streamed: false });
  });

  it('streams until a stop word and ends with the usage and [DONE]', async () => {
    const response = await ask(key, { ...hello, stream: true, stop: 'STOP' });
    let text = '';
    for await (const part of response.stream!) text += part;
    const chunks = text
      .split('\n\n')
      .filter((line) => line.startsWith('data: {'))
      .map(
        (line) => JSON.parse(line.slice(6)) as { choices: { delta: { content: string } }[]; usage?: unknown }
      );
    expect(chunks.map((c) => c.choices[0].delta.content).join('')).toBe('Hi ');
    expect(chunks.at(-1)?.usage).toBeTruthy();
    expect(chunks[0]).toMatchObject({ id: openrouter.get().generations[0].id });
    expect(text.endsWith('data: [DONE]\n\n')).toBe(true);
  });

  it('keeps no readable key', () => {
    expect(JSON.stringify(openrouter.get())).not.toContain(key);
  });

  it('refuses like the real API', async () => {
    expect(errorOf(await ask('sk-or-v1-wrong', hello))).toEqual([401, 'User not found.']);
    expect(errorOf(await ask(key, '{'))).toEqual([400, 'Invalid JSON in request body']);
    expect(errorOf(await ask(key, { ...hello, model: 'maker/none' }))).toEqual([
      400,
      'maker/none is not a valid model ID'
    ]);
    expect(errorOf(await ask(key, { ...hello, messages: [] }))[0]).toBe(400);
    expect(
      errorOf(await ask(key, { ...hello, messages: [{ role: 'user', content: 'x'.repeat(8000) }] }))[1]
    ).toMatch(/maximum context length is 1000/);
    changeKey(Object.keys(openrouter.get().keys)[0], { disabled: true });
    expect(errorOf(await ask(key, hello))[0]).toBe(401);
    expect(say).not.toHaveBeenCalled();
  });

  it('needs credits for paid models only', async () => {
    openrouter.set((s) => void (s.wallets.me = { bought: 0, used: 0 }));
    expect(errorOf(await ask(key, hello))[0]).toBe(402);
    expect((await ask(key, { ...hello, model: 'maker/free:free' })).status).toBe(200);
    openrouter.set((s) => void (s.wallets.me = { bought: 0.0005, used: 0 }));
    expect(errorOf(await ask(key, hello))[1]).toMatch(/can only afford \d+/);
  });

  it('stops a key at its own limit and free models after 20 requests a minute', async () => {
    const id = Object.keys(openrouter.get().keys)[0];
    changeKey(id, { limitUsd: 0.00001 });
    expect((await ask(key, hello)).status).toBe(200);
    expect(errorOf(await ask(key, hello))[0]).toBe(403);
    for (let i = 0; i < 20; i++) await ask(key, { ...hello, model: 'maker/free:free' });
    expect(errorOf(await ask(key, { ...hello, model: 'maker/free:free' }))).toEqual([
      429,
      'Rate limit exceeded: free-models-per-min. '
    ]);
  });

  it('says honestly when nobody can answer, also when streaming, and charges nothing', async () => {
    say.mockRejectedValue(new BrainError('no_key', 'none'));
    expect(errorOf(await ask(key, hello))).toEqual([
      503,
      expect.stringContaining('Claude API key') as string
    ]);
    expect(errorOf(await ask(key, { ...hello, stream: true }))[0]).toBe(503);
    expect(openrouter.get().wallets.me.used).toBe(0);
  });

  it('tells a key and an account what they have used', async () => {
    await ask(key, hello);
    const { data } = JSON.parse((await ask(key, '', 'credits', 'GET')).body) as {
      data: Record<string, number>;
    };
    expect(data.total_credits).toBe(10);
    expect(data.total_usage).toBeGreaterThan(0);
    const id = openrouter.get().generations[0].id;
    expect((await ask(key, '', `generation?id=${id}`, 'GET')).status).toBe(200);
  });
});

describe('pieces', () => {
  it('cuts at limits and stop words', () => {
    expect(cut('abcdefgh', [], 1)).toEqual({ text: 'abcd', finish: 'length' });
    expect(cut('ab|cd', ['|'], 10)).toEqual({ text: 'ab', finish: 'stop' });
  });
  it('joins turns of the same side', () => {
    expect(
      merge([
        { role: 'assistant', content: 'x' },
        { role: 'user', content: 'a' },
        { role: 'user', content: 'b' }
      ]).map((t) => t.content)
    ).toEqual(['a\n\nb']);
  });
  it('reads tools and formats', () => {
    expect(
      readQuestion({
        ...hello,
        response_format: { type: 'json_object' },
        tools: [{ type: 'function', function: { name: 'weather' } }],
        tool_choice: 'required'
      })
    ).toMatchObject({ json: {}, tools: [{ name: 'weather' }], toolChoice: 'required', maxTokens: 100 });
  });
  it('charges the fee of the price list', () => {
    expect([feeFor(5), feeFor(10), feeFor(100)]).toEqual([80, 80, 550]);
  });
  it('starts limits over in UTC, weeks on Monday', () => {
    const wednesday = Date.UTC(2026, 11, 23, 15);
    expect(periodStart('weekly', wednesday)).toBe(Date.UTC(2026, 11, 21));
    expect(periodStart('monthly', wednesday)).toBe(Date.UTC(2026, 11, 1));
  });
  it('reads the providers of a model, and nothing from nonsense', () => {
    expect(readEndpoints('nope')).toBeNull();
    expect(
      readEndpoints(
        JSON.stringify({
          data: {
            architecture: {},
            endpoints: [{ provider_name: 'A', pricing: { prompt: '0.000003', completion: '0.000015' } }]
          }
        })
      )?.list[0]
    ).toMatchObject({ provider: 'A', inputPerMUsd: 3, outputPerMUsd: 15, uptime: null });
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { brain, BrainError } from '@/brain';
import { clock, DAY } from '@/kernel/clock';
import { accountsState, createAccount } from '@/world/accounts';
import { race } from '../race/state';
import { anthropicApi } from './anthropic-api';
import { geminiApi } from './gemini-api';
import { openaiApi } from './openai-api';
import { check, modelsOf } from './answer';
import {
  archiveProject,
  book,
  createKey,
  dev,
  edit,
  findKey,
  openOrg,
  projectsOf,
  saveProject,
  spentMicro,
  tierOf
} from './orgs';
import type { LabModel } from '@/contracts/race';
import type { SimRequest, SimResponse } from '@/contracts/web';
import type { ApiKey, Vendor } from './orgs';

const model = (id: string, labId: string, name: string, price: number): LabModel => ({
  id,
  labId,
  name,
  releasedAt: Date.UTC(2026, 10, 1),
  capability: {
    reasoning: 80,
    coding: 80,
    math: 80,
    knowledge: 80,
    writing: 80,
    chat: 80,
    safety: 80,
    multilingual: 80
  },
  contextLength: 200_000,
  inputPerMUsd: price / 5,
  outputPerMUsd: price,
  openWeights: false,
  blurb: '',
  provenance: 'mirrored'
});
const SERVICE = { anthropic: 'claude', openai: 'chatgpt', google: 'google' } as const;
type Body = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function customer(vendor: Vendor, dollars = 10): Promise<string> {
  await createAccount({
    service: SERVICE[vendor],
    displayName: 'Alex Rivera',
    email: 'alex@gmail.com',
    via: 'google'
  });
  const org = openOrg(vendor);
  if (!org) throw new Error('no organisation');
  if (dollars)
    edit(org.id, (draft) => {
      draft.creditMicro = dollars * 1e6;
      draft.purchases = [
        { id: 'inv_1', at: clock.now(), cents: dollars * 100, kind: 'purchase', note: 'Credit purchase' }
      ];
    });
  return createKey(org.id, 'test');
}
const request = (url: string, headers: Record<string, string>, body?: unknown): SimRequest => ({
  url,
  method: body === undefined ? 'GET' : 'POST',
  headers,
  body: body === undefined ? null : JSON.stringify(body),
  origin: 'terminal'
});
const read = async (response: SimResponse): Promise<string> => {
  let all = '';
  for await (const part of response.stream ?? []) all += part;
  return all;
};
const claude = (key: string, body: unknown, path = '/v1/messages'): Promise<SimResponse> =>
  anthropicApi(
    request(`https://api.anthropic.com${path}`, { 'X-Api-Key': key, 'anthropic-version': '2023-06-01' }, body)
  );
const hello = { model: 'claude-opus-5-6', max_tokens: 200, messages: [{ role: 'user', content: 'Hello' }] };

let said = 'Hello there!';
beforeEach(() => {
  said = 'Hello there!';
  race.set((s) => {
    s.real = [
      model('anthropic/claude-opus-5.6', 'anthropic', 'Claude Opus 5.6', 20),
      model('openai/gpt-6.2-sol', 'openai', 'GPT-6.2 Sol', 10),
      model('google/gemini-helium', 'google', 'Gemini Helium', 7.5)
    ];
  });
  vi.spyOn(brain, 'text').mockImplementation(async ({ onDelta }) => {
    for (const piece of said.match(/[\s\S]{1,5}/g) ?? []) onDelta?.(piece);
    return said;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  dev.reset();
  race.reset();
  accountsState.reset();
});

describe('api.anthropic.com', () => {
  it('takes the key as a bearer token too, the way its Python package sends it', async () => {
    const response = await anthropicApi(
      request(
        'https://api.anthropic.com/v1/messages',
        { Authorization: `Bearer ${await customer('anthropic')}`, 'anthropic-version': '2026-10-21' },
        hello
      )
    );
    expect(response.status).toBe(200);
  });
  it('answers in the shape of the Messages API and bills by the token', async () => {
    const key = await customer('anthropic');
    expect(key).toMatch(/^sk-ant-api03-[\w-]{90,}$/);
    const response = await claude(key, hello);
    const body = JSON.parse(response.body) as Body;
    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      type: 'message',
      role: 'assistant',
      model: 'claude-opus-5-6',
      content: [{ type: 'text', text: 'Hello there!' }],
      stop_reason: 'end_turn',
      stop_sequence: null
    });
    expect(body.id).toMatch(/^msg_01/);
    const org = Object.values(dev.get().orgs)[0];
    const cost = body.usage.input_tokens * 4 + body.usage.output_tokens * 20;
    expect(spentMicro(org, 0)).toBe(cost);
    expect(org.creditMicro).toBe(10e6 - cost);
    expect(response.headers['request-id']).toMatch(/^req_/);
  });

  it('streams the documented events in order', async () => {
    const key = await customer('anthropic');
    const text = await read(await claude(key, { ...hello, stream: true }));
    const kinds = [...text.matchAll(/^event: (\w+)$/gm)].map(([, kind]) => kind);
    expect(kinds.slice(0, 3)).toEqual(['message_start', 'content_block_start', 'ping']);
    expect(kinds.slice(-3)).toEqual(['content_block_stop', 'message_delta', 'message_stop']);
    const words = [...text.matchAll(/^data: (.+)$/gm)]
      .map(([, json]) => JSON.parse(json) as Body)
      .filter(({ type }) => type === 'content_block_delta')
      .map(({ delta }) => delta.text)
      .join('');
    expect(words).toBe('Hello there!');
  });

  it('stops at stop sequences, also while streaming, and at max_tokens', async () => {
    const key = await customer('anthropic');
    said = 'one two END three';
    const body = JSON.parse((await claude(key, { ...hello, stop_sequences: ['END'] })).body) as Body;
    expect(body).toMatchObject({
      stop_reason: 'stop_sequence',
      stop_sequence: 'END',
      content: [{ text: 'one two ' }]
    });
    const streamed = await read(await claude(key, { ...hello, stop_sequences: ['END'], stream: true }));
    expect(streamed).not.toContain('END three');
    expect(streamed).not.toMatch(/"text":"[^"]*E(N)?"/);
    said = 'x'.repeat(100);
    const cut = JSON.parse((await claude(key, { ...hello, max_tokens: 5 })).body) as Body;
    expect(cut.stop_reason).toBe('max_tokens');
    expect(cut.content[0].text).toHaveLength(20);
  });

  it('turns tool calls into tool_use blocks', async () => {
    const key = await customer('anthropic');
    vi.spyOn(brain, 'json').mockResolvedValue({
      text: '',
      calls: [
        { name: 'get_weather', argumentsJson: '{"city":"Paris"}' },
        { name: 'invented', argumentsJson: '{}' }
      ]
    } as never);
    const tools = [{ name: 'get_weather', description: 'Weather', input_schema: { type: 'object' } }];
    const body = JSON.parse((await claude(key, { ...hello, tools })).body) as Body;
    expect(body.stop_reason).toBe('tool_use');
    expect(body.content).toEqual([
      {
        type: 'tool_use',
        id: expect.stringMatching(/^toolu_01/),
        name: 'get_weather',
        input: { city: 'Paris' }
      }
    ]);
  });

  it('refuses the way the real one does', async () => {
    const key = await customer('anthropic', 0);
    const error = async (response: Promise<SimResponse>): Promise<[number, string, string]> => {
      const { status, body } = await response;
      const { error: why, type } = JSON.parse(body) as Body;
      expect(type).toBe('error');
      return [status, why.type, why.message];
    };
    expect(await error(claude('sk-ant-api03-wrong', hello))).toEqual([
      401,
      'authentication_error',
      'invalid x-api-key'
    ]);
    expect((await error(claude(key, hello)))[2]).toMatch(/^Your credit balance is too low/);
    expect(await error(claude(key, { ...hello, model: 'claude-9' }))).toEqual([
      404,
      'not_found_error',
      'model: claude-9'
    ]);
    expect(await error(claude(key, { ...hello, max_tokens: undefined }))).toEqual([
      400,
      'invalid_request_error',
      'max_tokens: Field required'
    ]);
    expect(
      (await error(claude(key, { ...hello, messages: [{ role: 'system', content: 'x' }] })))[2]
    ).toContain('Unexpected role "system"');
    race.set((s) => {
      s.changes = { 'anthropic/claude-opus-5.6': { retiredAt: 1, at: 1 } };
    });
    expect((await error(claude(key, hello)))[0]).toBe(404);
  });

  it('says 529 when the world has nobody to answer, and does not charge for it', async () => {
    const key = await customer('anthropic');
    vi.spyOn(brain, 'text').mockRejectedValue(new BrainError('budget', 'used up'));
    const response = await claude(key, hello);
    expect(response.status).toBe(529);
    expect((JSON.parse(response.body) as Body).error).toMatchObject({
      type: 'overloaded_error',
      message: expect.stringMatching(/^Overloaded\. .*budget/)
    });
    expect(Object.values(dev.get().orgs)[0].creditMicro).toBe(10e6);
  });

  it('lists models and counts tokens', async () => {
    const key = await customer('anthropic', 0);
    const list = JSON.parse(
      (await anthropicApi(request('https://api.anthropic.com/v1/models', { 'x-api-key': key }))).body
    ) as Body;
    expect(list.data[0]).toMatchObject({
      type: 'model',
      id: 'claude-opus-5-6',
      display_name: 'Claude Opus 5.6'
    });
    const counted = await claude(key, { ...hello, max_tokens: undefined }, '/v1/messages/count_tokens');
    expect((JSON.parse(counted.body) as Body).input_tokens).toBeGreaterThan(0);
  });
});

describe('api.openai.com', () => {
  const ask = (key: string, path: string, body?: unknown): Promise<SimResponse> =>
    openaiApi(request(`https://api.openai.com${path}`, key ? { authorization: `Bearer ${key}` } : {}, body));
  const chat = { model: 'gpt-6.2-sol', messages: [{ role: 'user', content: 'Hello' }] };

  it('speaks Chat Completions, streamed and not', async () => {
    const key = await customer('openai');
    const body = JSON.parse((await ask(key, '/v1/chat/completions', chat)).body) as Body;
    expect(body).toMatchObject({
      object: 'chat.completion',
      model: 'gpt-6.2-sol',
      choices: [{ index: 0, message: { role: 'assistant', content: 'Hello there!' }, finish_reason: 'stop' }]
    });
    expect(body.usage.total_tokens).toBe(body.usage.prompt_tokens + body.usage.completion_tokens);
    const text = await read(
      await ask(key, '/v1/chat/completions', {
        ...chat,
        stream: true,
        stream_options: { include_usage: true }
      })
    );
    expect(text.trimEnd().endsWith('data: [DONE]')).toBe(true);
    const chunks = [...text.matchAll(/^data: (\{.+)$/gm)].map(([, json]) => JSON.parse(json) as Body);
    expect(chunks.map((chunk) => chunk.choices[0]?.delta.content ?? '').join('')).toBe('Hello there!');
    expect(chunks.at(-1)?.usage.prompt_tokens).toBeGreaterThan(0);
  });

  it('speaks the Responses API, streamed and not', async () => {
    const key = await customer('openai');
    const input = { model: 'gpt-6.2-sol', input: 'Hello', instructions: 'Be brief' };
    const body = JSON.parse((await ask(key, '/v1/responses', input)).body) as Body;
    expect(body).toMatchObject({
      object: 'response',
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: 'Hello there!' }] }]
    });
    const text = await read(await ask(key, '/v1/responses', { ...input, stream: true }));
    const events = [...text.matchAll(/^data: (.+)$/gm)].map(([, json]) => JSON.parse(json) as Body);
    expect(events.map(({ sequence_number: n }) => n)).toEqual(events.map((_, i) => i));
    expect(events[0].type).toBe('response.created');
    expect(events.at(-1)?.type).toBe('response.completed');
  });

  it('has its own words for trouble', async () => {
    const code = async (response: Promise<SimResponse>): Promise<[number, string | null]> => {
      const { status, body } = await response;
      return [status, (JSON.parse(body) as Body).error.code];
    };
    const key = await customer('openai', 0);
    expect(await code(ask('', '/v1/chat/completions', chat))).toEqual([401, null]);
    expect(await code(ask('sk-proj-nope', '/v1/chat/completions', chat))).toEqual([401, 'invalid_api_key']);
    expect(await code(ask(key, '/v1/chat/completions', chat))).toEqual([429, 'insufficient_quota']);
    expect(await code(ask(key, '/v1/chat/completions', { ...chat, model: 'gpt-99' }))).toEqual([
      404,
      'model_not_found'
    ]);
    edit(openOrg('openai')?.id ?? '', (org) => void (org.creditMicro = 5e6));
    for (let i = 0; i < 3; i++) expect((await ask(key, '/v1/chat/completions', chat)).status).toBe(200);
    expect(await code(ask(key, '/v1/chat/completions', chat))).toEqual([429, 'rate_limit_exceeded']);
  });
});

describe('generativelanguage.googleapis.com', () => {
  const ask = (path: string, key: string, body?: unknown): Promise<SimResponse> =>
    geminiApi(
      request(`https://generativelanguage.googleapis.com/v1beta/${path}`, { 'x-goog-api-key': key }, body)
    );
  const prompt = { contents: [{ parts: [{ text: 'Hello' }] }] };

  it('answers for free on the small models, without charging', async () => {
    const key = await customer('google', 0);
    const response = await ask('models/gemini-helium:generateContent', key, prompt);
    expect(JSON.parse(response.body)).toMatchObject({
      candidates: [{ content: { role: 'model', parts: [{ text: 'Hello there!' }] }, finishReason: 'STOP' }],
      modelVersion: 'gemini-helium'
    });
    expect(openOrg('google')?.creditMicro).toBe(0);
    const streamed = await read(await ask('models/gemini-helium:streamGenerateContent', key, prompt));
    const parts = JSON.parse(streamed) as Body[];
    expect(
      parts
        .flatMap(({ candidates }) => candidates[0].content.parts)
        .map(({ text }: Body) => text)
        .join('')
    ).toBe('Hello there!');
  });

  it('explains what is wrong', async () => {
    const key = await customer('google', 0);
    const status = async (response: Promise<SimResponse>): Promise<string> =>
      (JSON.parse((await response).body) as Body).error.status;
    expect(await status(ask('models/gemini-helium:generateContent', 'AIzaNope', prompt))).toBe(
      'INVALID_ARGUMENT'
    );
    expect(await status(ask('models/gemini-99:generateContent', key, prompt))).toBe('NOT_FOUND');
    expect(await status(ask('models/gemini-helium:generateContent', key, {}))).toBe('INVALID_ARGUMENT');
  });
});

describe('usage tiers', () => {
  it('rise with what was bought, and spending stops at the limit of the month', async () => {
    const key = await customer('anthropic', 50);
    const org = openOrg('anthropic');
    if (!org) throw new Error('no organisation');
    expect(tierOf(org).name).toBe('Build');
    edit(org.id, (draft) => {
      draft.ownLimitCents = 100;
      draft.usage = [
        {
          hour: clock.now(),
          keyId: 'k',
          modelId: 'm',
          requests: 1,
          errors: 0,
          tokensIn: 0,
          tokensOut: 0,
          micro: 1.5e6
        }
      ];
    });
    const blocked = await claude(key, hello);
    expect(blocked.status).toBe(400);
    expect((JSON.parse(blocked.body) as Body).error.message).toContain(
      'You have reached your specified API usage limits'
    );
    edit(org.id, (draft) => void (draft.usage[0].hour -= 40 * DAY));
    expect((await claude(key, hello)).status).toBe(200);
  });

  it('stops the keys of a project once its budget is used up, and only those', async () => {
    const free = await customer('anthropic');
    const org = openOrg('anthropic')!;
    saveProject(org.id, { id: '', name: 'Bot', limitCents: 100 });
    const [, bot] = projectsOf(openOrg('anthropic')!);
    const secret = await createKey(org.id, 'bot', undefined, bot.id);
    const { key } = (await findKey('anthropic', secret))!;
    book(org.id, { keyId: key.id, modelId: 'm', status: 200, tokensIn: 1, tokensOut: 1, micro: 2e6, ms: 1 });
    const model = modelsOf('anthropic')[0];
    const ask = (holder: ApiKey): unknown =>
      check(openOrg('anthropic')!, holder, model, {
        system: '',
        turns: [{ role: 'user', content: 'hi' }],
        maxTokens: 10,
        stops: [],
        tools: [],
        toolChoice: 'auto',
        json: null
      });
    expect(() => ask(key)).toThrow('spend_limit');
    expect(() => ask(openOrg('anthropic')!.keys.at(-1)!)).not.toThrow();
    archiveProject(org.id, bot.id);
    expect(await findKey('anthropic', secret)).toBeNull();
    expect(await findKey('anthropic', free)).not.toBeNull();
  });
});

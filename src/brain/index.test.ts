// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { slices } from '@/kernel/slice';
import { secrets, settings } from '@/world/settings';
import { brain, brainState, spentToday, usage } from './index';
// Loaded beforehand: a module cannot be fetched while the timers are fake.
import './sdk';
import type { BrainRequest, Lane } from './index';

const server = vi.hoisted(() => {
  const fetch = vi.fn<(url: unknown, init: RequestInit) => Promise<Response>>();
  // The SDK keeps the function it finds when the client is made.
  globalThis.fetch = ((url: unknown, init: RequestInit) => fetch(url, init)) as typeof globalThis.fetch;
  return { fetch };
});

const PRICE = { input: 1, output: 10 };
const Schema = z.object({ ok: z.boolean() });
const ask = (lane: Lane = 'live', more: Partial<BrainRequest> = {}) =>
  brain.json({ task: `test.${lane}`, lane, system: 's', prompt: 'p', schema: Schema, ...more });

const events = (
  text: string,
  { tokens = 100, stop = 'end_turn' }: { tokens?: number; stop?: string } = {}
): [string, object][] => [
  [
    'message_start',
    {
      message: {
        id: 'm',
        type: 'message',
        role: 'assistant',
        model: 'test',
        content: [],
        stop_reason: null,
        usage: { input_tokens: 10, output_tokens: 1 }
      }
    }
  ],
  ['content_block_start', { index: 0, content_block: { type: 'text', text: '' } }],
  ['content_block_delta', { index: 0, delta: { type: 'text_delta', text } }],
  ['content_block_stop', { index: 0 }],
  ['message_delta', { delta: { stop_reason: stop }, usage: { output_tokens: tokens } }],
  ['message_stop', {}]
];
/** An answer as the API streams it. With `open` the connection stays silent after these events. */
const respond = (list: [string, object][], open = false): Response =>
  new Response(
    new ReadableStream({
      start(controller) {
        for (const [type, data] of list)
          controller.enqueue(
            new TextEncoder().encode(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
          );
        if (!open) controller.close();
      }
    }),
    { headers: { 'content-type': 'text/event-stream' } }
  );
const failure = (status: number, message: string): Response =>
  Response.json({ type: 'error', error: { type: 'invalid_request_error', message } }, { status });
const never = (init: RequestInit): Promise<Response> =>
  new Promise((_, reject) =>
    init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
  );

/** Answers that wait until the test lets them go. */
function gated(text = '{"ok":true}', options?: { tokens?: number }): (() => void)[] {
  const open: (() => void)[] = [];
  server.fetch.mockImplementation(
    () => new Promise((resolve) => open.push(() => resolve(respond(events(text, options)))))
  );
  return open;
}
const settled = async (): Promise<void> => void (await vi.advanceTimersByTimeAsync(10));

const offline = vi.fn();
let round = 0;
let quiet: () => void;
beforeEach(() => {
  vi.useFakeTimers();
  // Later every time: what one test left waiting is over in the next.
  vi.setSystemTime(Date.parse('2026-12-22T12:00:00Z') + 10 * MINUTE * round++);
  server.fetch.mockReset();
  offline.mockReset();
  quiet = bus.on('brain.offline', offline);
  usage.reset();
  brainState.reset();
  settings.reset();
  settings.set((s) => {
    s.model = { id: 'test', name: 'Test', price: PRICE, supportsEffort: false };
    s.dailyBudgetUsd = 10;
  });
  secrets.set((s) => void (s.anthropicKey = 'sk-ant-test'));
});
afterEach(() => {
  quiet();
  vi.useRealTimers();
});

describe('long answers', () => {
  it('waits for an answer that takes minutes', async () => {
    server.fetch.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      return respond(events('{"ok":true}'));
    });
    const answer = ask('live', { maxTokens: 28_000 });
    await vi.advanceTimersByTimeAsync(3000);
    expect(await answer).toEqual({ ok: true });
    expect(JSON.parse(String(server.fetch.mock.calls[0][1].body))).toMatchObject({ stream: true });
  });

  it('gives up on a stuck answer once, and counts what it cost', async () => {
    server.fetch.mockImplementation(async (_, init) => {
      const response = respond(events('{"ok').slice(0, 3), true);
      const body = response.body!.getReader();
      return new Response(
        new ReadableStream({
          start(controller) {
            init.signal?.addEventListener('abort', () =>
              controller.error(new DOMException('aborted', 'AbortError'))
            );
          },
          async pull(controller) {
            const { value } = await body.read();
            if (value) controller.enqueue(value);
          }
        }),
        { headers: { 'content-type': 'text/event-stream' } }
      );
    });
    const answer = ask('live', { maxTokens: 6000 }).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(3 * MINUTE);
    expect(brainState.get().active).toBe(1);
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(await answer).toMatchObject({ problem: 'network', message: 'Claude took too long to answer.' });
    expect(server.fetch).toHaveBeenCalledTimes(1);
    expect(spentToday()).toBeCloseTo((10 * PRICE.input + 7500 * PRICE.output) / 1e6);
    expect(brainState.get().active).toBe(0);
  });

  it('does not repeat a request that Anthropic never answered', async () => {
    server.fetch.mockImplementation((_, init) => never(init));
    const answer = ask().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(await answer).toMatchObject({ problem: 'network', message: 'Could not reach Anthropic.' });
    expect(server.fetch).toHaveBeenCalledTimes(1);
    expect(spentToday()).toBeGreaterThan(0);
  });

  it('repeats what was turned away, which costs nothing', async () => {
    server.fetch
      .mockResolvedValueOnce(failure(529, 'Overloaded'))
      .mockResolvedValueOnce(respond(events('{"ok":true}')));
    const answer = ask();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(await answer).toEqual({ ok: true });
    expect(server.fetch).toHaveBeenCalledTimes(2);
    expect(Object.values(usage.get().days)[0].calls).toBe(1);
  });

  it('gives a cut-off answer twice the room, and thinking room of its own', async () => {
    server.fetch
      .mockResolvedValueOnce(respond(events('{"ok', { stop: 'max_tokens' })))
      .mockResolvedValueOnce(respond(events('{"ok":true}')));
    expect(await ask('live', { maxTokens: 1000 })).toEqual({ ok: true });
    expect(server.fetch.mock.calls.map(([, init]) => JSON.parse(String(init.body)).max_tokens)).toEqual([
      2500, 5000
    ]);
  });
});

describe('the queue', () => {
  it('keeps a place free for the player', async () => {
    const open = gated();
    const crowd = [...Array.from({ length: 11 }, () => ask('react')), ask('ambient'), ask('ambient')];
    await settled();
    expect(open).toHaveLength(10);
    const live = ask('live');
    await settled();
    expect(open).toHaveLength(11);
    open[10]();
    await settled();
    expect(await live).toEqual({ ok: true });
    for (let i = 0; i < 14; i++) {
      open[i]?.();
      await settled();
    }
    await Promise.all(crowd);
  });

  it('lets the background draw one picture at a time, and think next to it', async () => {
    const open = gated();
    const drawings = [1, 2].map(() => ask('ambient', { effort: 'medium' }));
    await settled();
    expect(open).toHaveLength(1);
    const thought = ask('ambient');
    await settled();
    expect(open).toHaveLength(2);
    open[1]();
    expect(await thought).toEqual({ ok: true });
    open[0]();
    await settled();
    open[2]();
    await Promise.all(drawings);
  });

  it('lets everybody think at once while days are skipped', async () => {
    const still = vi.spyOn(clock, 'speed').mockReturnValue(0);
    bus.emit('world.skipping', { from: 0, to: 30 * DAY });
    const open = gated();
    const crowd = [
      ...Array.from({ length: 5 }, () => ask('ambient')),
      ask('ambient', { effort: 'medium' }),
      ask('ambient', { effort: 'medium' })
    ];
    await settled();
    expect(open).toHaveLength(7);
    open.forEach((go) => go());
    await Promise.all(crowd);
    still.mockRestore();
  });
});

describe('a form Anthropic turns down', () => {
  const Deeds = z.object({
    says: z.string().nullable(),
    does: z.array(z.object({ what: z.enum(['Wave', 'Leave']), because: z.string().nullable() }))
  });
  const deeds = (): Promise<z.infer<typeof Deeds>> =>
    brain.json({ task: 'test.live', lane: 'live', system: 's', prompt: 'What now?', schema: Deeds });
  const sent = (
    n: number
  ): { output_config?: object; max_tokens: number; messages: { content: unknown }[] } =>
    JSON.parse(String(server.fetch.mock.calls[n][1].body)) as never;

  it('is asked for in words instead, at once and from then on', async () => {
    server.fetch.mockResolvedValueOnce(failure(400, 'Schema is too complex for compilation.'));
    server.fetch.mockImplementation(async () =>
      respond(events('Sure:\n```json\n{"does":[{"what":"wave"}]}\n```'))
    );
    const first = deeds();
    await vi.advanceTimersByTimeAsync(3000);
    // What was left out is null, and the choice has its capital.
    expect(await first).toEqual({ says: null, does: [{ what: 'Wave', because: null }] });
    expect(sent(0).output_config).toHaveProperty('format');
    expect(sent(1).output_config).toBeUndefined();
    expect(sent(1).max_tokens).toBe(sent(0).max_tokens);
    expect(JSON.stringify(sent(1).messages)).toMatch(/What now\?.*JSON Schema.*Leave/);
    expect(offline).not.toHaveBeenCalled();

    await deeds();
    expect(server.fetch).toHaveBeenCalledTimes(3);
    expect(sent(2).output_config).toBeUndefined();
    // Another form is held to as ever.
    server.fetch.mockResolvedValueOnce(respond(events('{"ok":true}')));
    await ask();
    expect(sent(3).output_config).toHaveProperty('format');
  });

  it('is asked for in words too when nobody begins to answer', async () => {
    const Big = z.object({ far: z.object({ away: z.string() }) });
    const big = (): Promise<unknown> =>
      brain.json({ task: 'test.live', lane: 'live', system: 's', prompt: 'p', schema: Big });
    server.fetch.mockImplementationOnce((_, init) => never(init));
    server.fetch.mockImplementation(async () => respond(events('{"far":{"away":"x"}}')));
    const answer = big();
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(await answer).toEqual({ far: { away: 'x' } });
    expect(sent(1).output_config).toBeUndefined();
  });

  it('hears once what was wrong with the answer', async () => {
    server.fetch.mockResolvedValueOnce(
      respond(events('{"says":"hi","does":[{"what":"Dance","because":null}]}'))
    );
    server.fetch.mockResolvedValueOnce(respond(events('{"says":"hi","does":[]}')));
    expect(await deeds()).toEqual({ says: 'hi', does: [] });
    expect(JSON.stringify(sent(1).messages)).toContain('did not fit');
  });

  it('does not take other refusals for one', async () => {
    server.fetch.mockResolvedValue(failure(400, 'messages: text content blocks must be non-empty'));
    await expect(ask()).rejects.toMatchObject({ problem: 'refused' });
    expect(server.fetch).toHaveBeenCalledTimes(1);
  });
});

describe('the budget', () => {
  it('holds for calls that start together', async () => {
    settings.set((s) => void (s.dailyBudgetUsd = 0.001));
    server.fetch.mockImplementation(async () => respond(events('{"ok":true}', { tokens: 60 })));
    const calls = await Promise.allSettled(Array.from({ length: 5 }, () => ask()));
    expect(calls.map(({ status }) => status)).toEqual([
      'fulfilled',
      'fulfilled',
      'rejected',
      'rejected',
      'rejected'
    ]);
    expect(spentToday()).toBeLessThan(0.0015);
  });

  it('is asked again before a second attempt', async () => {
    settings.set((s) => void (s.dailyBudgetUsd = 0.001));
    server.fetch.mockImplementation(async () => respond(events('{"ok', { tokens: 200, stop: 'max_tokens' })));
    await expect(ask()).rejects.toMatchObject({ problem: 'budget' });
    expect(server.fetch).toHaveBeenCalledTimes(1);
  });

  it('is not called used up while the player can still ask', async () => {
    settings.set((s) => void (s.dailyBudgetUsd = 0.0015));
    server.fetch.mockImplementation(async () => respond(events('{"ok":true}', { tokens: 60 })));
    const calls = await Promise.allSettled(Array.from({ length: 4 }, () => ask('ambient')));
    expect(calls.filter(({ status }) => status === 'rejected')).toHaveLength(2);
    expect(brainState.get().problem).toBeNull();
    expect(offline).not.toHaveBeenCalled();
    expect(await ask('live')).toEqual({ ok: true });
  });

  it('is counted for the account, not for a world', () => {
    expect(slices.exportAll()).not.toHaveProperty('usage');
  });
});

describe('answers that will not come', () => {
  it('tells a request that can never work from trouble that passes', async () => {
    server.fetch.mockImplementation(async () => failure(400, 'prompt is too long: 250000 tokens'));
    await expect(ask()).rejects.toMatchObject({ problem: 'refused' });
    expect(brainState.get().problem?.message).toContain('prompt is too long');
  });

  it('does not wait for a limit that ends with the month', async () => {
    for (const status of [400, 429]) {
      server.fetch.mockReset();
      server.fetch.mockImplementation(async () =>
        Response.json(
          {
            type: 'error',
            error: {
              type: status === 429 ? 'rate_limit_error' : 'invalid_request_error',
              message:
                'You have reached your API usage limits: your organization has crossed its monthly API usage threshold.'
            }
          },
          { status, headers: { 'x-should-retry': 'false' } }
        )
      );
      await expect(ask()).rejects.toMatchObject({ problem: 'no_credit' });
      expect(server.fetch).toHaveBeenCalledTimes(1);
      expect(brainState.get().problem?.message).toContain('spending limit');
    }
    server.fetch.mockImplementation(async () => respond(events('{"ok":true}')));
    expect(await ask()).toEqual({ ok: true });
    expect(brainState.get().problem).toBeNull();
  });

  it('asks again when the key was too fast, the background last', async () => {
    const waiting = gated();
    const slow = (seconds: number): Response =>
      new Response(
        JSON.stringify({ type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }),
        {
          status: 429,
          // Without it the SDK would try once more by itself.
          headers: { 'retry-after': String(seconds), 'x-should-retry': 'false' }
        }
      );
    server.fetch.mockImplementationOnce(async () => slow(7));
    const answer = ask('react');
    await settled();
    const ambient = ask('ambient');
    await vi.advanceTimersByTimeAsync(5000);
    expect(server.fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2500);
    expect(server.fetch).toHaveBeenCalledTimes(2);
    waiting.shift()!();
    await settled();
    expect(await answer).toEqual({ ok: true });
    expect(offline).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(MINUTE + 1000);
    expect(server.fetch).toHaveBeenCalledTimes(3);
    waiting.shift()!();
    await settled();
    expect(await ambient).toEqual({ ok: true });
  });

  it('treats a refusal as an answer', async () => {
    server.fetch.mockImplementation(async () => respond(events('', { stop: 'refusal' })));
    await expect(ask()).rejects.toMatchObject({ problem: 'refused' });
    expect(brainState.get().problem).toBeNull();
    expect(spentToday()).toBeGreaterThan(0);
  });
});

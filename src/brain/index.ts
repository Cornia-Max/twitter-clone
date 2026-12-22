import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { DAY, MINUTE } from '@/kernel/clock';
import { bus } from '@/kernel/bus';
import { createSlice } from '@/kernel/slice';
import { secrets, settings } from '@/world/settings';
import { costUsd, DEFAULT_MODEL, priceOf } from './models';
import { WORLD_RULES } from './rules';
import type { z } from 'zod';
import type { BrainModel } from '@/world/settings';
import type { Ms } from '@/contracts/common';
import type { TokenUsage } from './models';

declare module '@/kernel/bus' {
  interface WorldEvents {
    'brain.offline': { reason: BrainProblem; message: string };
    'brain.online': { model: string };
  }
}

/**
 * - `live`     the player is looking at a spinner (chat, search, support)
 * - `react`    a consequence of something the player did (replies, emails, applications)
 * - `ambient`  the world living its own life; first to be dropped when budget runs low
 */
export type Lane = 'live' | 'react' | 'ambient';

export type BrainProblem =
  | 'no_key'
  | 'bad_key'
  | 'budget'
  | 'rate_limited'
  | 'network'
  | 'refused'
  | 'bad_output'
  | 'aborted'
  | 'no_credit';

export class BrainError extends Error {
  constructor(
    readonly problem: BrainProblem,
    message: string
  ) {
    super(message);
    this.name = 'BrainError';
  }
}

export interface BrainRequest {
  /** 'x.reactions', 'mail.reply'... for the usage meter. */
  task: string;
  lane: Lane;
  /** Stable instructions for this kind of call. Cached: keep it free of names, dates and numbers. */
  system: string;
  /** Everything specific to this call. */
  prompt: string;
  /** Default 'low'. Use 'medium' for judgement-heavy work (hiring decisions, code review, long articles). */
  effort?: 'low' | 'medium' | 'high';
  maxTokens?: number;
  signal?: AbortSignal;
  /** Earlier turns of a chat, oldest first; `prompt` is then the newest user turn. */
  history?: { role: 'user' | 'assistant'; content: string }[];
  /** Replaces WORLD_RULES + system entirely (used when Claude plays a chatbot product, which has its own persona). */
  bareSystem?: string;
}

interface DayUsage {
  usd: number;
  calls: number;
  tokensIn: number;
  tokensOut: number;
  byTask: Record<string, { usd: number; calls: number }>;
}

const emptyDay = (): DayUsage => ({ usd: 0, calls: 0, tokensIn: 0, tokensOut: 0, byTask: {} });
const dayKey = (at: Ms): string => new Date(at).toLocaleDateString('en-CA');

export const usage = createSlice('usage', () => ({ days: {} as Record<string, DayUsage>, totalUsd: 0 }));
export const brainState = createSlice(
  'brainState',
  () => ({ active: 0, queued: 0, problem: null as { kind: BrainProblem; message: string; at: Ms } | null }),
  { persist: false }
);

export const spentToday = (): number => usage.get().days[dayKey(Date.now())]?.usd ?? 0;

const baseURL = process.env.NEXT_PUBLIC_CLAUDE_BASE_URL || undefined;

let client: { key: string; api: Anthropic } | undefined;
function api(key: string): Anthropic {
  if (client?.key !== key)
    client = {
      key,
      // The key goes from this browser straight to Anthropic. It never touches our server.
      api: new Anthropic({
        apiKey: key,
        baseURL,
        dangerouslyAllowBrowser: true,
        maxRetries: 3,
        timeout: 90_000
      })
    };
  return client.api;
}

function toProblem(error: unknown): BrainError {
  if (error instanceof BrainError) return error;
  if (error instanceof Anthropic.APIUserAbortError) return new BrainError('aborted', 'Canceled');
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError)
    return new BrainError('bad_key', 'Anthropic rejected this API key.');
  if (error instanceof Anthropic.RateLimitError)
    return new BrainError(
      'rate_limited',
      'Anthropic is rate limiting this key. The world will pick up again shortly.'
    );
  if (error instanceof Anthropic.APIConnectionError)
    return new BrainError('network', 'Could not reach Anthropic.');
  if (error instanceof Anthropic.APIError)
    return error.status === 402 || /credit balance/i.test(error.message)
      ? new BrainError('no_credit', 'Your Anthropic account is out of credit.')
      : new BrainError('network', error.message);
  return new BrainError('bad_output', error instanceof Error ? error.message : String(error));
}

/** Validates a key, records which models it can use and picks the cheapest one. */
export async function connectClaude(key: string): Promise<BrainModel> {
  const trimmed = key.trim();
  if (!trimmed) throw new BrainError('no_key', 'Enter an API key.');
  const models: BrainModel[] = [];
  try {
    for await (const model of api(trimmed).models.list({ limit: 100 }))
      models.push({
        id: model.id,
        name: model.display_name,
        price: priceOf(model.id),
        supportsEffort:
          model.capabilities?.effort?.supported ?? /haiku-5|sonnet-5|opus-5|fable|mythos/.test(model.id)
      });
  } catch (error) {
    throw toProblem(error);
  }
  models.sort((a, b) => a.price.input + a.price.output - (b.price.input + b.price.output));
  const cheapest = models[0] ?? {
    id: DEFAULT_MODEL,
    name: 'Claude Haiku 5.5',
    price: priceOf(DEFAULT_MODEL),
    supportsEffort: true
  };

  secrets.set((s) => void (s.anthropicKey = trimmed));
  settings.set((s) => {
    s.availableModels = models;
    if (s.autoCheapest || !s.model || !models.some((m) => m.id === s.model?.id)) s.model = cheapest;
  });
  brainState.set((s) => void (s.problem = null));
  bus.emit('brain.online', { model: cheapest.id });
  return settings.get().model ?? cheapest;
}

/* ------------------------------------------------- queue & budget ------------------------------------------------ */

const WEIGHT: Record<Lane, number> = { live: 0, react: 1, ambient: 2 };
const MAX_PARALLEL = 5;
/** `react` and `ambient` leave a slot free so the player never waits behind the crowd. */
const LANE_LIMIT: Record<Lane, number> = { live: MAX_PARALLEL, react: 4, ambient: 2 };

interface Waiting {
  lane: Lane;
  run: () => void;
}
const queue: Waiting[] = [];
const running: Record<Lane, number> = { live: 0, react: 0, ambient: 0 };
let pausedUntil = 0;

const activeCount = (): number => running.live + running.react + running.ambient;

function pump(): void {
  if (Date.now() < pausedUntil) return void setTimeout(pump, pausedUntil - Date.now() + 50);
  queue.sort((a, b) => WEIGHT[a.lane] - WEIGHT[b.lane]);
  for (let i = 0; i < queue.length && activeCount() < MAX_PARALLEL;) {
    const next = queue[i];
    if (running[next.lane] >= LANE_LIMIT[next.lane]) {
      i++;
      continue;
    }
    queue.splice(i, 1);
    running[next.lane]++;
    next.run();
  }
  brainState.set((s) => {
    s.active = activeCount();
    s.queued = queue.length;
  });
}

/** Can a call of this kind be made right now? Check before starting optional work. */
export function brainAvailable(lane: Lane = 'react'): boolean {
  if (!secrets.get().anthropicKey) return false;
  const { dailyBudgetUsd } = settings.get();
  const share = lane === 'ambient' ? 0.7 : lane === 'react' ? 0.92 : 1;
  return spentToday() < dailyBudgetUsd * share;
}

function assertAvailable(lane: Lane): string {
  const { anthropicKey } = secrets.get();
  if (!anthropicKey)
    throw new BrainError('no_key', 'Add your Claude API key in Settings to bring people to life.');
  if (!brainAvailable(lane))
    throw new BrainError(
      'budget',
      "Today's Claude budget is used up. Raise it in Settings or wait until tomorrow."
    );
  return anthropicKey;
}

function record(task: string, model: BrainModel, used: TokenUsage): void {
  const usd = costUsd(model.price, used);
  usage.set((s) => {
    const key = dayKey(Date.now());
    const day = (s.days[key] ??= emptyDay());
    day.usd += usd;
    day.calls++;
    day.tokensIn +=
      used.input_tokens + (used.cache_creation_input_tokens ?? 0) + (used.cache_read_input_tokens ?? 0);
    day.tokensOut += used.output_tokens;
    const entry = (day.byTask[task] ??= { usd: 0, calls: 0 });
    entry.usd += usd;
    entry.calls++;
    s.totalUsd += usd;
    for (const old of Object.keys(s.days)) if (Date.parse(old) < Date.now() - 60 * DAY) delete s.days[old];
  });
}

async function enqueue<T>(
  request: Pick<BrainRequest, 'lane' | 'signal' | 'task'>,
  work: (key: string, model: BrainModel) => Promise<T>
): Promise<T> {
  assertAvailable(request.lane);
  await new Promise<void>((run, abort) => {
    queue.push({ lane: request.lane, run });
    request.signal?.addEventListener('abort', () => {
      const index = queue.findIndex((waiting) => waiting.run === run);
      if (index >= 0) {
        queue.splice(index, 1);
        abort(new BrainError('aborted', 'Canceled'));
      }
    });
    pump();
  });
  try {
    const key = assertAvailable(request.lane);
    const model = settings.get().model ?? {
      id: DEFAULT_MODEL,
      name: 'Claude Haiku 5.5',
      price: priceOf(DEFAULT_MODEL),
      supportsEffort: true
    };
    const result = await work(key, model);
    if (brainState.get().problem) {
      brainState.set((s) => void (s.problem = null));
      bus.emit('brain.online', { model: model.id });
    }
    return result;
  } catch (error) {
    const problem = toProblem(error);
    if (problem.problem === 'rate_limited') pausedUntil = Date.now() + MINUTE / 3;
    if (!['refused', 'bad_output', 'aborted'].includes(problem.problem)) {
      brainState.set(
        (s) => void (s.problem = { kind: problem.problem, message: problem.message, at: Date.now() })
      );
      bus.emit('brain.offline', { reason: problem.problem, message: problem.message });
    }
    throw problem;
  } finally {
    running[request.lane]--;
    pump();
  }
}

/* ----------------------------------------------------- calls ----------------------------------------------------- */

function base(
  request: BrainRequest,
  model: BrainModel
): Omit<Anthropic.MessageCreateParamsNonStreaming, 'messages'> & { messages: Anthropic.MessageParam[] } {
  const system: Anthropic.TextBlockParam[] = request.bareSystem
    ? [{ type: 'text', text: request.bareSystem, cache_control: { type: 'ephemeral' } }]
    : [
        { type: 'text', text: WORLD_RULES, cache_control: { type: 'ephemeral' } },
        { type: 'text', text: request.system, cache_control: { type: 'ephemeral' } }
      ];
  return {
    model: model.id,
    // Thinking counts towards max_tokens, so leave headroom above what the answer needs.
    max_tokens: request.maxTokens ?? 6000,
    system,
    messages: [...(request.history ?? []), { role: 'user', content: request.prompt }],
    ...(model.supportsEffort && { output_config: { effort: request.effort ?? 'low' } })
  };
}

const textOf = (message: Anthropic.Message): string =>
  message.content
    .filter((block): block is Anthropic.TextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('');

function check(message: Anthropic.Message): void {
  if (message.stop_reason === 'refusal') throw new BrainError('refused', 'Claude declined this one.');
}

/**
 * Structured answer. Describe ranges in `.describe()` and clamp yourself instead of using `.min()/.max()`; when an
 * answer must refer to something you listed, use `z.enum([...ids])` so it cannot invent one.
 */
async function json<S extends z.ZodType>(request: BrainRequest & { schema: S }): Promise<z.infer<S>> {
  return enqueue(request, async (key, model) => {
    const params = base(request, model);
    const format = zodOutputFormat(request.schema);
    for (let attempt = 0; ; attempt++) {
      const message = await api(key).messages.create(
        {
          ...params,
          max_tokens: params.max_tokens * (attempt + 1),
          output_config: { ...params.output_config, format }
        },
        { signal: request.signal }
      );
      record(request.task, model, message.usage);
      check(message);
      try {
        return request.schema.parse(JSON.parse(textOf(message))) as z.infer<S>;
      } catch (error) {
        // Cut off or malformed: one retry with twice the room.
        if (attempt)
          throw new BrainError(
            'bad_output',
            `${request.task}: ${error instanceof Error ? error.message : 'invalid answer'}`
          );
      }
    }
  });
}

/** Plain text, streamed when `onDelta` is given. */
async function text(request: BrainRequest & { onDelta?: (delta: string) => void }): Promise<string> {
  return enqueue(request, async (key, model) => {
    const stream = api(key).messages.stream(base(request, model), { signal: request.signal });
    if (request.onDelta) stream.on('text', request.onDelta);
    const message = await stream.finalMessage();
    record(request.task, model, message.usage);
    check(message);
    return textOf(message).trim();
  });
}

/**
 * Looks something up on the real web with Anthropic's search tool, then answers in prose with sources. Costs about a
 * cent per search: try the free mirrors first. Returns null when web search is switched off.
 */
async function research(
  request: BrainRequest & { maxSearches?: number; allowedDomains?: string[] }
): Promise<{ text: string; sources: { title: string; url: string }[] } | null> {
  if (!settings.get().allowWebSearch) return null;
  return enqueue(request, async (key, model) => {
    const params = base(request, model);
    const sources = new Map<string, string>();
    for (let turn = 0; ; turn++) {
      const message = await api(key).messages.create(
        {
          ...params,
          tools: [
            {
              type: 'web_search_20250305',
              name: 'web_search',
              max_uses: request.maxSearches ?? 2,
              ...(request.allowedDomains && { allowed_domains: request.allowedDomains })
            }
          ]
        },
        { signal: request.signal }
      );
      record(request.task, model, message.usage);
      check(message);
      for (const block of message.content)
        if (block.type === 'web_search_tool_result' && Array.isArray(block.content))
          for (const result of block.content) sources.set(result.url, result.title);
      if (message.stop_reason === 'pause_turn' && turn < 3) {
        params.messages.push({ role: 'assistant', content: message.content });
        continue;
      }
      return { text: textOf(message).trim(), sources: [...sources].map(([url, title]) => ({ url, title })) };
    }
  });
}

export const brain = { json, text, research };

import { clock, DAY, MINUTE, SECOND } from '@/kernel/clock';
import { bus } from '@/kernel/bus';
import { createSlice } from '@/kernel/slice';
import { secrets, settings } from '@/world/settings';
import { backgroundAsked, backgroundMay } from './background';
import { informed } from './knowledge';
import { costUsd, DEFAULT_MODEL, priceOf } from './models';
import { WORLD_RULES } from './rules';
import { mask } from '@/world/hands/doors';
import { fillIn, inWords, isAboutTheForm, jsonIn, shapeOf } from './format';
import { clean, recase, turnsOf } from './wire';
import type { Anthropic } from '@anthropic-ai/sdk';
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
  /** Room for the answer alone. What Claude thinks before it gets room of its own. */
  maxTokens?: number;
  signal?: AbortSignal;
  /** What Claude looks at before it reads the prompt. `label` names each one ('Picture 1') so the prompt can refer to it. */
  pictures?: Sight[];
  /** Earlier turns of a chat, oldest first; `prompt` is then the newest user turn. */
  history?: { role: 'user' | 'assistant'; content: string }[];
  /** Replaces WORLD_RULES + system entirely (used when Claude plays a chatbot product, which has its own persona). */
  bareSystem?: string;
  /** Words of somebody who is being listened to right now: no thinking before the first one, where the model allows that. */
  atOnce?: boolean;
  /** A bare model that answers from memory alone, as over an API: nothing newer is handed to it (`./knowledge`). */
  uninformed?: boolean;
}

/** A picture the way Claude takes it: base64 without the data: prefix. `src/world/pictures.ts` makes them. */
export interface Sight {
  label: string;
  mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
  data: string;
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

/** The meter of a real bill. It belongs to the player's Anthropic account, not to a world, so it stays out of backups. */
export const usage = createSlice('usage', () => ({ days: {} as Record<string, DayUsage>, totalUsd: 0 }), {
  secret: true
});
export const brainState = createSlice(
  'brainState',
  () => ({ active: 0, queued: 0, problem: null as { kind: BrainProblem; message: string; at: Ms } | null }),
  { persist: false }
);

export const spentToday = (): number => usage.get().days[dayKey(Date.now())]?.usd ?? 0;

const baseURL = process.env.NEXT_PUBLIC_CLAUDE_BASE_URL || undefined;

type Sdk = typeof import('./sdk');
let sdk: Sdk | undefined;
async function loadSdk(): Promise<Sdk> {
  try {
    return (sdk ??= await import('./sdk'));
  } catch {
    throw new BrainError('network', 'Could not reach Anthropic.');
  }
}

let client: { key: string; api: Anthropic } | undefined;
async function api(key: string): Promise<Anthropic> {
  const { Anthropic: Client } = await loadSdk();
  if (client?.key !== key)
    client = {
      key,
      // The key goes from this browser straight to Anthropic. It never touches our server.
      api: new Client({
        apiKey: key,
        baseURL,
        dangerouslyAllowBrowser: true,
        // What takes longer is up to the queue: it knows who is more urgent.
        maxRetries: 1
      })
    };
  return client.api;
}

/** The limit for the month, set by the account or by its tier. It looks like being too fast, but waiting does not help. */
const isCapped = (error: unknown): boolean =>
  error instanceof Error &&
  /usage limits?\b|usage threshold|spend(?:ing)? (?:limit|cap)/i.test(error.message);

const NOT_REACHED = 'Could not reach Anthropic.';
function toProblem(error: unknown): BrainError {
  if (error instanceof BrainError) return error;
  const kinds = sdk?.Anthropic;
  if (!kinds) return new BrainError('bad_output', error instanceof Error ? error.message : String(error));
  if (error instanceof kinds.APIUserAbortError) return new BrainError('aborted', 'Canceled');
  if (error instanceof kinds.AuthenticationError || error instanceof kinds.PermissionDeniedError)
    return new BrainError('bad_key', 'Anthropic rejected this API key.');
  if (isCapped(error))
    return new BrainError(
      'no_credit',
      'Your Anthropic account has reached its spending limit. Raise it in the Claude Console, or wait until it starts over.'
    );
  if (error instanceof kinds.RateLimitError)
    return new BrainError(
      'rate_limited',
      'Anthropic is rate limiting this key. The world will pick up again shortly.'
    );
  if (error instanceof kinds.APIConnectionError) return new BrainError('network', NOT_REACHED);
  if (error instanceof kinds.APIError) {
    if (error.status === 402 || /credit balance/i.test(error.message))
      return new BrainError('no_credit', 'Your Anthropic account is out of credit.');
    // The request itself is unacceptable: sending it again changes nothing. Limits of the account come as 400 too, but end.
    const hopeless =
      (error.status === 400 || error.status === 413) && !/organization|workspace/i.test(error.message);
    return new BrainError(hopeless ? 'refused' : 'network', error.message);
  }
  return new BrainError('bad_output', error instanceof Error ? error.message : String(error));
}

/** Validates a key, records which models it can use and picks the cheapest one. */
export async function connectClaude(key: string): Promise<BrainModel> {
  const trimmed = key.trim();
  if (!trimmed) throw new BrainError('no_key', 'Enter an API key.');
  const models: BrainModel[] = [];
  try {
    for await (const model of (await api(trimmed)).models.list({ limit: 100 }))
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
/** Even the smallest account may ask Haiku 4,000 questions a minute, so this is about the browser and the wallet. */
const MAX_PARALLEL = 12;
const AMBIENT_LIMIT = 3;
/** Always free, so the player never waits behind the crowd. */
const KEPT_FREE = 2;
/** What a question can run into that has nothing to do with the question: asked a little later it works. */
type Passing = 'busy' | 'too_fast';
/** How often it is then asked again. The background gives up its turn instead. */
const PATIENCE: Record<Lane, Record<Passing, number>> = {
  live: { busy: 1, too_fast: 3 },
  react: { busy: 3, too_fast: 6 },
  ambient: { busy: 0, too_fast: 0 }
};
/** How much of the daily budget each lane may use up. */
const SHARE: Record<Lane, number> = { live: 1, react: 0.92, ambient: 0.7 };

interface Running {
  lane: Lane;
  /** The most it can still cost. Money that is not booked yet, but as good as spent. */
  usd: number;
  /** Something worked on for a minute or more, like a drawing. */
  long: boolean;
}
interface Waiting extends Running {
  run: () => void;
}
const queue: Waiting[] = [];
const running = new Set<Running>();
let pausedUntil = 0;
/** Halved with every refusal for being too fast, and grows again while all goes well. */
let parallel = MAX_PARALLEL;
let inARow = 0;
/** After a refusal the background stays silent for a while, so that what the player waits for gets through. */
let ambientFrom = 0;

const limitOf = (lane: Lane): number => settings.get().dailyBudgetUsd * SHARE[lane];
const promised = (except?: Running): number =>
  [...running].reduce((sum, call) => sum + (call === except ? 0 : call.usd), 0);

function hasSlot({ lane, long }: Running): boolean {
  if (running.size >= parallel) return false;
  if (lane === 'live') return true;
  if (lane === 'ambient' && Date.now() < ambientFrom) return false;
  const crowd = [...running].filter((call) => call.lane !== 'live');
  if (crowd.length >= Math.max(1, parallel - KEPT_FREE)) return false;
  if (lane !== 'ambient') return true;
  // While days are being skipped everybody lives through them now, and the clock waits only so long for who still thinks.
  const [most, mostLong] = clock.speed() ? [AMBIENT_LIMIT, 1] : [parallel, 3];
  const background = crowd.filter((call) => call.lane === 'ambient');
  // One long job at a time, so that everybody else's life goes on next to it.
  return background.length < most && !(long && background.filter((call) => call.long).length >= mostLong);
}

/** The rest of the budget may already be promised to running calls. Whether it is really gone shows when they are done. */
const mustWait = (lane: Lane): boolean =>
  spentToday() < limitOf(lane) && spentToday() + promised() >= limitOf(lane);

function pump(): void {
  if (Date.now() < pausedUntil) return void setTimeout(pump, pausedUntil - Date.now() + 50);
  queue.sort((a, b) => WEIGHT[a.lane] - WEIGHT[b.lane]);
  for (let i = 0; i < queue.length && running.size < parallel;) {
    const next = queue[i];
    if (!hasSlot(next) || mustWait(next.lane)) {
      i++;
      continue;
    }
    queue.splice(i, 1);
    running.add(next);
    next.run();
  }
  brainState.set((s) => {
    s.active = running.size;
    s.queued = queue.length;
  });
}

/** Can a call of this kind be made right now? Check before starting optional work. */
export function brainAvailable(lane: Lane = 'react'): boolean {
  if (!secrets.get().anthropicKey) return false;
  if (lane === 'ambient' && !backgroundMay()) return false;
  return spentToday() < limitOf(lane);
}

const outOfBudget = (): BrainError =>
  new BrainError('budget', "Today's Claude budget is used up. Raise it in Settings or wait until tomorrow.");

function assertAvailable(lane: Lane): string {
  const { anthropicKey } = secrets.get();
  if (!anthropicKey)
    throw new BrainError('no_key', 'Add your Claude API key in Settings to bring people to life.');
  if (!brainAvailable(lane)) throw outOfBudget();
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

/** Translates an error and tells the rest of the app when it concerns more than this one call. */
function report(error: unknown): BrainError {
  const problem = toProblem(error);
  const { problem: kind, message } = problem;
  if (kind === 'budget') {
    // The background stopping early is how it should be. What is left of the budget shows by itself, see brainAvailable().
    if (!brainAvailable('live')) bus.emit('brain.offline', { reason: kind, message });
    return problem;
  }
  const declined = kind === 'refused' && error instanceof BrainError;
  if (declined || kind === 'bad_output' || kind === 'aborted' || kind === 'no_key') return problem;
  brainState.set((s) => void (s.problem = { kind, message, at: Date.now() }));
  bus.emit('brain.offline', { reason: kind, message });
  return problem;
}

/** Waits until it is this call's turn. */
const turn = ({ lane, effort = 'low', signal }: BrainRequest, usd: number): Promise<Running> =>
  new Promise((start, abort) => {
    if (signal?.aborted) return abort(new BrainError('aborted', 'Canceled'));
    const waiting: Waiting = { lane, usd, long: effort !== 'low', run: () => start(waiting) };
    queue.push(waiting);
    signal?.addEventListener('abort', () => {
      const index = queue.indexOf(waiting);
      if (index < 0) return;
      queue.splice(index, 1);
      abort(new BrainError('aborted', 'Canceled'));
    });
    pump();
  });

const currentModel = (): BrainModel =>
  settings.get().model ?? {
    id: DEFAULT_MODEL,
    name: 'Claude Haiku 5.5',
    price: priceOf(DEFAULT_MODEL),
    supportsEffort: true
  };

type Params = Omit<Anthropic.MessageCreateParamsNonStreaming, 'messages'> & {
  messages: Anthropic.MessageParam[];
};
type Send = (params: Params, onDelta?: (delta: string) => void) => Promise<Anthropic.Message>;

async function enqueue<T>(
  request: BrainRequest,
  work: (send: Send, params: Params) => Promise<T>
): Promise<T> {
  let call: Running | undefined;
  const leave = (): void => {
    if (!call) return;
    running.delete(call);
    call = undefined;
    pump();
  };
  const once = async (): Promise<T> => {
    assertAvailable(request.lane);
    const model = currentModel();
    const wanted = base(informed(request), model);
    const mine = (call = await turn(request, mostUsd(wanted, model)));
    const key = assertAvailable(request.lane);
    if (request.lane === 'ambient') backgroundAsked();
    let first = true;
    const send: Send = (params, onDelta) => {
      if (!first && spentToday() + promised(mine) >= limitOf(request.lane)) throw outOfBudget();
      first = false;
      mine.usd = mostUsd(params, model);
      return ask(key, model, params, { ...request, onDelta });
    };
    const result = await work(send, wanted);
    if (brainState.get().problem) {
      brainState.set((s) => void (s.problem = null));
      bus.emit('brain.online', { model: model.id });
    }
    speedUp();
    return result;
  };
  try {
    for (let tries = 0; ; tries++)
      try {
        return await once();
      } catch (error) {
        const trouble = passing(error);
        if (trouble) slowDown(trouble, tries, retryAfter(error));
        if (!trouble || tries >= PATIENCE[request.lane][trouble]) throw error;
        leave();
      }
  } catch (error) {
    throw report(error);
  } finally {
    leave();
  }
}

function passing(error: unknown): Passing | null {
  const kinds = sdk?.Anthropic;
  if (!kinds || error instanceof kinds.APIUserAbortError) return null;
  if (error instanceof kinds.RateLimitError) return isCapped(error) ? null : 'too_fast';
  if (error instanceof kinds.APIConnectionError) return 'busy';
  return error instanceof kinds.APIError && (error.status ?? 0) >= 500 ? 'busy' : null;
}

/** Seconds Anthropic asks to wait, if it says so. */
function retryAfter(error: unknown): number | undefined {
  const { headers } = error as { headers?: Headers };
  const seconds = Number(headers?.get?.('retry-after'));
  return seconds > 0 ? seconds : undefined;
}

function slowDown(trouble: Passing, tries: number, seconds = Math.min(60, 4 * 2 ** tries)): void {
  const now = Date.now();
  pausedUntil = Math.max(pausedUntil, now + Math.min(seconds, 90) * SECOND);
  if (trouble === 'busy') return;
  inARow = 0;
  parallel = Math.max(2, Math.floor(parallel / 2));
  ambientFrom = Math.max(ambientFrom, pausedUntil + MINUTE);
  setTimeout(pump, ambientFrom - now + 50);
}

function speedUp(): void {
  if (parallel === MAX_PARALLEL || ++inARow < 12) return;
  inARow = 0;
  parallel++;
}

/* ----------------------------------------------------- calls ----------------------------------------------------- */

/** Thinking counts towards max_tokens. Without room for it a short answer can come back empty. */
const THINKING_ROOM = { low: 1500, medium: 4000, high: 10_000 } as const;

function base(request: BrainRequest, model: BrainModel): Params {
  const effort = request.effort ?? 'low';
  const atOnce = !!request.atOnce && /haiku-5/.test(model.id);
  const system: Anthropic.TextBlockParam[] = request.bareSystem
    ? [{ type: 'text', text: request.bareSystem, cache_control: { type: 'ephemeral' } }]
    : [
        { type: 'text', text: WORLD_RULES, cache_control: { type: 'ephemeral' } },
        { type: 'text', text: request.system, cache_control: { type: 'ephemeral' } }
      ];
  return {
    model: model.id,
    max_tokens: (request.maxTokens ?? 6000) + (atOnce ? 0 : THINKING_ROOM[effort]),
    ...(atOnce && { thinking: { type: 'disabled' as const } }),
    system,
    messages: [...turnsOf(request.history), { role: 'user', content: newest(request) }],
    ...(model.supportsEffort && { output_config: { effort } })
  };
}

const newest = ({ prompt, pictures }: BrainRequest): Anthropic.MessageParam['content'] =>
  pictures?.length
    ? [
        ...pictures.flatMap(({ label, mediaType, data }): Anthropic.ContentBlockParam[] => [
          { type: 'text', text: `${label}:` },
          { type: 'image', source: { type: 'base64', media_type: mediaType, data } }
        ]),
        ...(prompt.trim() ? [{ type: 'text' as const, text: prompt }] : [])
      ]
    : prompt.trim() || '(says nothing)';

/** Tokens of the largest picture we send (1024 pixels a side). */
const PICTURE_TOKENS = 1500;
/** About how many tokens a request is, before Anthropic has counted them. */
function tokensIn({ system, messages }: Params): number {
  let pictures = 0;
  const text = JSON.stringify([system, messages], (key, value: unknown) =>
    key === 'data' ? void pictures++ : value
  );
  return Math.ceil(text.length / 4) + pictures * PICTURE_TOKENS;
}
const mostUsd = (params: Params, model: BrainModel): number =>
  costUsd(model.price, { input_tokens: tokensIn(params), output_tokens: params.max_tokens });

/** Retries included. Streaming answers begin at once, however long they get. */
const CONNECT_LIMIT = 90 * SECOND;
/** Slower than any model writes: whoever needs longer than this is stuck. */
const writingLimit = (maxTokens: number): Ms => MINUTE + Math.ceil(maxTokens / 30) * SECOND;
/** About what a model writes per second, for the bill of an answer nobody waited for. */
const TOKENS_PER_SECOND = 100;

/**
 * One request. Always streamed: a long answer would otherwise be silent for minutes, and connections do not survive that.
 * The SDK repeats what never arrived or was turned away, but nothing that Claude has started on, because that is billed.
 */
async function ask(
  key: string,
  model: BrainModel,
  params: Params,
  { task, signal, onDelta }: Pick<BrainRequest, 'task' | 'signal'> & { onDelta?: (delta: string) => void }
): Promise<Anthropic.Message> {
  if (signal?.aborted) throw new BrainError('aborted', 'Canceled');
  const patience = writingLimit(params.max_tokens);
  const { Anthropic: kinds } = await loadSdk();
  const stream = (await api(key)).messages.stream(clean(params, mask), {
    signal,
    timeout: CONNECT_LIMIT + patience
  });
  let startedAt: Ms | undefined;
  let gaveUp = false;
  const giveUp = (): void => {
    gaveUp = true;
    stream.abort();
  };
  let timer = setTimeout(giveUp, CONNECT_LIMIT);
  stream.on('connect', () => {
    startedAt = Date.now();
    clearTimeout(timer);
    timer = setTimeout(giveUp, patience);
  });
  if (onDelta) stream.on('text', onDelta);
  try {
    const message = await stream.finalMessage();
    record(task, model, message.usage);
    return message;
  } catch (error) {
    const canceled = error instanceof kinds.APIUserAbortError;
    if (startedAt !== undefined || canceled) {
      const counted = stream.currentMessage?.usage;
      const written = startedAt ? ((Date.now() - startedAt) / SECOND) * TOKENS_PER_SECOND : 0;
      record(task, model, {
        ...(counted ?? { input_tokens: tokensIn(params) }),
        output_tokens: Math.min(params.max_tokens, Math.max(counted?.output_tokens ?? 0, Math.ceil(written)))
      });
    }
    // The SDK has a limit of its own for a stream that has gone silent.
    if (gaveUp || error instanceof kinds.APIConnectionTimeoutError)
      throw new BrainError('network', startedAt ? 'Claude took too long to answer.' : NOT_REACHED);
    // The SDK passes a connection that breaks in the middle on as an error without a kind.
    if (startedAt !== undefined && !(error instanceof kinds.APIError))
      throw new BrainError('network', 'The connection to Anthropic was lost.');
    throw error;
  } finally {
    clearTimeout(timer);
  }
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
async function json<S extends z.ZodType>(
  request: BrainRequest & {
    schema: S;
    /** The answer as far as it is written, for `readSoFar` (`./partial`). Whoever listens along gets one attempt only. */
    onText?: (soFar: string) => void;
  }
): Promise<z.infer<S>> {
  return enqueue(request, async (send, params) => {
    const { zodOutputFormat } = await loadSdk();
    const { type, schema } = zodOutputFormat(request.schema);
    const shape = shapeOf(schema);
    let wrong = '';
    for (let attempt = 0; ; attempt++) {
      let soFar = '';
      const plain = unheld.has(shape);
      const wanted: Params = {
        ...params,
        max_tokens: params.max_tokens * (attempt + 1),
        ...(plain
          ? { messages: inWords(params.messages, schema, wrong) }
          : { output_config: { ...params.output_config, format: { type, schema } } })
      };
      let message: Anthropic.Message;
      try {
        message = await send(wanted, request.onText && ((delta) => request.onText?.((soFar += delta))));
      } catch (error) {
        // Working out a big form can take them minutes: a new one that nobody begins to answer is asked for in words too.
        const stuck = error instanceof BrainError && error.message === NOT_REACHED && !held.has(shape);
        if (plain || !(stuck || isAboutTheForm(error))) throw error;
        // Turned down before Claude began, so it was not billed and does not count as an attempt.
        unheld.add(shape);
        attempt--;
        continue;
      }
      check(message);
      if (message.stop_reason === 'schema_enforcement_failed') unheld.add(shape);
      else if (!plain) held.add(shape);
      try {
        return read(request.schema, jsonIn(textOf(message)));
      } catch (error) {
        wrong = error instanceof Error ? error.message : 'invalid answer';
        // Cut off or malformed: one retry with twice the room.
        if (attempt || (soFar && request.onText))
          throw new BrainError('bad_output', `${request.task}: ${wrong}`);
      }
    }
  });
}

/** Forms Anthropic holds Claude to, by how they are built, and those it does not: they are asked for in words. */
const held = new Set<string>();
const unheld = new Set<string>();

/** The answer, once small slips are put right. */
function read<S extends z.ZodType>(schema: S, answer: unknown): z.infer<S> {
  const first = schema.safeParse(answer);
  if (first.success) return first.data as z.infer<S>;
  const filled = fillIn(answer, first.error.issues);
  const second = filled ? schema.safeParse(answer) : first;
  if (second.success) return second.data as z.infer<S>;
  if (recase(answer, second.error.issues)) return schema.parse(answer) as z.infer<S>;
  throw second.error;
}

/** Plain text, streamed when `onDelta` is given. */
async function text(request: BrainRequest & { onDelta?: (delta: string) => void }): Promise<string> {
  return enqueue(request, async (send, params) => {
    const message = await send(params, request.onDelta);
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
  return enqueue(request, async (send, params) => {
    const sources = new Map<string, string>();
    for (let turn = 0; ; turn++) {
      const message = await send({
        ...params,
        tools: [
          {
            type: 'web_search_20250305',
            name: 'web_search',
            max_uses: request.maxSearches ?? 2,
            ...(request.allowedDomains && { allowed_domains: request.allowedDomains })
          }
        ]
      });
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

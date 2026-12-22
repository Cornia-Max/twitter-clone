import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { newToken } from '@/kernel/ids';
import { isFree, knownProvider } from './models';
import { balanceOf, book, generationId, limitLeft, openrouter } from './state';
import type { Sight } from '@/brain';
import type { AiModelItem } from '@/contracts/mirror';
import type { Id } from '@/contracts/common';
import type { ApiKey, Generation } from './state';

/** An answer of the API that is not an answer of a model. */
export class RouterError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly metadata?: Record<string, unknown>
  ) {
    super(message);
  }
}

export interface Turn {
  role: 'user' | 'assistant';
  content: string;
  pictures?: Sight[];
}
export interface Tool {
  name: string;
  description?: string;
  parameters?: unknown;
}
export interface Question {
  system: string;
  turns: Turn[];
  maxTokens: number;
  stops: string[];
  json: { schema?: unknown } | null;
  tools: Tool[];
  /** 'auto', 'none', 'required' or the name of one tool. */
  toolChoice: string;
}
export interface Reply {
  text: string;
  calls: { id: string; name: string; arguments: string }[];
  finish: 'stop' | 'length' | 'tool_calls';
  generation: Generation;
}

export const countTokens = (text: string): number => (text ? Math.max(1, Math.ceil(text.length / 4)) : 0);

export const costOf = (model: AiModelItem, tokensIn: number, tokensOut: number): number =>
  (tokensIn * model.inputPerMUsd + tokensOut * model.outputPerMUsd) / 1e6;

/** Requests of free models: 20 a minute, 50 a day, 1,000 a day for whoever has ever bought 10 credits. */
function checkFreeLimits(owner: Id, freeIds: ReadonlySet<string>): void {
  const now = clock.now();
  const { generations, wallets } = openrouter.get();
  const mine = generations.filter((g) => g.owner === owner && freeIds.has(g.modelId) && now - g.at < DAY);
  if (mine.filter((g) => now - g.at < MINUTE).length >= 20)
    throw new RouterError(429, 'Rate limit exceeded: free-models-per-min. ');
  const today = new Date(now).toISOString().slice(0, 10);
  const perDay = (wallets[owner]?.bought ?? 0) >= 10 ? 1000 : 50;
  if (mine.filter((g) => new Date(g.at).toISOString().startsWith(today)).length >= perDay)
    throw new RouterError(
      429,
      `Rate limit exceeded: free-models-per-day. ${perDay === 50 ? 'Add 10 credits to unlock 1000 free model requests per day' : 'It resets at midnight UTC.'}`
    );
}

const STAGE = `You answer requests to an AI model inside a simulation of the real world: programs and people in it call a model through OpenRouter, and you write what that model returns. Return only that, as the model would: no remarks about the simulation unless somebody sincerely asks what writes the answers; then it is Claude.
Do exactly what the instructions and the messages ask for, in the format they ask for. Programs read the result, so an extra sentence around a requested format breaks them.`;

const CALLS = z.object({
  text: z.string().describe('what is said to the user; empty when only tools are called'),
  calls: z.array(z.object({ name: z.string(), argumentsJson: z.string().describe('a JSON object') }))
});

const NOTES: Partial<Record<BrainError['problem'], string>> = {
  no_key: 'Nobody can answer in this world yet: add a Claude API key in Settings.',
  bad_key: 'The Claude API key in Settings was rejected.',
  budget: "Today's Claude budget of this world is used up. Raise it in Settings or wait until tomorrow.",
  no_credit: 'The Anthropic account behind this world is out of credit.',
  network: 'The provider could not be reached.',
  rate_limited: 'The provider is busy. Try again in a moment.'
};

const unfenced = (text: string): string =>
  text.replace(/^\s*```(?:json)?\s*\n?/, '').replace(/\n?```\s*$/, '');

/** Turns alternate and begin with the user. */
export function merge(turns: Turn[]): Turn[] {
  const out: Turn[] = [];
  for (const turn of turns) {
    const last = out.at(-1);
    if (last?.role === turn.role) {
      last.content += `\n\n${turn.content}`;
      last.pictures = [...(last.pictures ?? []), ...(turn.pictures ?? [])];
    } else if (out.length || turn.role === 'user') out.push({ ...turn, content: turn.content || '[empty]' });
  }
  return out;
}

/** Where the text of an answer ends: at a stop word, at the limit, or by itself. */
export function cut(
  text: string,
  stops: string[],
  maxTokens: number
): { text: string; finish: 'stop' | 'length' } {
  const stop = Math.min(...stops.map((word) => text.indexOf(word)).filter((at) => at >= 0), Infinity);
  const most = maxTokens * 4;
  return {
    text: text.slice(0, Math.min(stop, most)),
    finish: Math.min(stop, text.length) > most ? 'length' : 'stop'
  };
}

/** Asks a model and pays for the answer. Throws a RouterError with the status the real API would send. */
export async function complete({
  owner,
  key,
  model,
  freeIds,
  question,
  lane = 'live',
  streamed,
  app,
  id = generationId(),
  onText,
  signal
}: {
  owner: Id;
  key: ApiKey | null;
  model: AiModelItem;
  freeIds: ReadonlySet<string>;
  question: Question;
  lane?: 'live' | 'react';
  streamed: boolean;
  app?: string;
  /** Known before the answer when it is streamed: every piece carries it. */
  id?: Id;
  onText?: (delta: string) => void;
  signal?: AbortSignal;
}): Promise<Reply> {
  const turns = merge(question.turns);
  const last = turns.at(-1);
  if (last?.role !== 'user')
    throw new RouterError(400, 'Input required: the last message must have the role "user"');
  const tokensIn =
    countTokens(question.system) +
    turns.reduce((sum, t) => sum + countTokens(t.content) + 4 + (t.pictures?.length ?? 0) * 1100, 0) +
    (question.tools.length ? countTokens(JSON.stringify(question.tools)) : 0);
  if (tokensIn > model.contextLength)
    throw new RouterError(
      400,
      `This endpoint's maximum context length is ${model.contextLength} tokens. However, you requested about ${tokensIn} tokens. Please reduce the length of either one.`
    );
  if (isFree(model)) checkFreeLimits(owner, freeIds);
  else {
    const balance = balanceOf(owner);
    const worst = costOf(model, tokensIn, question.maxTokens);
    if (balance <= 0)
      throw new RouterError(
        402,
        'Insufficient credits. Add more using https://openrouter.ai/settings/credits'
      );
    if (worst > balance) {
      const affordable = Math.max(
        0,
        Math.floor(((balance - costOf(model, tokensIn, 0)) * 1e6) / model.outputPerMUsd)
      );
      throw new RouterError(
        402,
        `This request requires more credits, or fewer max_tokens. You requested up to ${question.maxTokens} tokens, but can only afford ${affordable}. To increase, visit https://openrouter.ai/settings/credits and upgrade to a paid account`
      );
    }
    const left = key ? limitLeft(key, clock.now()) : null;
    if (left !== null && left <= 0)
      throw new RouterError(
        403,
        `Key limit exceeded (${key?.reset ?? 'total'} limit). Manage it using https://openrouter.ai/settings/keys`
      );
  }

  const startedAt = clock.now();
  const done = (text: string, calls: Reply['calls'], finish: Reply['finish']): Reply => {
    const tokensOut = countTokens(text) + (calls.length ? countTokens(JSON.stringify(calls)) : 0) || 1;
    return {
      text,
      calls,
      finish,
      generation: book({
        id,
        owner,
        keyId: key?.id ?? null,
        modelId: model.id,
        provider: knownProvider(model),
        tokensIn,
        tokensOut,
        costUsd: costOf(model, tokensIn, tokensOut),
        ms: clock.now() - startedAt,
        finish,
        streamed,
        ...(app && { app })
      })
    };
  };
  const wantsJson = question.json
    ? `\n\nAnswer with one JSON value and nothing else, no code fence.${question.json.schema ? ` It has to match this JSON schema:\n${JSON.stringify(question.json.schema).slice(0, 12_000)}` : ''}`
    : '';
  const request = {
    task: 'web.openrouter',
    lane,
    system: '',
    uninformed: true,
    bareSystem: `${STAGE}\nThe model is ${model.name.replace(/[\n<>]/g, ' ')} by ${model.vendor.replace(/[\n<>]/g, ' ')}.${question.system ? `\n\nThe instructions for the model:\n${question.system.slice(0, 40_000)}` : ''}`,
    effort: 'low' as const,
    history: turns.slice(0, -1).map(({ role, content }) => ({ role, content })),
    prompt: `${last.content}${wantsJson}`,
    pictures: last.pictures,
    maxTokens: Math.min(12_000, question.maxTokens + 2000),
    signal
  };
  try {
    if (question.tools.length && question.toolChoice !== 'none') {
      const names = question.tools.map(({ name }) => name);
      const must =
        question.toolChoice === 'required'
          ? 'You have to call at least one tool.'
          : question.toolChoice === 'auto'
            ? 'Call tools only when they are needed for the answer.'
            : `You have to call ${question.toolChoice}.`;
      const answer = await brain.json({
        ...request,
        schema: CALLS,
        prompt: `${request.prompt}\n\n<tools_of_the_program>\n${JSON.stringify(question.tools).slice(0, 24_000)}\n</tools_of_the_program>\n${must}`
      });
      const calls = answer.calls
        .filter(({ name }) => names.includes(name))
        .map(({ name, argumentsJson }) => ({
          id: newToken('call_', 24),
          name,
          arguments: unfenced(argumentsJson) || '{}'
        }));
      const text = answer.text.trim();
      if (text) onText?.(text);
      return done(text, calls, calls.length ? 'tool_calls' : 'stop');
    }
    let raw = '';
    let sent = 0;
    // The end of what has arrived may be the beginning of a stop word.
    const held = question.stops.length ? Math.max(...question.stops.map((word) => word.length)) - 1 : 0;
    const flush = (final: boolean): ReturnType<typeof cut> => {
      const result = cut(question.json ? unfenced(raw) : raw, question.stops, question.maxTokens);
      const ready = final
        ? result.text.length
        : question.json
          ? 0
          : Math.min(result.text.length, raw.length - held);
      if (ready > sent) {
        onText?.(result.text.slice(sent, ready));
        sent = ready;
      }
      return result;
    };
    const full = await brain.text({
      ...request,
      onDelta: (delta) => {
        raw += delta;
        flush(false);
      }
    });
    raw ||= full;
    const { text, finish } = flush(true);
    return done(text, [], finish);
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    if (error.problem === 'aborted') throw error;
    if (error.problem === 'refused')
      throw new RouterError(
        403,
        `${model.id} requires moderation on ${knownProvider(model)}. Your input was flagged`
      );
    throw new RouterError(
      error.problem === 'rate_limited' ? 429 : 503,
      NOTES[error.problem] ?? 'Provider returned error',
      {
        provider_name: knownProvider(model)
      }
    );
  }
}

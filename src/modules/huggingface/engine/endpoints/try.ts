import { clock } from '@/kernel/clock';
import { askChat, askCompletion, askInputs } from './ask';
import { ModelError } from './runner';
import { costOf, NO_CREDITS, priceOf } from './router';
import { answerEndpoint } from './serve';
import { countTokens } from './play';
import { canAsk, spend } from './wallet';
import { urlOf } from './life';
import type { Answerer } from './kinds';
import type { Doing, Turn, Written } from './play';
import type { Endpoint } from './state';

/** What a playground can do with a model, wherever it runs. */
export interface Bench {
  chat: (turns: Turn[], doing: Omit<Doing, 'lane'>) => Promise<Written>;
  complete: (prompt: string, doing: Omit<Doing, 'lane'>) => Promise<Written>;
  inputs: (body: Record<string, unknown>, doing: Omit<Doing, 'lane'>) => Promise<unknown>;
}

const LIMIT = 1024;

/** The box on a model's page: like a program that asks the router with the player's token, and paid for the same way. */
export function benchOf(model: Answerer, username: string, provider?: string): Bench {
  const paid = async <T>(ask: () => Promise<T>, size: (value: T) => [number, number]): Promise<T> => {
    const price = await priceOf(model, provider);
    if (!('free' in price) && !canAsk(username)) throw new ModelError(402, NO_CREDITS);
    const at = clock.now();
    const value = await ask();
    const micro = costOf(price, ...size(value), clock.now() - at);
    if (micro) spend(username, micro, { ref: `model:${model.id}`, label: model.id, units: 1 }, clock.now());
    return value;
  };
  const tokens = ({ tokensIn, tokensOut }: Written): [number, number] => [tokensIn, tokensOut];
  return {
    chat: (turns, doing) =>
      paid(
        () =>
          askChat(
            { model },
            { system: '', turns, maxTokens: LIMIT, stops: [], json: null },
            {},
            { ...doing, lane: 'live' }
          ),
        tokens
      ),
    complete: (prompt, doing) =>
      paid(
        () => askCompletion({ model }, prompt, { maxTokens: 60, stops: [] }, {}, { ...doing, lane: 'live' }),
        tokens
      ),
    inputs: (body, doing) =>
      paid(
        () => askInputs({ model }, body, { ...doing, lane: 'live' }),
        (value) => [countTokens(JSON.stringify(body)), countTokens(JSON.stringify(value))]
      )
  };
}

/** The playground of an endpoint sends real requests to its address: they stand in its log like any other. */
export function benchAt(endpoint: Endpoint): Bench {
  const post = async (path: string, body: unknown): Promise<Awaited<ReturnType<typeof answerEndpoint>>> => {
    const response = await answerEndpoint(
      {
        url: urlOf(endpoint) + path,
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        origin: 'app'
      },
      true
    );
    if (response.status >= 400) {
      const { error } = JSON.parse(response.body) as { error: string };
      throw new ModelError(response.status, error);
    }
    return response;
  };
  const stream = async (
    path: string,
    body: object,
    { onText, signal }: Omit<Doing, 'lane'>
  ): Promise<Written> => {
    const response = await post(path, { ...body, stream: true, stream_options: { include_usage: true } });
    const done: Written = { text: '', finish: 'stop', tokensIn: 0, tokensOut: 0 };
    for await (const part of response.stream ?? [])
      for (const line of part.split('\n')) {
        if (signal?.aborted) return done;
        if (!line.startsWith('data: {')) continue;
        const { choices, usage, error } = JSON.parse(line.slice(6)) as {
          choices?: { delta?: { content?: string }; text?: string; finish_reason?: 'stop' | 'length' }[];
          usage?: { prompt_tokens: number; completion_tokens: number };
          error?: { message: string };
        };
        if (error) throw new ModelError(500, error.message);
        const text = choices?.[0]?.delta?.content ?? choices?.[0]?.text ?? '';
        if (text) {
          done.text += text;
          onText?.(text);
        }
        done.finish = choices?.[0]?.finish_reason ?? done.finish;
        if (usage) Object.assign(done, { tokensIn: usage.prompt_tokens, tokensOut: usage.completion_tokens });
      }
    return done;
  };
  return {
    chat: (messages, doing) =>
      stream('/v1/chat/completions', { model: endpoint.repository, messages, max_tokens: LIMIT }, doing),
    complete: (prompt, doing) =>
      stream('/v1/completions', { model: endpoint.repository, prompt, max_tokens: 60 }, doing),
    inputs: async (body) => JSON.parse((await post('/', body)).body) as unknown
  };
}

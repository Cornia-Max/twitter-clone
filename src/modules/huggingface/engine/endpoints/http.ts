import { clock } from '@/kernel/clock';
import { newToken } from '@/kernel/ids';
import { askChat, askCompletion, askInputs } from './ask';
import { ModelError } from './runner';
import type { SimRequest, SimResponse } from '@/contracts/web';
import type { Options, Target } from './ask';
import type { Doing, Question, Turn, Written } from './play';

/** What a model server speaks: the chat and completion API everybody knows, and the `{"inputs": …}` form of the Hub. */

export const reply = (status: number, body: unknown, headers: Record<string, string> = {}): SimResponse => ({
  status,
  headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*', ...headers },
  body: JSON.stringify(body)
});
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
export const headerOf = ({ headers }: Pick<SimRequest, 'headers'>, name: string): string | undefined =>
  Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1];
export const bearer = (request: SimRequest): string =>
  /^Bearer\s+(\S+)/i.exec(headerOf(request, 'authorization') ?? '')?.[1] ?? '';

export const preflight = (): SimResponse => ({
  status: 204,
  headers: {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type'
  },
  body: ''
});

export function bodyOf(request: SimRequest): Record<string, unknown> | null {
  try {
    const raw =
      request.encoding === 'base64'
        ? new TextDecoder().decode(Uint8Array.from(atob(request.body ?? ''), (one) => one.charCodeAt(0)))
        : (request.body ?? '');
    const value: unknown = JSON.parse(raw);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

/** Who called, as far as the request tells. */
export function callerOf(request: SimRequest): string {
  const agent = headerOf(request, 'user-agent') ?? '';
  if (/^curl/i.test(agent)) return 'curl';
  if (/OpenAI\/Python/i.test(agent)) return 'openai (Python)';
  if (/hf_hub|huggingface_hub/i.test(agent)) return 'huggingface_hub (Python)';
  if (/python|httpx|aiohttp|requests/i.test(agent)) return 'Python';
  if (/node|undici|axios/i.test(agent)) return 'Node.js';
  const from = {
    site: 'a website',
    visitor: 'a visitor of a website',
    function: 'a server function',
    python: 'Python',
    terminal: 'a terminal',
    app: 'this page'
  };
  return from[request.origin];
}

const invalid = (message: string): never => {
  throw new ModelError(422, message);
};
const wordsOf = (content: unknown, at: string): string => {
  if (typeof content === 'string') return content;
  if (content === null || content === undefined) return '';
  if (!Array.isArray(content)) return invalid(`Input validation error: \`${at}\` has to be a text.`);
  return content
    .map((part: unknown) =>
      isRecord(part) && typeof part.text === 'string'
        ? part.text
        : invalid(`Input validation error: \`${at}\`: only text can be read here, no pictures or sound.`)
    )
    .join('\n');
};
const stopsOf = (stop: unknown): string[] =>
  (Array.isArray(stop) ? stop : stop ? [stop] : []).map(String).filter(Boolean).slice(0, 4);
const limitOf = (body: Record<string, unknown>, usual: number): number => {
  const most = Number(body.max_completion_tokens ?? body.max_tokens ?? usual);
  return most >= 1
    ? Math.min(32_000, Math.floor(most))
    : invalid('Input validation error: `max_tokens` must be at least 1.');
};
const optionsOf = (body: Record<string, unknown>): Options => ({
  temperature: typeof body.temperature === 'number' ? body.temperature : undefined,
  topP: typeof body.top_p === 'number' ? body.top_p : undefined,
  seed: typeof body.seed === 'number' ? body.seed : undefined
});

export function readChat(body: Record<string, unknown>): Question {
  const { messages, response_format: format } = body;
  if (!Array.isArray(messages) || !messages.length)
    return invalid('Input validation error: `messages` is missing or empty.');
  const system: string[] = [];
  const turns: Turn[] = [];
  messages.forEach((entry: unknown, i) => {
    if (!isRecord(entry)) return invalid(`Input validation error: \`messages[${i}]\` has to be an object.`);
    const said = wordsOf(entry.content, `messages[${i}].content`);
    if (entry.role === 'system' || entry.role === 'developer') system.push(said);
    else if (entry.role === 'user' || entry.role === 'assistant')
      turns.push({ role: entry.role, content: said });
    else if (entry.role === 'tool') turns.push({ role: 'user', content: `[result of a tool: ${said}]` });
    else
      invalid(
        `Input validation error: \`messages[${i}].role\`: unknown variant \`${String(entry.role)}\`, expected one of \`system\`, \`user\`, \`assistant\`, \`tool\`.`
      );
  });
  if (Array.isArray(body.tools) && body.tools.length && body.tool_choice !== 'none')
    invalid('Tools are not supported by this server. Leave out `tools`.');
  return {
    system: system.join('\n\n'),
    turns,
    maxTokens: limitOf(body, 2048),
    stops: stopsOf(body.stop),
    json:
      isRecord(format) && format.type === 'json_schema'
        ? { schema: isRecord(format.json_schema) ? format.json_schema.schema : format.value }
        : isRecord(format) && (format.type === 'json_object' || format.type === 'json')
          ? { schema: format.value }
          : null
  };
}

function pipe(): { push: (part: string) => void; end: () => void; stream: AsyncIterable<string> } {
  const waiting: string[] = [];
  let over = false;
  let woken: (() => void) | undefined;
  return {
    push: (part) => {
      waiting.push(part);
      woken?.();
    },
    end: () => {
      over = true;
      woken?.();
    },
    stream: {
      async *[Symbol.asyncIterator]() {
        for (;;) {
          while (waiting.length) yield waiting.shift() as string;
          if (over) return;
          await new Promise<void>((resolve) => (woken = resolve));
        }
      }
    }
  };
}

const KINDS: Record<number, string> = {
  400: 'invalid_request_error',
  402: 'payment_required',
  404: 'not_found_error',
  422: 'validation',
  429: 'overloaded',
  500: 'generation'
};
export const failure = (error: unknown): SimResponse => {
  const status = error instanceof ModelError ? error.status : 500;
  const message = error instanceof Error ? error.message : String(error);
  return reply(status, { error: message, error_type: KINDS[status] ?? 'unavailable' });
};

export interface Finished {
  status: number;
  written?: Written;
  error?: string;
}

/** Answers one request to a model server. `done` hears how it ended, also when the answer came in pieces. */
export async function serveModel(
  request: SimRequest,
  path: string,
  target: Target,
  /** The name it is called by in answers. */
  name: string,
  lane: Doing['lane'],
  done: (end: Finished) => void
): Promise<SimResponse> {
  const fail = (error: unknown): SimResponse => {
    const response = failure(error);
    done({ status: response.status, error: error instanceof Error ? error.message : undefined });
    return response;
  };
  const plain = (status: number, body: unknown): SimResponse => {
    done({ status });
    return reply(status, body);
  };
  const created = Math.floor(clock.now() / 1000);
  if (request.method === 'GET' || request.method === 'HEAD') {
    if (path === '/health' || path === '/ping' || path === '/') return plain(200, { status: 'ok' });
    if (path === '/v1/models')
      return plain(200, {
        object: 'list',
        data: [{ id: name, object: 'model', created, owned_by: name.split('/')[0] }]
      });
    return plain(404, { error: 'Not Found' });
  }
  if (request.method !== 'POST') return plain(405, { error: 'Method Not Allowed' });
  const body = bodyOf(request);
  if (!body) return fail(new ModelError(422, 'Failed to parse the request body as JSON.'));
  const kind = path === '/v1/chat/completions' ? 'chat' : path === '/v1/completions' ? 'completion' : null;
  try {
    if (!kind) {
      if (path !== '/' && path !== '/predict' && path !== '/generate')
        return plain(404, { error: 'Not Found' });
      if (body.inputs === undefined && !target.model.handler)
        return invalid('Failed to deserialize the JSON body into the target type: missing field `inputs`');
      const value = await askInputs(target, body, { lane });
      done({ status: 200 });
      return reply(200, value);
    }
    const question = kind === 'chat' ? readChat(body) : null;
    const prompt = Array.isArray(body.prompt) ? body.prompt[0] : body.prompt;
    if (!question && typeof prompt !== 'string')
      return invalid('Input validation error: `prompt` is missing.');
    if (question && !target.model.chat && target.model.kind === 'played')
      return invalid(`${target.model.id} is a base model without a chat template. Use /v1/completions.`);
    const limits = question ?? { maxTokens: limitOf(body, 128), stops: stopsOf(body.stop) };
    const answer = (onText?: (delta: string) => void): Promise<Written> =>
      question
        ? askChat(target, question, optionsOf(body), { lane, onText })
        : askCompletion(target, String(prompt), limits, optionsOf(body), { lane, onText });
    const id = `${kind === 'chat' ? 'chatcmpl' : 'cmpl'}-${newToken('', 29)}`;
    const head = {
      id,
      created,
      model: name,
      system_fingerprint: target.model.kind === 'played' ? 'played-by-claude' : 'on-device'
    };
    const usageOf = ({ tokensIn, tokensOut }: Written): Record<string, number> => ({
      prompt_tokens: tokensIn,
      completion_tokens: tokensOut,
      total_tokens: tokensIn + tokensOut
    });
    if (!body.stream) {
      const written = await answer();
      done({ status: 200, written });
      return reply(200, {
        ...head,
        object: kind === 'chat' ? 'chat.completion' : 'text_completion',
        choices: [
          {
            index: 0,
            ...(kind === 'chat'
              ? { message: { role: 'assistant', content: written.text } }
              : { text: written.text }),
            logprobs: null,
            finish_reason: written.finish
          }
        ],
        usage: usageOf(written)
      });
    }
    const out = pipe();
    const send = (value: unknown): void => out.push(`data: ${JSON.stringify(value)}\n\n`);
    const chunk = (text: string, finish: string | null = null): unknown => ({
      ...head,
      object: kind === 'chat' ? 'chat.completion.chunk' : 'text_completion',
      choices: [
        {
          index: 0,
          ...(kind === 'chat' ? { delta: finish ? {} : { role: 'assistant', content: text } } : { text }),
          logprobs: null,
          finish_reason: finish
        }
      ]
    });
    // What is wrong with the request is said with a status, before the first word.
    let begun = false;
    const first = new Promise<void>((resolve, reject) => {
      answer((delta) => {
        begun = true;
        resolve();
        send(chunk(delta));
      })
        .then((written) => {
          send(chunk('', written.finish));
          if (isRecord(body.stream_options) && body.stream_options.include_usage)
            send({ ...head, object: 'chat.completion.chunk', choices: [], usage: usageOf(written) });
          out.push('data: [DONE]\n\n');
          done({ status: 200, written });
          resolve();
        })
        .catch((error: unknown) => {
          if (!begun) return reject(error instanceof Error ? error : new Error(String(error)));
          send({ error: { message: error instanceof Error ? error.message : String(error) } });
          done({ status: 200, error: 'The answer broke off.' });
          resolve();
        })
        .finally(out.end);
    });
    await first;
    return {
      status: 200,
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache',
        'access-control-allow-origin': '*'
      },
      body: '',
      stream: out.stream
    };
  } catch (error) {
    return fail(error);
  }
}

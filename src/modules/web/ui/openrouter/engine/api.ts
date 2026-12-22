import { mirror } from '@/mirror';
import { clock } from '@/kernel/clock';
import { restrictionOf } from '@/world/accounts';
import { complete, RouterError } from './complete';
import { endpointsOf, findModel, isFree } from './models';
import { exact, generationId, hashKey, limitLeft, openrouter, SERVICE } from './state';
import type { Sight } from '@/brain';
import type { AiModelItem } from '@/contracts/mirror';
import type { SimRequest, SimResponse } from '@/contracts/web';
import type { Question, Reply, Turn } from './complete';
import type { ApiKey, Generation } from './state';

type Json = Record<string, unknown>;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'Authorization, Content-Type, HTTP-Referer, X-Title',
  'access-control-allow-methods': 'GET, POST, OPTIONS'
};
const answer = (status: number, body: unknown): SimResponse => ({
  status,
  headers: { ...CORS, 'content-type': 'application/json', server: 'cloudflare' },
  body: JSON.stringify(body)
});
const problem = (error: RouterError): SimResponse =>
  answer(error.code, {
    error: { message: error.message, code: error.code, ...(error.metadata && { metadata: error.metadata }) }
  });

const isObject = (value: unknown): value is Json =>
  !!value && typeof value === 'object' && !Array.isArray(value);

async function keyOf(headers: SimRequest['headers']): Promise<ApiKey> {
  const header = Object.entries(headers).find(([name]) => name.toLowerCase() === 'authorization')?.[1] ?? '';
  const secret = /^Bearer\s+(\S+)$/i.exec(header.trim())?.[1];
  if (!secret) throw new RouterError(401, 'No cookie auth credentials found');
  const hash = await hashKey(secret);
  const key = Object.values(openrouter.get().keys).find((k) => k.hash === hash);
  if (!key) throw new RouterError(401, 'User not found.');
  if (key.disabled) throw new RouterError(401, 'This API key is disabled.');
  const restriction = restrictionOf(SERVICE);
  if (restriction && restriction.kind !== 'limited') throw new RouterError(403, 'This account is suspended.');
  return key;
}

const PICTURE = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/;

/** One message as OpenAI's libraries send it: a text, or a list of parts. */
function contentOf(content: unknown, at: number): { text: string; pictures: Sight[] } {
  if (content === null || content === undefined) return { text: '', pictures: [] };
  if (typeof content === 'string') return { text: content, pictures: [] };
  if (!Array.isArray(content)) throw new RouterError(400, `messages.${at}.content: Expected string or array`);
  const pictures: Sight[] = [];
  const text = content
    .map((part: unknown) => {
      if (!isObject(part)) throw new RouterError(400, `messages.${at}.content: Expected object`);
      if (part.type === 'text' || part.type === 'input_text') return String(part.text ?? '');
      if (part.type === 'image_url') {
        const url = isObject(part.image_url)
          ? String(part.image_url.url ?? '')
          : String(part.image_url ?? '');
        const match = PICTURE.exec(url);
        if (!match)
          throw new RouterError(400, 'Images have to be sent as base64 data URLs (JPEG, PNG, WebP or GIF).');
        pictures.push({
          label: `Picture ${pictures.length + 1}`,
          mediaType: match[1] as Sight['mediaType'],
          data: match[2].replace(/\s/g, '')
        });
        return '';
      }
      throw new RouterError(400, `messages.${at}.content: part type "${String(part.type)}" is not supported`);
    })
    .filter(Boolean)
    .join('\n');
  return { text, pictures };
}

export function readQuestion(body: Json): Question {
  const { messages } = body;
  if (!Array.isArray(messages) || !messages.length)
    throw new RouterError(400, 'Input required: specify "prompt" or "messages"');
  const system: string[] = [];
  const turns: Turn[] = [];
  messages.forEach((message: unknown, at) => {
    if (!isObject(message)) throw new RouterError(400, `messages.${at}: Expected object`);
    const { text, pictures } = contentOf(message.content, at);
    switch (message.role) {
      case 'system':
      case 'developer':
        system.push(text);
        break;
      case 'user':
        turns.push({ role: 'user', content: text, pictures });
        break;
      case 'assistant':
        turns.push({
          role: 'assistant',
          content: [
            text,
            Array.isArray(message.tool_calls) && `[called tools: ${JSON.stringify(message.tool_calls)}]`
          ]
            .filter(Boolean)
            .join('\n')
        });
        break;
      case 'tool':
        turns.push({
          role: 'user',
          content: `<tool_result id="${String(message.tool_call_id ?? '')}">\n${text}\n</tool_result>`
        });
        break;
      default:
        throw new RouterError(400, `messages.${at}.role: Invalid role "${String(message.role)}"`);
    }
  });
  const limit = body.max_completion_tokens ?? body.max_tokens;
  if (limit !== undefined && limit !== null && !(typeof limit === 'number' && limit >= 1))
    throw new RouterError(400, 'max_tokens: Number must be greater than or equal to 1');
  const format = isObject(body.response_format) ? body.response_format : null;
  const schema = format && isObject(format.json_schema) ? format.json_schema.schema : undefined;
  const choice = body.tool_choice;
  return {
    system: system.join('\n\n'),
    turns,
    maxTokens: Math.min(4000, Math.round(Number(limit ?? 1500))),
    stops: (Array.isArray(body.stop) ? body.stop : [body.stop])
      .filter((s): s is string => typeof s === 'string' && !!s)
      .slice(0, 4),
    json: format && format.type !== 'text' ? { schema } : null,
    tools: (Array.isArray(body.tools) ? body.tools : []).flatMap((tool: unknown) =>
      isObject(tool) && isObject(tool.function) && typeof tool.function.name === 'string'
        ? [
            {
              name: tool.function.name,
              description:
                typeof tool.function.description === 'string' ? tool.function.description : undefined,
              parameters: tool.function.parameters
            }
          ]
        : []
    ),
    toolChoice:
      typeof choice === 'string'
        ? choice
        : isObject(choice) && isObject(choice.function)
          ? String(choice.function.name)
          : 'auto'
  };
}

/** Turns callbacks into something that can be read piece by piece. */
function pipe(): { push: (part: string) => void; end: () => void; stream: AsyncIterable<string> } {
  const waiting: string[] = [];
  let over = false;
  let wake: (() => void) | undefined;
  return {
    push(part) {
      waiting.push(part);
      wake?.();
    },
    end() {
      over = true;
      wake?.();
    },
    stream: {
      async *[Symbol.asyncIterator]() {
        for (;;) {
          while (waiting.length) yield waiting.shift() as string;
          if (over) return;
          await new Promise<void>((resolve) => (wake = resolve));
        }
      }
    }
  };
}

const usageOf = (g: Generation): Json => ({
  prompt_tokens: g.tokensIn,
  completion_tokens: g.tokensOut,
  total_tokens: g.tokensIn + g.tokensOut,
  cost: g.costUsd,
  is_byok: false
});
const toolCalls = (calls: Reply['calls'], indexed: boolean): Json[] =>
  calls.map((call, index) => ({
    ...(indexed && { index }),
    id: call.id,
    type: 'function',
    function: { name: call.name, arguments: call.arguments }
  }));

/** The app a request says it is from. */
function appOf(headers: SimRequest['headers']): string | undefined {
  const said = (wanted: RegExp): string | undefined =>
    Object.entries(headers)
      .find(([name]) => wanted.test(name))?.[1]
      .trim()
      .slice(0, 60);
  return (
    said(/^x-(openrouter-)?title$/i) ||
    said(/^(http-)?referer$/i)?.replace(/^https?:\/\/|\/$/g, '') ||
    undefined
  );
}

async function chat(request: SimRequest, plain: boolean): Promise<SimResponse> {
  const key = await keyOf(request.headers);
  let body: unknown;
  try {
    body = JSON.parse(request.body ?? '');
  } catch {
    throw new RouterError(400, 'Invalid JSON in request body');
  }
  if (!isObject(body)) throw new RouterError(400, 'Invalid input: expected object');
  if (plain && typeof body.prompt === 'string') body.messages = [{ role: 'user', content: body.prompt }];
  const question = readQuestion(body);
  const catalogue = await mirror.aiModels();
  if (!catalogue.length) throw new RouterError(503, 'The model catalogue cannot be reached right now.');
  const wanted = [body.model, ...(Array.isArray(body.models) ? body.models : [])].filter(
    (m): m is string => typeof m === 'string'
  );
  const model = (wanted.length ? wanted : ['openrouter/auto'])
    .map((id) => findModel(catalogue, id))
    .find(Boolean);
  if (!model) throw new RouterError(400, `${wanted[0]} is not a valid model ID`);
  if (question.turns.some((t) => t.pictures?.length) && !model.modalities.includes('image'))
    throw new RouterError(404, 'No endpoints found that support image input');
  const freeIds = new Set(catalogue.filter(isFree).map(({ id }) => id));
  const lane = request.origin === 'visitor' ? 'react' : 'live';
  const created = Math.floor(clock.now() / 1000);
  const object = plain ? 'text_completion' : 'chat.completion';

  if (body.stream !== true) {
    const reply = await complete({
      owner: key.owner,
      key,
      model,
      freeIds,
      question,
      lane,
      app: appOf(request.headers),
      streamed: false
    });
    const { generation: g, text, calls, finish } = reply;
    return answer(200, {
      id: g.id,
      provider: g.provider,
      model: model.id,
      object,
      created,
      choices: [
        {
          logprobs: null,
          finish_reason: finish,
          native_finish_reason: finish,
          index: 0,
          ...(plain
            ? { text }
            : {
                message: {
                  role: 'assistant',
                  content: text || (calls.length ? null : ''),
                  refusal: null,
                  reasoning: null,
                  ...(calls.length && { tool_calls: toolCalls(calls, false) })
                }
              })
        }
      ],
      usage: usageOf(g)
    });
  }

  const { push, end, stream } = pipe();
  const id = generationId();
  const chunk = (choice: Json, more: Json = {}): void =>
    push(
      `data: ${JSON.stringify({ id, model: model.id, object: plain ? object : `${object}.chunk`, created, choices: [{ index: 0, finish_reason: null, native_finish_reason: null, logprobs: null, ...choice }], ...more })}\n\n`
    );
  const response: SimResponse = {
    status: 200,
    headers: {
      ...CORS,
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      server: 'cloudflare'
    },
    body: '',
    stream
  };
  let whole = '';
  // Errors before the first word are ordinary answers with their own status, as at the real API.
  const early = await new Promise<RouterError | null>((resolve, reject) => {
    push(': OPENROUTER PROCESSING\n\n');
    complete({
      owner: key.owner,
      key,
      model,
      freeIds,
      question,
      lane,
      app: appOf(request.headers),
      streamed: true,
      id,
      onText(delta) {
        resolve(null);
        whole += delta;
        chunk(plain ? { text: delta } : { delta: { role: 'assistant', content: delta } });
      }
    })
      .then(({ calls, finish, generation }) => {
        resolve(null);
        if (calls.length)
          chunk({ delta: { role: 'assistant', content: null, tool_calls: toolCalls(calls, true) } });
        chunk(
          {
            ...(plain ? { text: '' } : { delta: { role: 'assistant', content: '' } }),
            finish_reason: finish,
            native_finish_reason: finish
          },
          { usage: usageOf(generation) }
        );
        push('data: [DONE]\n\n');
        response.body = whole;
        end();
      })
      .catch((error: unknown) => {
        if (!(error instanceof RouterError)) return reject(error);
        resolve(error);
        push(
          `data: ${JSON.stringify({ id, error: { code: error.code, message: error.message }, choices: [{ index: 0, delta: { content: '' }, finish_reason: 'error' }] })}\n\n`
        );
        end();
      });
  });
  if (early) throw early;
  return response;
}

const listed = (m: AiModelItem): Json => ({
  id: m.id,
  canonical_slug: m.id,
  hugging_face_id: m.huggingFaceId ?? '',
  name: `${m.vendor}: ${m.name}`,
  created: Math.floor(m.createdAt / 1000),
  description: m.description,
  context_length: m.contextLength,
  architecture: { input_modalities: m.modalities, output_modalities: ['text'] },
  pricing: { prompt: String(exact(m.inputPerMUsd / 1e6)), completion: String(exact(m.outputPerMUsd / 1e6)) }
});

async function route(request: SimRequest): Promise<SimResponse> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '').replace(/\/$/, '');
  const { method } = request;
  if (method === 'OPTIONS') return { status: 204, headers: CORS, body: '' };
  if (path === '/chat/completions' || path === '/completions') {
    if (method !== 'POST') throw new RouterError(405, 'Method Not Allowed');
    return chat(request, path === '/completions');
  }
  if (method !== 'GET') throw new RouterError(404, 'Not Found');
  if (path === '/models') return answer(200, { data: (await mirror.aiModels()).map(listed) });
  if (path === '/models/count') return answer(200, { data: { count: (await mirror.aiModels()).length } });
  const endpoints = /^\/models\/([^/]+\/[^/]+)\/endpoints$/.exec(path);
  if (endpoints) {
    const id = decodeURIComponent(endpoints[1]);
    const found = await endpointsOf(id);
    if (!found) throw new RouterError(404, 'No endpoints found for this model right now');
    return answer(200, { data: { id, endpoints: found.list } });
  }
  const key = await keyOf(request.headers);
  const wallet = openrouter.get().wallets[key.owner] ?? { bought: 0, used: 0 };
  if (path === '/key' || path === '/auth/key')
    return answer(200, {
      data: {
        label: key.label,
        limit: key.limitUsd,
        limit_reset: key.reset,
        limit_remaining: limitLeft(key, clock.now()),
        usage: key.usedUsd,
        is_free_tier: !wallet.bought
      }
    });
  if (path === '/credits')
    return answer(200, { data: { total_credits: wallet.bought, total_usage: wallet.used } });
  if (path === '/generation') {
    const g = openrouter
      .get()
      .generations.find((x) => x.id === url.searchParams.get('id') && x.owner === key.owner);
    if (!g) throw new RouterError(404, `Generation ${url.searchParams.get('id') ?? ''} not found`);
    return answer(200, {
      data: {
        id: g.id,
        created_at: new Date(g.at).toISOString(),
        model: g.modelId,
        provider_name: g.provider,
        streamed: g.streamed,
        total_cost: g.costUsd,
        tokens_prompt: g.tokensIn,
        tokens_completion: g.tokensOut,
        generation_time: g.ms,
        finish_reason: g.finish
      }
    });
  }
  throw new RouterError(404, 'Not Found');
}

/** Everything on openrouter.ai that programs ask for. Pages are read from the real site. */
export async function handleApi(request: SimRequest): Promise<SimResponse> {
  const { pathname } = new URL(request.url);
  try {
    if (/^\/api\/v1(\/|$)/.test(pathname)) return await route(request);
    if (request.method !== 'GET') throw new RouterError(405, 'Method Not Allowed');
    const page = await mirror.raw(request.url);
    return page
      ? {
          status: page.status,
          headers: { 'content-type': page.contentType, ...CORS },
          body: page.body,
          encoding: page.encoding
        }
      : { status: 503, headers: { 'content-type': 'text/plain' }, body: 'Service Unavailable' };
  } catch (error) {
    if (error instanceof RouterError) return problem(error);
    throw error;
  }
}

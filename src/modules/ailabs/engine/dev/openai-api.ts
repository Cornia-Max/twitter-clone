import { apiId } from '../race/names';
import { nowSeconds, parsed } from './anthropic-api';
import {
  ApiProblem,
  admit,
  bearer,
  findModel,
  generate,
  isRecord,
  modelsOf,
  pipe,
  rateHeaders,
  sightOf,
  token
} from './answer';
import { findKey } from './orgs';
import type { SimRequest, SimResponse } from '@/contracts/web';
import type { LabModel } from '@/contracts/race';
import type { Admission, Question, Refusal, Reply } from './answer';

const reply = (status: number, body: unknown, headers: Record<string, string> = {}): SimResponse => ({
  status,
  headers: {
    'content-type': 'application/json',
    'x-request-id': `req_${token(32).toLowerCase()}`,
    ...headers
  },
  body: JSON.stringify(body)
});

export function explain(
  refusal: Refusal,
  secret = ''
): {
  status: number;
  message: string;
  type: string;
  param: string | null;
  code: string | null;
  retryAfter?: number;
} {
  const base = { type: 'invalid_request_error', param: null, code: null };
  switch (refusal.kind) {
    case 'no_key':
      return {
        ...base,
        status: 401,
        message:
          "You didn't provide an API key. You need to provide your API key in an Authorization header using Bearer auth (i.e. Authorization: Bearer YOUR_KEY). You can obtain an API key from https://platform.openai.com/account/api-keys."
      };
    case 'bad_key':
      return {
        ...base,
        status: 401,
        code: 'invalid_api_key',
        message: `Incorrect API key provided: ${secret.slice(0, 8)}${'*'.repeat(Math.max(4, Math.min(40, secret.length - 12)))}${secret.slice(-4)}. You can find your API key at https://platform.openai.com/account/api-keys.`
      };
    case 'no_credit':
    case 'spend_limit':
      return {
        status: 429,
        type: 'insufficient_quota',
        param: null,
        code: refusal.kind === 'spend_limit' ? 'billing_hard_limit_reached' : 'insufficient_quota',
        message:
          refusal.kind === 'spend_limit'
            ? 'Billing hard limit has been reached.'
            : 'You exceeded your current quota, please check your plan and billing details. For more information on this error, read the docs: https://platform.openai.com/docs/guides/error-codes/api-errors.'
      };
    case 'rate':
      return {
        status: 429,
        type: refusal.what,
        param: null,
        code: 'rate_limit_exceeded',
        retryAfter: refusal.retryAfter,
        message: `Rate limit reached for organization on ${refusal.what} per min (${refusal.what === 'requests' ? 'RPM' : 'TPM'}): Limit ${refusal.perMinute}. Please try again in ${refusal.retryAfter}s. Visit https://platform.openai.com/account/rate-limits to learn more.`
      };
    case 'no_model':
      return {
        ...base,
        status: 404,
        code: 'model_not_found',
        message: `The model \`${refusal.model}\` does not exist or you do not have access to it.`
      };
    case 'retired':
      return {
        ...base,
        status: 404,
        code: 'model_not_found',
        message: `The model \`${refusal.model}\` has been deprecated, learn more here: https://platform.openai.com/docs/deprecations`
      };
    case 'invalid':
      return { ...base, status: 400, message: refusal.message };
    case 'blocked':
      return {
        ...base,
        status: 400,
        code: 'content_policy_violation',
        message: 'Your request was rejected as a result of our safety system.'
      };
    case 'overloaded':
      return {
        status: 503,
        type: 'service_unavailable_error',
        param: null,
        code: 'server_is_overloaded',
        message: `Our servers are currently overloaded. ${refusal.note ?? 'Please try again later.'}`
      };
  }
}
const failure = (refusal: Refusal, secret?: string): SimResponse => {
  const { status, retryAfter, ...error } = explain(refusal, secret);
  return reply(status, { error }, retryAfter ? { 'retry-after': String(retryAfter) } : {});
};
const bad = (message: string): never => {
  throw new ApiProblem({ kind: 'invalid', message });
};

type Turn = Question['turns'][number];
function contentOf(content: unknown, path: string): Pick<Turn, 'content' | 'pictures'> {
  if (typeof content === 'string') return { content };
  if (content === null || content === undefined) return { content: '' };
  if (!Array.isArray(content))
    return bad(`Invalid type for '${path}': expected one of a string or array of objects.`);
  const pictures: NonNullable<Turn['pictures']> = [];
  const text = content
    .filter(isRecord)
    .map((part) => {
      if (typeof part.text === 'string') return part.text;
      const image = isRecord(part.image_url) ? part.image_url.url : part.image_url;
      if (typeof image !== 'string') return '';
      const picture = sightOf(image, `Picture ${pictures.length + 1}`);
      if (!picture) return bad(`Invalid image at '${path}': only base64 data URLs can be read here.`);
      pictures.push(picture);
      return `[Picture ${pictures.length}]`;
    })
    .filter(Boolean)
    .join('\n');
  return { content: text, pictures };
}

/** Chat Completions and Responses take the same things in different words. */
export function readQuestion(body: Record<string, unknown>, kind: 'chat' | 'responses'): Question {
  if (typeof body.model !== 'string') bad('you must provide a model parameter');
  const system: string[] = [];
  const turns: Turn[] = [];
  const given =
    kind === 'chat'
      ? body.messages
      : typeof body.input === 'string'
        ? [{ role: 'user', content: body.input }]
        : body.input;
  const name = kind === 'chat' ? 'messages' : 'input';
  if (!Array.isArray(given)) return bad(`Missing required parameter: '${name}'.`);
  if (!given.length)
    bad(
      `Invalid '${name}': empty array. Expected an array with minimum length 1, but got an empty array instead.`
    );
  if (typeof body.instructions === 'string') system.push(body.instructions);
  given.forEach((entry: unknown, i) => {
    if (!isRecord(entry)) return bad(`Invalid type for '${name}[${i}]': expected an object.`);
    if (entry.type === 'function_call')
      return turns.push({
        role: 'assistant',
        content: `[called ${String(entry.name)} (${String(entry.call_id)}) with ${String(entry.arguments)}]`
      });
    if (entry.type === 'function_call_output')
      return turns.push({
        role: 'user',
        content: `[result of ${String(entry.call_id)}: ${String(entry.output)}]`
      });
    if (entry.type === 'reasoning') return undefined;
    const said = contentOf(entry.content, `${name}[${i}].content`);
    switch (entry.role) {
      case 'system':
      case 'developer':
        return system.push(said.content);
      case 'user':
        return turns.push({ role: 'user', ...said });
      case 'tool':
        return turns.push({
          role: 'user',
          content: `[result of ${String(entry.tool_call_id)}: ${said.content}]`
        });
      case 'assistant': {
        const calls = (Array.isArray(entry.tool_calls) ? entry.tool_calls : [])
          .filter(isRecord)
          .map(
            (call) =>
              `[called ${isRecord(call.function) ? String(call.function.name) : ''} (${String(call.id)}) with ${isRecord(call.function) ? String(call.function.arguments) : ''}]`
          );
        return turns.push({
          role: 'assistant',
          content: [said.content, ...calls].filter(Boolean).join('\n')
        });
      }
      default:
        return bad(
          `Invalid value: '${String(entry.role)}'. Supported values are: 'system', 'assistant', 'user', 'developer', and 'tool'.`
        );
    }
  });
  const format = isRecord(body.response_format)
    ? body.response_format
    : isRecord(body.text) && isRecord(body.text.format)
      ? body.text.format
      : null;
  const most = Number(body.max_completion_tokens ?? body.max_tokens ?? body.max_output_tokens ?? 8000);
  if (!(most >= 1)) bad("Invalid value for 'max_completion_tokens': expected a value >= 1.");
  const { tool_choice: choice, stop } = body;
  return {
    system: system.join('\n\n'),
    turns,
    maxTokens: most,
    stops: (Array.isArray(stop) ? stop : stop ? [stop] : []).map(String).slice(0, 4),
    tools: (Array.isArray(body.tools) ? body.tools : [])
      .filter(isRecord)
      .filter(({ type }) => type === 'function')
      .map((tool) => (isRecord(tool.function) ? tool.function : tool))
      .map((tool) => ({
        name: String(tool.name),
        description: String(tool.description ?? ''),
        schema: tool.parameters ?? {}
      })),
    toolChoice:
      choice === 'required'
        ? 'any'
        : typeof choice === 'string'
          ? choice
          : isRecord(choice)
            ? String((isRecord(choice.function) ? choice.function.name : choice.name) ?? 'auto')
            : 'auto',
    json:
      format?.type === 'json_schema'
        ? { schema: isRecord(format.json_schema) ? format.json_schema.schema : format.schema }
        : format?.type === 'json_object'
          ? {}
          : null
  };
}

const data = (value: unknown): string => `data: ${JSON.stringify(value)}\n\n`;
const named = (type: string, value: Record<string, unknown>): string =>
  `event: ${type}\ndata: ${JSON.stringify({ type, ...value })}\n\n`;
const STREAM = { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' };
const limits = (admission: Admission): Record<string, string> => {
  const { limit, remaining } = rateHeaders(admission);
  return { 'x-ratelimit-limit-requests': String(limit), 'x-ratelimit-remaining-requests': String(remaining) };
};

const FINISH: Record<Reply['end'], string> = {
  end: 'stop',
  length: 'length',
  stop: 'stop',
  tools: 'tool_calls'
};
const usageOf = ({ tokensIn, tokensOut }: Reply): Record<string, unknown> => ({
  prompt_tokens: tokensIn,
  completion_tokens: tokensOut,
  total_tokens: tokensIn + tokensOut,
  prompt_tokens_details: { cached_tokens: 0 },
  completion_tokens_details: { reasoning_tokens: 0 }
});
const toolCalls = ({ calls }: Reply): Record<string, unknown>[] =>
  calls.map(({ id, name, input }) => ({
    id,
    type: 'function',
    function: { name, arguments: JSON.stringify(input) }
  }));

function trouble(error: unknown): Record<string, unknown> {
  const {
    status: _status,
    retryAfter: _retry,
    ...rest
  } = explain(error instanceof ApiProblem ? error.refusal : { kind: 'overloaded' });
  return { error: rest };
}

async function chat(
  request: SimRequest,
  body: Record<string, unknown>,
  admission: Admission,
  question: Question
): Promise<SimResponse> {
  const id = `chatcmpl-${token(29)}`;
  const created = nowSeconds();
  const model = apiId(admission.model);
  if (!body.stream) {
    const answer = await generate(admission, question, { origin: request.origin });
    return reply(
      200,
      {
        id,
        object: 'chat.completion',
        created,
        model,
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content: answer.text || null,
              ...(answer.calls.length && { tool_calls: toolCalls(answer) }),
              refusal: null,
              annotations: []
            },
            logprobs: null,
            finish_reason: FINISH[answer.end]
          }
        ],
        usage: usageOf(answer),
        service_tier: 'default'
      },
      limits(admission)
    );
  }
  const out = pipe();
  const chunk = (delta: Record<string, unknown>, finish: string | null = null): string =>
    data({
      id,
      object: 'chat.completion.chunk',
      created,
      model,
      choices: [{ index: 0, delta, logprobs: null, finish_reason: finish }]
    });
  out.push(chunk({ role: 'assistant', content: '', refusal: null }));
  void generate(admission, question, {
    origin: request.origin,
    onText: (content) => out.push(chunk({ content }))
  })
    .then((answer) => {
      if (answer.calls.length)
        out.push(chunk({ tool_calls: toolCalls(answer).map((call, index) => ({ index, ...call })) }));
      out.push(chunk({}, FINISH[answer.end]));
      if (isRecord(body.stream_options) && body.stream_options.include_usage)
        out.push(
          data({ id, object: 'chat.completion.chunk', created, model, choices: [], usage: usageOf(answer) })
        );
      out.push('data: [DONE]\n\n');
    })
    .catch((error: unknown) => out.push(data(trouble(error))))
    .finally(out.end);
  return { status: 200, headers: { ...STREAM, ...limits(admission) }, body: '', stream: out.stream };
}

async function responses(
  request: SimRequest,
  body: Record<string, unknown>,
  admission: Admission,
  question: Question
): Promise<SimResponse> {
  const id = `resp_${token(48).toLowerCase()}`;
  const itemId = `msg_${token(48).toLowerCase()}`;
  const shell = {
    id,
    object: 'response',
    created_at: nowSeconds(),
    error: null,
    incomplete_details: null,
    instructions: body.instructions ?? null,
    max_output_tokens: body.max_output_tokens ?? null,
    model: apiId(admission.model),
    parallel_tool_calls: true,
    previous_response_id: null,
    temperature: 1,
    tool_choice: body.tool_choice ?? 'auto',
    tools: body.tools ?? [],
    metadata: {}
  };
  const message = (text: string): Record<string, unknown> => ({
    id: itemId,
    type: 'message',
    status: 'completed',
    role: 'assistant',
    content: [{ type: 'output_text', text, annotations: [], logprobs: [] }]
  });
  const complete = (answer: Reply): Record<string, unknown> => ({
    ...shell,
    status: answer.end === 'length' ? 'incomplete' : 'completed',
    incomplete_details: answer.end === 'length' ? { reason: 'max_output_tokens' } : null,
    output: [
      ...(answer.text ? [message(answer.text)] : []),
      ...answer.calls.map(({ id: callId, name, input }) => ({
        id: `fc_${token(40).toLowerCase()}`,
        type: 'function_call',
        status: 'completed',
        call_id: callId,
        name,
        arguments: JSON.stringify(input)
      }))
    ],
    usage: {
      input_tokens: answer.tokensIn,
      input_tokens_details: { cached_tokens: 0 },
      output_tokens: answer.tokensOut,
      output_tokens_details: { reasoning_tokens: 0 },
      total_tokens: answer.tokensIn + answer.tokensOut
    }
  });
  if (!body.stream)
    return reply(
      200,
      complete(await generate(admission, question, { origin: request.origin })),
      limits(admission)
    );
  const out = pipe();
  let sequence = 0;
  const send = (type: string, value: Record<string, unknown>): void =>
    out.push(named(type, { sequence_number: sequence++, ...value }));
  const empty = { ...shell, status: 'in_progress', output: [], usage: null };
  send('response.created', { response: empty });
  send('response.in_progress', { response: empty });
  let written = '';
  const at = { item_id: itemId, output_index: 0, content_index: 0 };
  void generate(admission, question, {
    origin: request.origin,
    onText: (delta) => {
      if (!written) {
        send('response.output_item.added', {
          output_index: 0,
          item: { ...message(''), status: 'in_progress', content: [] }
        });
        send('response.content_part.added', {
          ...at,
          part: { type: 'output_text', text: '', annotations: [] }
        });
      }
      written += delta;
      send('response.output_text.delta', { ...at, delta });
    }
  })
    .then((answer) => {
      if (written) {
        send('response.output_text.done', { ...at, text: answer.text });
        send('response.content_part.done', {
          ...at,
          part: { type: 'output_text', text: answer.text, annotations: [] }
        });
      }
      const finished = complete(answer);
      (finished.output as Record<string, unknown>[]).forEach((item, i) => {
        if (i > 0 || !written) send('response.output_item.added', { output_index: i, item });
        send('response.output_item.done', { output_index: i, item });
      });
      send(answer.end === 'length' ? 'response.incomplete' : 'response.completed', { response: finished });
    })
    .catch((error: unknown) => {
      const { error: why } = trouble(error);
      send('response.failed', { response: { ...empty, status: 'failed', error: why } });
    })
    .finally(out.end);
  return { status: 200, headers: { ...STREAM, ...limits(admission) }, body: '', stream: out.stream };
}

const describe = (model: LabModel): Record<string, unknown> => ({
  id: apiId(model),
  object: 'model',
  created: Math.floor(model.releasedAt / 1000),
  owned_by: 'openai'
});

/** https://api.openai.com */
export async function openaiApi(request: SimRequest): Promise<SimResponse> {
  const path = new URL(request.url).pathname.replace(/\/$/, '');
  const secret = bearer(request);
  try {
    if (path === '/v1/models' || path.startsWith('/v1/models/')) {
      if (!secret) throw new ApiProblem({ kind: 'no_key' });
      if (!(await findKey('openai', secret))) throw new ApiProblem({ kind: 'bad_key' });
      const wanted = decodeURIComponent(path.slice('/v1/models/'.length));
      return wanted
        ? reply(200, describe(findModel('openai', wanted)))
        : reply(200, { object: 'list', data: modelsOf('openai').map(describe) });
    }
    const kind = path === '/v1/chat/completions' ? 'chat' : path === '/v1/responses' ? 'responses' : null;
    if (!kind)
      return reply(404, {
        error: {
          message: `Invalid URL (${request.method} ${path})`,
          type: 'invalid_request_error',
          param: null,
          code: null
        }
      });
    if (request.method !== 'POST')
      return reply(405, {
        error: {
          message: `Not allowed to ${request.method} on ${path}. (HINT: Perhaps you meant to use POST?)`,
          type: 'invalid_request_error',
          param: null,
          code: 'method_not_supported'
        }
      });
    if (!secret) throw new ApiProblem({ kind: 'no_key' });
    const body = parsed(request.body);
    if (!body)
      return bad(
        'We could not parse the JSON body of your request. (HINT: This likely means you aren’t using your HTTP library correctly. The OpenAI API expects a JSON payload, but what was sent was not valid JSON.)'
      );
    const question = readQuestion(body, kind);
    const admission = await admit('openai', secret, String(body.model), question);
    return await (kind === 'chat' ? chat : responses)(request, body, admission, question);
  } catch (error) {
    if (error instanceof ApiProblem) return failure(error.refusal, secret);
    throw error;
  }
}

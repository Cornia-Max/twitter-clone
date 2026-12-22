import { clock } from '@/kernel/clock';
import { apiId } from '../race/names';
import {
  ApiProblem,
  admit,
  generate,
  header,
  isRecord,
  modelsOf,
  pipe,
  rateHeaders,
  sightOf,
  token,
  tokensOf
} from './answer';
import { findKey } from './orgs';
import type { SimRequest, SimResponse } from '@/contracts/web';
import type { LabModel } from '@/contracts/race';
import type { Question, Refusal, Reply } from './answer';

const requestId = (): string => `req_011${token(21)}`;
const reply = (status: number, body: unknown, headers: Record<string, string> = {}): SimResponse => ({
  status,
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body)
});

export function explain(refusal: Refusal): {
  status: number;
  type: string;
  message: string;
  code?: string;
  retryAfter?: number;
} {
  switch (refusal.kind) {
    case 'no_key':
      return { status: 401, type: 'authentication_error', message: 'x-api-key header is required' };
    case 'bad_key':
      return { status: 401, type: 'authentication_error', message: 'invalid x-api-key' };
    case 'no_credit':
      return {
        status: 400,
        type: 'invalid_request_error',
        message:
          'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.'
      };
    case 'spend_limit': {
      const day = new Date(refusal.until).toISOString().slice(0, 10);
      return refusal.own
        ? {
            status: 400,
            type: 'invalid_request_error',
            message: `You have reached your specified API usage limits. You will regain access on ${day} at 00:00 UTC.`
          }
        : {
            status: 429,
            type: 'rate_limit_error',
            code: 'enforced_spend_limit_reached',
            message: `You have reached your API usage limits: your organization has crossed its monthly API usage threshold, set based on your organization's API tier. You will regain access on ${day} at 00:00 UTC.`
          };
    }
    case 'rate':
      return {
        status: 429,
        type: 'rate_limit_error',
        retryAfter: refusal.retryAfter,
        message: `This request would exceed your organization's rate limit of ${refusal.perMinute.toLocaleString('en-US')} ${refusal.what === 'requests' ? 'requests' : 'input tokens'} per minute. For details, refer to: https://platform.claude.com/docs/en/api/rate-limits. You can see the response headers for current usage.`
      };
    case 'no_model':
    case 'retired':
      return { status: 404, type: 'not_found_error', message: `model: ${refusal.model}` };
    case 'invalid':
      return { status: 400, type: 'invalid_request_error', message: refusal.message };
    case 'blocked':
      return {
        status: 400,
        type: 'invalid_request_error',
        message: 'Output blocked by content filtering policy'
      };
    case 'overloaded':
      return {
        status: 529,
        type: 'overloaded_error',
        message: refusal.note ? `Overloaded. ${refusal.note}` : 'Overloaded'
      };
  }
}
const failure = (refusal: Refusal): SimResponse => {
  const id = requestId();
  const { status, type, message, code, retryAfter } = explain(refusal);
  return reply(
    status,
    {
      type: 'error',
      error: { type, message, ...(code && { details: { error_code: code } }) },
      request_id: id
    },
    { 'request-id': id, ...(retryAfter && { 'retry-after': String(retryAfter) }) }
  );
};

const bad = (message: string): never => {
  throw new ApiProblem({ kind: 'invalid', message });
};
function textOf(
  content: unknown,
  path: string
): { text: string; pictures: NonNullable<Question['turns'][number]['pictures']> } {
  if (typeof content === 'string') return { text: content, pictures: [] };
  if (!Array.isArray(content)) return bad(`${path}: Input should be a valid list`);
  const pictures: NonNullable<Question['turns'][number]['pictures']> = [];
  const text = content
    .map((block: unknown, i): string => {
      if (!isRecord(block)) return bad(`${path}.${i}: Input should be a valid dictionary or object`);
      if (block.type === 'text') return String(block.text ?? '');
      if (block.type === 'tool_use')
        return `[called ${String(block.name)} (${String(block.id)}) with ${JSON.stringify(block.input)}]`;
      if (block.type === 'tool_result')
        return `[result of ${String(block.tool_use_id)}${block.is_error ? ', an error' : ''}: ${typeof block.content === 'string' ? block.content : textOf(block.content ?? [], `${path}.${i}.content`).text}]`;
      if (block.type === 'image' && isRecord(block.source)) {
        const { source } = block;
        const picture = sightOf(
          `data:${String(source.media_type)};base64,${String(source.data)}`,
          `Picture ${pictures.length + 1}`
        );
        if (!picture) return bad(`${path}.${i}.image.source: only base64 images can be read here`);
        pictures.push(picture);
        return `[Picture ${pictures.length}]`;
      }
      if (block.type === 'thinking' || block.type === 'redacted_thinking') return '';
      return bad(
        `${path}.${i}.type: Input tag '${String(block.type)}' found using 'type' does not match any of the expected tags`
      );
    })
    .filter(Boolean)
    .join('\n');
  return { text, pictures };
}

export function readQuestion(body: Record<string, unknown>, counting = false): Question {
  const {
    messages,
    max_tokens: most,
    system,
    stop_sequences: stops,
    tools,
    tool_choice: choice,
    output_config: output
  } = body;
  if (typeof body.model !== 'string') bad('model: Field required');
  if (!counting && most === undefined) bad('max_tokens: Field required');
  if (!counting && (!Number.isInteger(most) || Number(most) < 1))
    bad('max_tokens: Input should be greater than or equal to 1');
  if (!Array.isArray(messages)) return bad('messages: Field required');
  if (!messages.length) bad('messages: at least one message is required');
  const format = isRecord(output) && isRecord(output.format) ? output.format : null;
  return {
    system: system === undefined ? '' : textOf(system, 'system').text,
    turns: messages.map((message: unknown, i) => {
      if (!isRecord(message)) return bad(`messages.${i}: Input should be a valid dictionary or object`);
      if (message.role !== 'user' && message.role !== 'assistant')
        return bad(
          `messages: Unexpected role "${String(message.role)}". The Messages API accepts a top-level \`system\` parameter, not "system" as an input message role.`
        );
      if (message.content === undefined) return bad(`messages.${i}.content: Field required`);
      const { text, pictures } = textOf(message.content, `messages.${i}.content`);
      return { role: message.role, content: text, pictures };
    }),
    maxTokens: counting ? 1 : Number(most),
    stops: Array.isArray(stops) ? stops.map(String).filter(Boolean) : [],
    tools: (Array.isArray(tools) ? tools : [])
      .filter(isRecord)
      .filter(({ input_schema: schema }) => schema)
      .map((tool) => ({
        name: String(tool.name),
        description: String(tool.description ?? ''),
        schema: tool.input_schema
      })),
    toolChoice: isRecord(choice)
      ? choice.type === 'tool'
        ? String(choice.name)
        : String(choice.type ?? 'auto')
      : 'auto',
    json: format?.type === 'json_schema' ? { schema: format.schema } : null
  };
}

const STOPS: Record<Reply['end'], string> = {
  end: 'end_turn',
  length: 'max_tokens',
  stop: 'stop_sequence',
  tools: 'tool_use'
};
const describe = (model: LabModel): Record<string, unknown> => ({
  type: 'model',
  id: apiId(model),
  display_name: model.name,
  created_at: new Date(model.releasedAt).toISOString(),
  max_input_tokens: model.contextLength
});

const event = (type: string, data: Record<string, unknown>): string =>
  `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;

async function messages(request: SimRequest, body: Record<string, unknown>): Promise<SimResponse> {
  const question = readQuestion(body);
  const secret = header(request.headers, 'x-api-key') ?? '';
  const admission = await admit('anthropic', secret, String(body.model), question);
  const id = `msg_01${token(22)}`;
  const requested = requestId();
  const { limit, remaining, resetAt } = rateHeaders(admission);
  const headers = {
    'request-id': requested,
    'anthropic-organization-id': admission.org.id.replace(/\W/g, '-'),
    'anthropic-ratelimit-requests-limit': String(limit),
    'anthropic-ratelimit-requests-remaining': String(remaining),
    'anthropic-ratelimit-requests-reset': new Date(resetAt).toISOString()
  };
  const model = apiId(admission.model);
  const shell = { id, type: 'message', role: 'assistant', model };
  const usage = {
    input_tokens: admission.tokensIn,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0
  };
  if (!body.stream) {
    const answer = await generate(admission, question, { origin: request.origin });
    return reply(
      200,
      {
        ...shell,
        content: [
          ...(answer.text ? [{ type: 'text', text: answer.text }] : []),
          ...answer.calls.map(({ id: callId, name, input }) => ({
            type: 'tool_use',
            id: callId,
            name,
            input
          }))
        ],
        stop_reason: STOPS[answer.end],
        stop_sequence: answer.stoppedBy ?? null,
        usage: { ...usage, output_tokens: answer.tokensOut }
      },
      headers
    );
  }
  const out = pipe();
  out.push(
    event('message_start', {
      message: {
        ...shell,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { ...usage, output_tokens: 1 }
      }
    })
  );
  let open = false;
  const response: SimResponse = {
    status: 200,
    headers: { ...headers, 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' },
    body: '',
    stream: out.stream
  };
  void generate(admission, question, {
    origin: request.origin,
    onText: (text) => {
      if (!open)
        out.push(
          event('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }) +
            event('ping', {})
        );
      open = true;
      out.push(event('content_block_delta', { index: 0, delta: { type: 'text_delta', text } }));
    }
  })
    .then((answer) => {
      let index = 0;
      if (open) out.push(event('content_block_stop', { index: index++ }));
      for (const { id: callId, name, input } of answer.calls) {
        out.push(
          event('content_block_start', {
            index,
            content_block: { type: 'tool_use', id: callId, name, input: {} }
          })
        );
        out.push(
          event('content_block_delta', {
            index,
            delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) }
          })
        );
        out.push(event('content_block_stop', { index: index++ }));
      }
      out.push(
        event('message_delta', {
          delta: { stop_reason: STOPS[answer.end], stop_sequence: answer.stoppedBy ?? null },
          usage: { output_tokens: answer.tokensOut }
        }) + event('message_stop', {})
      );
    })
    .catch((error: unknown) => {
      const { type, message } = explain(error instanceof ApiProblem ? error.refusal : { kind: 'overloaded' });
      out.push(event('error', { error: { type, message }, request_id: requested }));
    })
    .finally(out.end);
  return response;
}

/** https://api.anthropic.com */
export async function anthropicApi(request: SimRequest): Promise<SimResponse> {
  const { pathname } = new URL(request.url);
  const path = pathname.replace(/\/$/, '');
  try {
    if (request.method === 'OPTIONS')
      return { status: 204, headers: { 'access-control-allow-origin': '*' }, body: '' };
    const secret = header(request.headers, 'x-api-key') ?? '';
    if (path.startsWith('/v1/models')) {
      if (request.method !== 'GET') return methodNotAllowed();
      if (!secret) throw new ApiProblem({ kind: 'no_key' });
      if (!(await findKey('anthropic', secret))) throw new ApiProblem({ kind: 'bad_key' });
      const all = modelsOf('anthropic').map(describe);
      const wanted = path.slice('/v1/models/'.length);
      if (wanted) {
        const one = all.find((model) => model.id === wanted);
        return one ? reply(200, one) : failure({ kind: 'no_model', model: wanted });
      }
      return reply(200, {
        data: all,
        has_more: false,
        first_id: all[0]?.id ?? null,
        last_id: all.at(-1)?.id ?? null
      });
    }
    if (path !== '/v1/messages' && path !== '/v1/messages/count_tokens')
      return reply(404, {
        type: 'error',
        error: { type: 'not_found_error', message: 'Not found' },
        request_id: requestId()
      });
    if (request.method !== 'POST') return methodNotAllowed();
    if (!header(request.headers, 'anthropic-version'))
      throw new ApiProblem({ kind: 'invalid', message: 'anthropic-version: header is required' });
    const body = parsed(request.body);
    if (!body) throw new ApiProblem({ kind: 'invalid', message: 'The request body is not valid JSON' });
    if (path.endsWith('count_tokens')) {
      if (!secret) throw new ApiProblem({ kind: 'no_key' });
      if (!(await findKey('anthropic', secret))) throw new ApiProblem({ kind: 'bad_key' });
      return reply(200, { input_tokens: tokensOf(readQuestion(body, true)) });
    }
    return await messages(request, body);
  } catch (error) {
    if (error instanceof ApiProblem) return failure(error.refusal);
    throw error;
  }
}
const methodNotAllowed = (): SimResponse =>
  reply(405, {
    type: 'error',
    error: { type: 'invalid_request_error', message: 'Method Not Allowed' },
    request_id: requestId()
  });

export function parsed(body: string | null): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(body ?? '');
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}
export const nowSeconds = (): number => Math.floor(clock.now() / 1000);

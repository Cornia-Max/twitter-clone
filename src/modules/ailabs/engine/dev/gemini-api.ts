import { apiId } from '../race/names';
import { parsed } from './anthropic-api';
import {
  ApiProblem,
  admit,
  findModel,
  generate,
  header,
  isRecord,
  modelsOf,
  pipe,
  sightOf,
  tokensOf
} from './answer';
import { findKey } from './orgs';
import type { SimRequest, SimResponse } from '@/contracts/web';
import type { LabModel } from '@/contracts/race';
import type { Question, Refusal, Reply } from './answer';

const reply = (status: number, body: unknown): SimResponse => ({
  status,
  headers: { 'content-type': 'application/json; charset=UTF-8' },
  body: `${JSON.stringify(body, null, 2)}\n`
});

export function explain(refusal: Refusal): {
  code: number;
  message: string;
  status: string;
  details?: unknown[];
} {
  const info = (reason: string): unknown[] => [
    {
      '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
      reason,
      domain: 'googleapis.com',
      metadata: { service: 'generativelanguage.googleapis.com' }
    }
  ];
  switch (refusal.kind) {
    case 'no_key':
      return {
        code: 403,
        status: 'PERMISSION_DENIED',
        message:
          "Method doesn't allow unregistered callers (callers without established identity). Please use API Key or other form of API consumer identity to call this API."
      };
    case 'bad_key':
      return {
        code: 400,
        status: 'INVALID_ARGUMENT',
        message: 'API key not valid. Please pass a valid API key.',
        details: info('API_KEY_INVALID')
      };
    case 'no_credit':
      return {
        code: 429,
        status: 'RESOURCE_EXHAUSTED',
        message:
          'Your prepayment credits are depleted. Please go to AI Studio at https://aistudio.google.com/billing to manage your project and billing.'
      };
    case 'spend_limit':
      return {
        code: 429,
        status: 'RESOURCE_EXHAUSTED',
        message: refusal.own
          ? 'Your project has exceeded its monthly spending cap. Please go to AI Studio to manage your project spend cap.'
          : 'Your billing account has exceeded the spending cap of its usage tier.'
      };
    case 'rate':
      return {
        code: 429,
        status: 'RESOURCE_EXHAUSTED',
        message: `You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://ai.google.dev/gemini-api/docs/rate-limits. Limit: ${refusal.perMinute} ${refusal.what} per minute. Please retry in ${refusal.retryAfter}s.`,
        details: [
          { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: `${refusal.retryAfter}s` }
        ]
      };
    case 'no_model':
    case 'retired':
      return {
        code: 404,
        status: 'NOT_FOUND',
        message: `models/${refusal.model.replace(/^models\//, '')} is not found for API version v1beta, or is not supported for generateContent. Call ListModels to see the list of available models and their supported methods.`
      };
    case 'invalid':
      return { code: 400, status: 'INVALID_ARGUMENT', message: refusal.message };
    case 'blocked':
      return {
        code: 400,
        status: 'FAILED_PRECONDITION',
        message: 'The request was blocked by the safety filters.'
      };
    case 'overloaded':
      return {
        code: 503,
        status: 'UNAVAILABLE',
        message: `The model is overloaded. ${refusal.note ?? 'Please try again later.'}`
      };
  }
}
const failure = (refusal: Refusal): SimResponse => {
  const error = explain(refusal);
  return reply(error.code, { error });
};
const bad = (message: string): never => {
  throw new ApiProblem({ kind: 'invalid', message });
};
/** The REST API takes both spellings of every field. */
const field = (source: Record<string, unknown>, camel: string): unknown =>
  source[camel] ?? source[camel.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)];

export function readQuestion(body: Record<string, unknown>): Question {
  const { contents } = body;
  if (!Array.isArray(contents) || !contents.length)
    return bad('* GenerateContentRequest.contents: contents is not specified\n');
  const partsOf = (
    value: unknown
  ): { content: string; pictures: NonNullable<Question['turns'][number]['pictures']> } => {
    const pictures: NonNullable<Question['turns'][number]['pictures']> = [];
    const parts =
      isRecord(value) && Array.isArray(value.parts)
        ? value.parts.filter(isRecord)
        : isRecord(value) && isRecord(value.parts)
          ? [value.parts]
          : [];
    const content = parts
      .map((part) => {
        if (typeof part.text === 'string') return part.text;
        const call = field(part, 'functionCall');
        if (isRecord(call)) return `[called ${String(call.name)} with ${JSON.stringify(call.args)}]`;
        const result = field(part, 'functionResponse');
        if (isRecord(result)) return `[result of ${String(result.name)}: ${JSON.stringify(result.response)}]`;
        const blob = field(part, 'inlineData');
        if (!isRecord(blob)) return '';
        const picture = sightOf(
          `data:${String(field(blob, 'mimeType'))};base64,${String(blob.data)}`,
          `Picture ${pictures.length + 1}`
        );
        if (!picture) return bad(`Unsupported MIME type: ${String(field(blob, 'mimeType'))}`);
        pictures.push(picture);
        return `[Picture ${pictures.length}]`;
      })
      .filter(Boolean)
      .join('\n');
    return { content, pictures };
  };
  const config = field(body, 'generationConfig');
  const settings = isRecord(config) ? config : {};
  const stops = field(settings, 'stopSequences');
  const choice = field(body, 'toolConfig');
  const calling = isRecord(choice) ? field(choice, 'functionCallingConfig') : undefined;
  const mode = isRecord(calling) ? String(calling.mode ?? 'AUTO') : 'AUTO';
  return {
    system: partsOf(field(body, 'systemInstruction')).content,
    turns: contents.map((entry) => ({
      role: isRecord(entry) && entry.role === 'model' ? ('assistant' as const) : ('user' as const),
      ...partsOf(entry)
    })),
    maxTokens: Number(field(settings, 'maxOutputTokens') ?? 8000),
    stops: Array.isArray(stops) ? stops.map(String) : [],
    tools: (Array.isArray(body.tools) ? body.tools : [])
      .filter(isRecord)
      .flatMap((tool) => {
        const declared = field(tool, 'functionDeclarations');
        return Array.isArray(declared) ? declared.filter(isRecord) : [];
      })
      .map((tool) => ({
        name: String(tool.name),
        description: String(tool.description ?? ''),
        schema: tool.parameters ?? {}
      })),
    toolChoice: { ANY: 'any', NONE: 'none' }[mode] ?? 'auto',
    json:
      field(settings, 'responseMimeType') === 'application/json'
        ? { schema: field(settings, 'responseSchema') ?? field(settings, 'responseJsonSchema') }
        : null
  };
}

const describe = (model: LabModel): Record<string, unknown> => ({
  name: `models/${apiId(model)}`,
  version: '001',
  displayName: model.name,
  description: model.blurb,
  inputTokenLimit: model.contextLength,
  outputTokenLimit: 65_536,
  supportedGenerationMethods: ['generateContent', 'countTokens', 'streamGenerateContent'],
  temperature: 1,
  topP: 0.95,
  topK: 64
});
const FINISH: Record<Reply['end'], string> = {
  end: 'STOP',
  length: 'MAX_TOKENS',
  stop: 'STOP',
  tools: 'STOP'
};

/** https://generativelanguage.googleapis.com */
export async function geminiApi(request: SimRequest): Promise<SimResponse> {
  const url = new URL(request.url);
  const secret = header(request.headers, 'x-goog-api-key') ?? url.searchParams.get('key') ?? '';
  const [, name, method] = /^\/v1(?:beta|alpha)?\/models(?:\/([^:/]+))?(?::(\w+))?\/?$/.exec(
    url.pathname
  ) ?? [null];
  try {
    if (!/^\/v1(beta|alpha)?\/models/.test(url.pathname))
      return {
        status: 404,
        headers: { 'content-type': 'text/html; charset=UTF-8' },
        body: '<!DOCTYPE html><title>Error 404 (Not Found)!!1</title><p><b>404.</b> That’s an error.<p>The requested URL was not found on this server.'
      };
    if (!secret) throw new ApiProblem({ kind: 'no_key' });
    if (!(await findKey('google', secret))) throw new ApiProblem({ kind: 'bad_key' });
    if (!method)
      return name
        ? reply(200, describe(findModel('google', name)))
        : reply(200, { models: modelsOf('google').map(describe) });
    const body = parsed(request.body);
    if (!body) return failure({ kind: 'invalid', message: 'Invalid JSON payload received.' });
    const question = readQuestion(body);
    if (method === 'countTokens') return reply(200, { totalTokens: tokensOf(question) });
    if (method !== 'generateContent' && method !== 'streamGenerateContent')
      return failure({ kind: 'no_model', model: `${name}:${method}` });
    const admission = await admit('google', secret, name ?? '', question);
    const chunk = (parts: unknown[], answer?: Reply): Record<string, unknown> => ({
      candidates: [
        {
          content: { parts, role: 'model' },
          ...(answer && { finishReason: FINISH[answer.end] }),
          index: 0
        }
      ],
      usageMetadata: {
        promptTokenCount: admission.tokensIn,
        ...(answer && { candidatesTokenCount: answer.tokensOut }),
        totalTokenCount: admission.tokensIn + (answer?.tokensOut ?? 0)
      },
      modelVersion: apiId(admission.model)
    });
    const callsOf = ({ calls }: Reply): unknown[] =>
      calls.map(({ name: tool, input }) => ({ functionCall: { name: tool, args: input } }));
    if (method === 'generateContent') {
      const answer = await generate(admission, question, { origin: request.origin });
      return reply(200, chunk([...(answer.text ? [{ text: answer.text }] : []), ...callsOf(answer)], answer));
    }
    // Without alt=sse the stream is one long JSON array.
    const sse = url.searchParams.get('alt') === 'sse';
    const out = pipe();
    let first = true;
    const send = (value: unknown): void => {
      out.push(
        sse
          ? `data: ${JSON.stringify(value)}\r\n\r\n`
          : `${first ? '[' : ',\r\n'}${JSON.stringify(value, null, 2)}`
      );
      first = false;
    };
    void generate(admission, question, { origin: request.origin, onText: (text) => send(chunk([{ text }])) })
      .then((answer) => send(chunk(answer.calls.length ? callsOf(answer) : [{ text: '' }], answer)))
      .catch((error: unknown) =>
        send({ error: explain(error instanceof ApiProblem ? error.refusal : { kind: 'overloaded' }) })
      )
      .finally(() => {
        if (!sse) out.push(']\n');
        out.end();
      });
    return {
      status: 200,
      headers: { 'content-type': sse ? 'text/event-stream' : 'application/json; charset=UTF-8' },
      body: '',
      stream: out.stream
    };
  } catch (error) {
    if (error instanceof ApiProblem) return failure(error.refusal);
    throw error;
  }
}

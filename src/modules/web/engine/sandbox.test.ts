import { describe, expect, it } from 'vitest';
import { WORKER } from './sandbox';

/** Runs the worker's source against a stand-in for the worker scope, with functions given as module text. */
function worker(code: string): {
  invoke: (
    request: Record<string, unknown>,
    params?: Record<string, string>
  ) => Promise<Record<string, unknown>>;
  logs: string[];
  answer: (fetched: Record<string, unknown>) => void;
} {
  const source = WORKER.replace(
    /import\(URL\.createObjectURL\(new Blob\(\[code\][^)]*\)\)\)/,
    '__load(code)'
  );
  expect(source).toContain('__load(code)');
  const logs: string[] = [];
  let answer: Record<string, unknown> = {};
  let settle: (message: Record<string, unknown>) => void = () => undefined;
  const scope: Record<string, unknown> & { onmessage?: (event: { data: unknown }) => Promise<void> } = {
    addEventListener: () => undefined,
    postMessage(message: Record<string, unknown>) {
      if (message.type === 'log') logs.push(String(message.text));
      else if (message.type === 'fetch')
        void scope.onmessage?.({ data: { type: 'fetched', id: message.id, response: answer } });
      else settle(message);
    }
  };
  const load = (text: string): Promise<unknown> =>
    import(
      /* @vite-ignore */ `data:text/javascript,${encodeURIComponent(`const fetch = globalThis.__siteFetch;\n${text}`)}`
    );
  new Function('self', '__load', 'console', source)(scope, load, {});
  Object.assign(globalThis, { __siteFetch: scope.fetch });
  void scope.onmessage?.({ data: { type: 'load', code, env: {} } });
  return {
    logs,
    answer: (fetched) => void (answer = fetched),
    invoke: (request, params = {}) =>
      new Promise((resolve) => {
        settle = resolve;
        void scope.onmessage?.({
          data: {
            type: 'invoke',
            id: 1,
            params,
            request: { method: 'GET', headers: {}, body: null, url: 'https://a.vercel.app/api/x', ...request }
          }
        });
      })
  };
}
const response = (
  message: Record<string, unknown>
): { status: number; headers: Record<string, string>; body: string } => message.response as never;

describe('function runtime', () => {
  it('runs Node style handlers with query, body, cookies and helpers', async () => {
    const { invoke } = worker(`export default function handler(req, res) {
      res.setHeader('Set-Cookie', ['a=1', 'b=2']);
      res.status(201).json({ q: req.query, body: req.body, cookie: req.cookies.sid, method: req.method });
    }`);
    const { status, headers, body } = response(
      await invoke(
        {
          method: 'POST',
          url: 'https://a.vercel.app/api/u/7?tag=x&tag=y',
          headers: { 'content-type': 'application/json', cookie: 'sid=abc' },
          body: '{"n":1}'
        },
        { id: '7' }
      )
    );
    expect(status).toBe(201);
    expect(headers['set-cookie']).toBe('a=1\nb=2');
    expect(JSON.parse(body)).toEqual({
      q: { tag: ['x', 'y'], id: '7' },
      body: { n: 1 },
      cookie: 'abc',
      method: 'POST'
    });
  });

  it('runs one export per method with web requests, and answers 405 for the others', async () => {
    const { invoke } = worker(
      `export async function POST(request, { params }) { const { id } = await params; return Response.json({ id, got: await request.json() }, { status: 202 }); }`
    );
    const posted = response(await invoke({ method: 'POST', body: '[1]' }, { id: 'k' }));
    expect(posted.status).toBe(202);
    expect(JSON.parse(posted.body)).toEqual({ id: 'k', got: [1] });
    expect(response(await invoke({})).status).toBe(405);
  });

  it('reports crashes and bad JSON the way the platform does', async () => {
    const crash = await worker(`export default () => { throw new Error('boom'); }`).invoke({});
    expect(crash.type).toBe('crash');
    expect(crash.message).toContain('boom');
    const bad = await worker(`export default (req, res) => res.json(req.body)`).invoke({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{oops'
    });
    expect(response(bad).status).toBe(400);
  });

  it('sends fetch through the world', async () => {
    const run = worker(
      `export default async (req, res) => { const r = await fetch('https://api.stripe.com/v1/x'); res.status(r.status).send(await r.text()); }`
    );
    run.answer({
      status: 402,
      headers: { 'content-type': 'text/plain' },
      body: 'declined',
      encoding: 'utf8'
    });
    const answer = response(await run.invoke({}));
    expect([answer.status, answer.body]).toEqual([402, 'declined']);
  });
});

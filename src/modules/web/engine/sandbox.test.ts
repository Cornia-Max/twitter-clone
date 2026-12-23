import { describe, expect, it, vi } from 'vitest';
import { WORKER } from './sandbox';

/** The browser's own ones: cookies fall out without a word. */
const strict = <T extends typeof Request | typeof Response>(Native: T, name: string): T =>
  new Proxy(Native, {
    construct(target, [input, init]: [never, ResponseInit?], self) {
      const headers = new Headers(init?.headers);
      headers.delete(name);
      return Reflect.construct(
        target,
        [input, { ...init, ...(init?.headers && { headers }) }],
        self
      ) as object;
    }
  });

/** Runs the worker's source against a stand-in for the worker scope, with functions given as module text. */
function worker(code: string): {
  invoke: (
    request: Record<string, unknown>,
    params?: Record<string, string>
  ) => Promise<Record<string, unknown>>;
  logs: string[];
  /** Text of a streamed answer; 'end' closes it. */
  chunks: string[];
  answer: (fetched: Record<string, unknown>) => void;
} {
  const source = WORKER.replace(
    /import\(URL\.createObjectURL\(new Blob\(\[code\][^)]*\)\)\)/,
    '__load(code)'
  );
  expect(source).toContain('__load(code)');
  const logs: string[] = [];
  const chunks: string[] = [];
  let answer: Record<string, unknown> = {};
  let settle: (message: Record<string, unknown>) => void = () => undefined;
  const scope: Record<string, unknown> & { onmessage?: (event: { data: unknown }) => Promise<void> } = {
    addEventListener: () => undefined,
    postMessage(message: Record<string, unknown>) {
      if (message.type === 'log') logs.push(String(message.text));
      else if (message.type === 'fetch')
        void scope.onmessage?.({ data: { type: 'fetched', id: message.id, response: answer } });
      else if (message.type === 'chunk') chunks.push(String(message.text));
      else if (message.type === 'end') chunks.push('end');
      else settle(message);
    }
  };
  const load = (text: string): Promise<unknown> =>
    import(
      /* @vite-ignore */ `data:text/javascript,${encodeURIComponent(`const { fetch, console, Request, Response } = globalThis.__site;\n${text}`)}`
    );
  const siteConsole = {};
  new Function('self', '__load', 'console', 'Request', 'Response', source)(
    scope,
    load,
    siteConsole,
    strict(Request, 'cookie'),
    strict(Response, 'set-cookie')
  );
  Object.assign(globalThis, {
    __site: {
      fetch: scope.fetch,
      console: siteConsole,
      Request: scope.Request,
      Response: scope.Response
    }
  });
  void scope.onmessage?.({ data: { type: 'load', code, env: {} } });
  return {
    logs,
    chunks,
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
  it('keeps cookies on web style requests and answers, which a browser would strip', async () => {
    const { invoke } = worker(`export function GET(request) {
      const again = new Request(request);
      const answer = Response.json({ sid: again.headers.get('cookie') }, { headers: { 'set-cookie': 'a=1' } });
      answer.headers.append('set-cookie', 'b=2');
      return answer;
    }`);
    const { headers, body } = response(await invoke({ headers: { cookie: 'sid=abc' } }));
    expect(headers['set-cookie']).toBe('a=1\nb=2');
    expect(headers['content-type']).toBe('application/json');
    expect(JSON.parse(body)).toEqual({ sid: 'sid=abc' });
  });

  it('sends along what cookies().set() of next/headers left, also with a redirect', async () => {
    const { invoke } = worker(`export function GET(request) {
      if (!request.nextUrl.searchParams.has('out')) request.__mwSet.push('sid=' + request.cookies.get('old').value + '; Path=/');
      else throw Object.assign(new Error('go'), { digest: 'NEXT_REDIRECT;/sign-in' });
      return Response.json({ ok: true }, { headers: { 'set-cookie': 'a=1' } });
    }`);
    const kept = response(await invoke({ headers: { cookie: 'old=abc' } }));
    expect(kept.headers['set-cookie']).toBe('a=1\nsid=abc; Path=/');
    const gone = response(await invoke({ url: 'https://a.vercel.app/api/x?out' }));
    expect(gone).toMatchObject({ status: 307, headers: { location: '/sign-in' } });
  });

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

  it('passes on only so many log lines per request, and none of endless length', async () => {
    const { invoke, logs } = worker(`export default (req, res) => {
      for (let i = 0; i < 5000; i++) console.log('line ' + i);
      console.error('x'.repeat(100_000));
      res.end();
    }`);
    await invoke({});
    expect(logs).toHaveLength(257);
    expect(logs[255]).toBe('line 255');
    expect(logs[256]).toMatch(/limit/i);
    await invoke({});
    expect(logs).toHaveLength(514);
    const long = worker(`export default (req, res) => { console.log('x'.repeat(100_000)); res.end(); }`);
    await long.invoke({});
    expect(long.logs[0].length).toBeLessThan(5000);
  });

  it('sends a stream in pieces a page can keep up with', async () => {
    const { invoke, chunks } = worker(`export default (req, res) => {
      res.setHeader('content-type', 'text/event-stream');
      for (let i = 0; i < 5000; i++) res.write(i + ' ');
      res.end();
    }`);
    await invoke({});
    await vi.waitFor(() => expect(chunks.at(-1)).toBe('end'));
    expect(chunks.length).toBeLessThan(200);
    expect(chunks.slice(0, -1).join('').split(' ')).toHaveLength(5001);
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import { provide } from '@/kernel/services';
import { testShell } from '../harness';
import type { NetFailure, NetService, SimRequest, SimResponse } from '@/contracts/web';

const seen: SimRequest[] = [];
const answer = (body: string, extra: Partial<SimResponse> = {}): SimResponse => ({
  status: 200,
  headers: { 'content-type': 'text/plain' },
  body,
  ...extra
});

async function* tokens(): AsyncGenerator<string> {
  for (const word of ['data: one\n\n', 'data: two\n\n']) {
    await Promise.resolve();
    yield word;
  }
}

const net: NetService = {
  handle: () => () => undefined,
  isUp: (host) => host === 'api.test',
  fetch: (input) => {
    const request: SimRequest = { method: 'GET', headers: {}, body: '', ...input } as SimRequest;
    const { host, pathname } = new URL(request.url);
    if (host !== 'api.test')
      return Promise.reject(Object.assign(new Error(host), { code: 'ENOTFOUND' }) as NetFailure);
    seen.push(request);
    if (pathname === '/old')
      return Promise.resolve(answer('', { status: 301, headers: { location: '/new' } }));
    if (pathname === '/missing') return Promise.resolve(answer('nothing', { status: 404 }));
    if (pathname === '/stream') return Promise.resolve(answer('', { stream: tokens() }));
    return Promise.resolve(answer(`${request.method} ${pathname}\n`));
  }
};

beforeEach(() => {
  seen.length = 0;
  provide('net', net);
});

describe('curl', () => {
  it('sends methods, headers and data', async () => {
    const { out } = await testShell().$(
      `curl -s https://api.test/v1 -H 'Authorization: Bearer k' -H 'Content-Type: application/json' -d '{"a":1}'`
    );
    expect(out).toBe('POST /v1\n');
    expect(seen[0]).toMatchObject({ method: 'POST', body: '{"a":1}' });
    expect(
      Object.fromEntries(Object.entries(seen[0].headers).map(([k, v]) => [k.toLowerCase(), v]))
    ).toMatchObject({ authorization: 'Bearer k', 'content-type': 'application/json' });
    await testShell().$('curl -s -X DELETE api.test/thing');
    expect(seen[1]).toMatchObject({ method: 'DELETE' });
  });
  it('follows redirects only with -L', async () => {
    const { $ } = testShell();
    expect((await $(`curl -s -o /dev/null -w '%{http_code}' https://api.test/old`)).out).toBe('301');
    expect((await $('curl -sL https://api.test/old')).out).toBe('GET /new\n');
  });
  it('fails like curl does', async () => {
    const { $ } = testShell();
    expect(await $('curl -sS https://nowhere.test')).toEqual({
      out: '',
      err: 'curl: (6) Could not resolve host: nowhere.test\n',
      status: 6
    });
    expect(await $('curl -fsS https://api.test/missing')).toEqual({
      out: '',
      err: 'curl: (22) The requested URL returned error: 404\n',
      status: 22
    });
    expect((await $('curl -s localhost:9999')).status).toBe(7);
  });
  it('shows headers, saves files and streams', async () => {
    const { $ } = testShell();
    expect((await $('curl -sI https://api.test/')).out).toMatch(/^HTTP\/\d(\.\d)? 200/);
    await $('curl -so page.txt https://api.test/page');
    expect((await $('cat page.txt')).out).toBe('GET /page\n');
    expect((await $('curl -sN https://api.test/stream')).out).toBe('data: one\n\ndata: two\n\n');
  });
});

it('wget saves under the name in the address', async () => {
  const { $ } = testShell();
  expect((await $('wget -q https://api.test/files/a.txt && cat a.txt')).out).toBe('GET /files/a.txt\n');
  expect((await $('wget -q https://api.test/missing')).status).toBe(8);
});

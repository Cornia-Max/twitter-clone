// @vitest-environment node
import { gunzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handler } from './handler';
import { Provisional, ROUTES } from './routes';
import { refusal, visitorOf } from './visitors';
import type { NextApiRequest, NextApiResponse } from 'next';

const requestFrom = (
  address: string,
  headers: Record<string, string> = {},
  query: Record<string, string> = {}
): NextApiRequest =>
  ({ method: 'GET', headers, query, socket: { remoteAddress: address } }) as unknown as NextApiRequest;

async function ask(name: string, query = {}, headers = {}, address = '10.0.0.1') {
  const seen = { status: 0, body: '' as unknown, headers: {} as Record<string, string> };
  const res = {
    setHeader: (key: string, value: string) => void (seen.headers[key.toLowerCase()] = value),
    appendHeader: (key: string, value: string) =>
      void (seen.headers[key.toLowerCase()] = [seen.headers[key.toLowerCase()] ?? [], value]
        .flat()
        .join(', ')),
    status: (status: number) => ((seen.status = status), res),
    send: (body: unknown) => void (seen.body = body),
    json: (body: unknown) => void (seen.body = body)
  };
  const req = requestFrom(address, headers, { ...query });
  req.query.path = name.split('/');
  await handler(req, res as unknown as NextApiResponse);
  return seen;
}

describe('visitors', () => {
  it('believes the socket first and then the nearest proxy', () => {
    expect(visitorOf(requestFrom('8.8.8.8', { 'x-forwarded-for': '1.1.1.1' }))).toBe('8.8.8.8');
    expect(visitorOf(requestFrom('::ffff:127.0.0.1', { 'x-forwarded-for': '9.9.9.9, 1.1.1.1' }))).toBe(
      '1.1.1.1'
    );
    expect(visitorOf(requestFrom('127.0.0.1', { 'x-forwarded-for': '192.168.1.9' }))).toBeUndefined();
    expect(visitorOf(requestFrom('2606:4700:1:2:aaaa::1'))).toBe(
      visitorOf(requestFrom('2606:4700:1:2:bbbb::9'))
    );
    expect(visitorOf(requestFrom('2606:4700::1'))).not.toBe(visitorOf(requestFrom('2606:4700:0:1::1')));
    expect(visitorOf({ headers: {}, socket: undefined as never })).toBeUndefined();
  });

  it('gives everybody an allowance of their own that grows back', () => {
    const now = 1_000_000;
    const status = (address: string, at = now) => refusal(requestFrom(address), true, at)?.status;
    for (let i = 0; i < 90; i++) expect(status('8.8.8.8')).toBeUndefined();
    expect(status('8.8.8.8')).toBe(429);
    expect(status('8.8.4.4')).toBeUndefined();
    expect(refusal(requestFrom('8.8.8.8'), false, now)).toBeUndefined();
    expect(status('8.8.8.8', now + 1000)).toBeUndefined();
    for (let i = 0; i < 1000; i++) expect(status('127.0.0.1')).toBeUndefined();
  });

  it('wants to know on a public deployment that a browser asks for whole pages', () => {
    const https = { 'x-forwarded-proto': 'https' };
    const refused = (headers: Record<string, string>, document: boolean) =>
      refusal(requestFrom('10.0.0.1', headers), document)?.error;
    expect(refused(https, true)).toBe('cross-site');
    expect(refused({ ...https, 'sec-fetch-site': 'same-origin' }, true)).toBeUndefined();
    expect(refused(https, false)).toBeUndefined();
    expect(refused({ 'sec-fetch-site': 'cross-site' }, false)).toBe('cross-site');
    expect(refused({ 'x-forwarded-proto': 'http' }, true)).toBeUndefined();
  });

  it('shows the copy of a page only inside the phone', () => {
    const typed = { 'sec-fetch-site': 'none', 'sec-fetch-dest': 'document' };
    expect(refusal(requestFrom('10.0.0.1', typed), true)).toEqual({ status: 403, error: 'framed-only' });
    const framed = { 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'iframe' };
    expect(refusal(requestFrom('10.0.0.1', framed), true)).toBeUndefined();
  });
});

describe('the door', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('refuses scripts the raw route and answers a page with a page', async () => {
    const run = vi.spyOn(ROUTES.raw, 'run').mockResolvedValue({ body: 'x' });
    const url = { url: 'https://example.com/' };
    expect(await ask('raw', url, { 'x-forwarded-proto': 'https' })).toMatchObject({ status: 403 });
    expect(run).not.toHaveBeenCalled();
    expect(await ask('raw', url)).toMatchObject({ status: 200, body: '{"body":"x"}' });
    for (let i = 0; i < 90; i++) await ask('raw', url, {}, '8.8.1.1');
    expect(await ask('raw', url, {}, '8.8.1.1')).toMatchObject({
      status: 429,
      headers: { 'retry-after': '10' }
    });
    const page = await ask('page', url, {}, '8.8.1.1');
    expect(page.headers['content-security-policy']).toContain('sandbox');
    expect(page.body).toContain('HTTP ERROR 429');
  });

  it('answers before the host ends it, and tells other sites to keep off', async () => {
    vi.useFakeTimers();
    vi.spyOn(ROUTES.trends, 'run').mockReturnValue(new Promise(() => undefined));
    const answer = ask('trends', { country: 'FJ' });
    await vi.advanceTimersByTimeAsync(25_000);
    expect(await answer).toMatchObject({
      status: 504,
      headers: { 'cache-control': 'no-store', 'cross-origin-resource-policy': 'same-origin' }
    });
    vi.useRealTimers();
  });

  it('packs what would be too large for the host', async () => {
    const long = 'mirror '.repeat(120_000);
    const run = vi.spyOn(ROUTES.trends, 'run').mockResolvedValue({ long } as never);
    const packed = await ask('trends', { country: 'JM' }, { 'accept-encoding': 'gzip, br' });
    expect(packed.headers['content-encoding']).toBe('gzip');
    expect(packed.headers.vary).toContain('Accept-Encoding');
    expect(JSON.parse(gunzipSync(packed.body as Buffer).toString())).toEqual({ long });
    const plain = await ask('trends', { country: 'JM' });
    expect(plain.headers['content-encoding']).toBeUndefined();
    expect(JSON.parse(plain.body as string)).toEqual({ long });
    run.mockRestore();
  });

  it('marks an answer with a missing source as one to ask for again', async () => {
    const run = vi
      .spyOn(ROUTES['quotes/company'], 'run')
      .mockResolvedValue(new Provisional({ symbol: 'NVDA' }));
    for (let i = 0; i < 2; i++)
      expect(await ask('quotes/company', { symbol: 'NVDA', name: 'Nvidia' })).toMatchObject({
        status: 200,
        body: '{"symbol":"NVDA"}',
        headers: { 'x-mirror-stale': '1' }
      });
    expect(run).toHaveBeenCalledTimes(1);
    vi.spyOn(ROUTES['quotes/company'], 'run').mockResolvedValue({ symbol: 'AMD' });
    expect((await ask('quotes/company', { symbol: 'AMD' })).headers).not.toHaveProperty('x-mirror-stale');
  });
});

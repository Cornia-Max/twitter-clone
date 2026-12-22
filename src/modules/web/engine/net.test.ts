import { describe, expect, it, vi } from 'vitest';
import { fetchFrom } from './net';
import type { RawResponse } from '@/contracts/mirror';
import type { SimResponse } from '@/contracts/web';

const raw = vi.hoisted(() => vi.fn<() => Promise<RawResponse>>());
const whole = vi.hoisted(() => vi.fn<() => Promise<unknown>>());
vi.mock('@/mirror', () => ({ mirror: { raw, file: whole, domain: async () => ({ registered: true }) } }));

describe('the real web', () => {
  const ask = (real: Partial<RawResponse>, method = 'GET'): Promise<SimResponse> => {
    raw.mockResolvedValueOnce({ status: 200, contentType: 'text/plain', body: 'hello', ...real });
    return fetchFrom({ url: 'https://example.com/file', method, origin: 'terminal' });
  };

  it('hands over binary files as such, with what their server says about them', async () => {
    const png = { contentType: 'image/png', body: btoa('\x89PNG'), encoding: 'base64' } as const;
    const headers = { server: 'nginx', etag: '"1"', 'content-type': 'image/png', 'content-length': '4' };
    expect(await ask({ ...png, headers })).toEqual({
      status: 200,
      headers: { ...headers, 'access-control-allow-origin': '*' },
      body: png.body,
      encoding: 'base64'
    });
  });

  it('gives a length only when it is that of the answer, not of its compressed form', async () => {
    const lengthOf = async (body: string, length: string): Promise<string | undefined> =>
      (await ask({ body, headers: { 'content-length': length } })).headers['content-length'];
    expect(await lengthOf('hello', '5')).toBe('5');
    expect(await lengthOf('h\u00e9llo', '6')).toBe('6');
    expect(await lengthOf('hello, hello, hello', '9')).toBeUndefined();
  });

  it('fetches the whole of a large file, or fails instead of handing over a part of it', async () => {
    const cut: Partial<RawResponse> = {
      contentType: 'application/zip',
      body: btoa('PK'),
      encoding: 'base64',
      headers: { 'content-length': '2' },
      truncated: true
    };
    whole.mockResolvedValueOnce({ status: 200, headers: {}, body: new TextEncoder().encode('PK and all') });
    expect(await ask(cut)).toMatchObject({ body: btoa('PK and all'), headers: { 'content-length': '10' } });
    whole.mockResolvedValueOnce({ refused: 'too-large' });
    await expect(ask(cut)).rejects.toMatchObject({ code: 'EFBIG', host: 'example.com' });
    whole.mockResolvedValueOnce(null);
    await expect(ask(cut)).rejects.toMatchObject({ code: 'ETIMEDOUT', host: 'example.com' });
    expect(await ask(cut, 'HEAD')).toEqual({
      status: 200,
      headers: { 'content-type': 'application/zip', 'access-control-allow-origin': '*' },
      body: ''
    });
  });
});

import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import { MirrorError, pinnedLookup, publicUrl, resolvePublic } from './guard';
import { backOff, takeTurn } from './limits';
import type { Resolver } from './guard';
import type { Readable } from 'node:stream';

export const USER_AGENT = 'Mirrorworld/1.0';

export interface Upstream {
  status: number;
  /** After redirects. */
  url: string;
  headers: Record<string, string>;
  contentType: string;
  body: Buffer;
  truncated: boolean;
  text(): string;
  json<T = unknown>(): T;
}

export interface RequestOptions {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  accept?: string;
  timeoutMs?: number;
  maxBytes?: number;
  /** Refuse longer bodies instead of cutting them off. */
  strictSize?: boolean;
  redirects?: number;
  /** Takes the body piece by piece while it arrives, instead of having all of it in `body` at the end. */
  into?: (
    piece: Buffer,
    answer: Pick<Upstream, 'status' | 'url' | 'headers' | 'contentType'>
  ) => Promise<void>;
  /** Asked before every request including those a redirect leads to; throws to refuse it. */
  permit?: (url: URL) => Promise<void>;
}

/** A company or container proxy from the environment, honoured when this Node version can (22.21+, 24.5+). */
const proxy = ((): URL | undefined => {
  const value = process.env.HTTPS_PROXY || process.env.https_proxy;
  const [major, minor] = process.versions.node.split('.').map(Number);
  const supported = major > 24 || (major === 24 && minor >= 5) || (major === 22 && minor >= 21);
  if (!value || !supported) return undefined;
  try {
    return new URL(value);
  } catch {
    return undefined;
  }
})();

const agentOptions = {
  keepAlive: true,
  maxSockets: 12,
  maxFreeSockets: 4,
  timeout: 10_000,
  lookup: pinnedLookup(undefined, (hostname) => hostname === proxy?.hostname),
  ...(proxy ? { proxyEnv: process.env } : {})
};
const httpAgent = new http.Agent(agentOptions as http.AgentOptions);
const httpsAgent = new https.Agent(agentOptions as https.AgentOptions);

/** What performs one request without following redirects. Replaceable in tests. */
export type Transport = (
  url: URL,
  options: RequestOptions,
  signal: AbortSignal
) => Promise<http.IncomingMessage>;

const send: Transport = (url, options, signal) =>
  new Promise((resolve, reject) => {
    const secure = url.protocol === 'https:';
    const request = (secure ? https : http).request(
      url,
      {
        method: options.method ?? 'GET',
        agent: secure ? httpsAgent : httpAgent,
        signal,
        headers: {
          'user-agent': USER_AGENT,
          accept: options.accept ?? '*/*',
          'accept-language': 'en-US,en;q=0.9',
          'accept-encoding': 'gzip, deflate, br',
          ...(options.body ? { 'content-length': String(Buffer.byteLength(options.body)) } : {}),
          ...options.headers
        }
      },
      resolve
    );
    request.on('error', reject);
    request.end(options.body);
  });

const flat = (headers: http.IncomingHttpHeaders): Record<string, string> =>
  Object.fromEntries(
    Object.entries(headers)
      .filter(([name]) => name !== 'set-cookie')
      .map(([name, value]) => [name, Array.isArray(value) ? value.join(', ') : (value ?? '')])
  );

function decoded(response: http.IncomingMessage): Readable {
  switch ((response.headers['content-encoding'] ?? '').trim().toLowerCase()) {
    case 'gzip':
    case 'x-gzip':
      return response.pipe(zlib.createGunzip({ finishFlush: zlib.constants.Z_SYNC_FLUSH }));
    case 'deflate':
      return response.pipe(zlib.createInflate({ finishFlush: zlib.constants.Z_SYNC_FLUSH }));
    case 'br':
      return response.pipe(zlib.createBrotliDecompress());
    default:
      return response;
  }
}

/** Reads the decompressed body up to `maxBytes`, so a small file cannot unfold into gigabytes. */
function read(
  response: http.IncomingMessage,
  maxBytes: number,
  signal: AbortSignal
): Promise<{ body: Buffer; truncated: boolean }> {
  return new Promise((resolve, reject) => {
    const stream = decoded(response);
    const chunks: Buffer[] = [];
    let size = 0;
    const finish = (truncated: boolean): void => {
      signal.removeEventListener('abort', onAbort);
      resolve({ body: Buffer.concat(chunks), truncated });
      if (truncated) response.destroy();
    };
    const fail = (error: Error): void => {
      signal.removeEventListener('abort', onAbort);
      response.destroy();
      reject(error);
    };
    const onAbort = (): void => fail(new MirrorError('timeout', 'Took too long to respond'));
    signal.addEventListener('abort', onAbort, { once: true });
    stream.on('data', (chunk: Buffer) => {
      const room = maxBytes - size;
      if (chunk.length > room) {
        chunks.push(chunk.subarray(0, room));
        stream.removeAllListeners('data');
        finish(true);
        return;
      }
      size += chunk.length;
      chunks.push(chunk);
    });
    stream.on('end', () => finish(false));
    stream.on('error', fail);
    response.on('error', fail);
  });
}

/** Hands the body on as it arrives, no faster than it is taken. */
async function pour(
  response: http.IncomingMessage,
  maxBytes: number,
  signal: AbortSignal,
  take: (piece: Buffer) => Promise<void>
): Promise<void> {
  let size = 0;
  const stream = decoded(response);
  response.on('error', (error) => stream.destroy(error));
  const stop = (): void => void stream.destroy(new MirrorError('timeout', 'Took too long to respond'));
  signal.addEventListener('abort', stop, { once: true });
  try {
    for await (const piece of stream as AsyncIterable<Buffer>) {
      size += piece.length;
      if (size > maxBytes) throw new MirrorError('unreadable', 'The response is too large');
      await take(piece);
    }
  } finally {
    signal.removeEventListener('abort', stop);
    response.destroy();
  }
}

function explain(error: unknown, signal: AbortSignal, host: string): MirrorError {
  if (error instanceof MirrorError) return error;
  if (signal.aborted) return new MirrorError('timeout', `${host} took too long to respond`);
  const { code = '', message = '' } = (error ?? {}) as { code?: string; message?: string };
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN')
    return new MirrorError('dns', `${host} could not be found`);
  if (code === 'ECONNREFUSED' || code === 'ECONNRESET')
    return new MirrorError('refused', `${host} refused to connect`);
  if (/CERT|SSL|TLS|EPROTO/i.test(code)) return new MirrorError('tls', `${host} sent an invalid response`);
  if (/proxy/i.test(message)) return new MirrorError('unreachable', `The network refused access to ${host}`);
  return new MirrorError('unreachable', `${host} is unreachable`);
}

/** Text in the charset the server or the document declares. */
export function decodeText(body: Buffer, contentType: string): string {
  const declared =
    /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ??
    /<meta[^>]+charset=["']?([\w-]+)/i.exec(body.subarray(0, 2048).toString('latin1'))?.[1] ??
    /^<\?xml[^>]+encoding=["']([\w-]+)/i.exec(body.subarray(0, 200).toString('latin1'))?.[1];
  try {
    return new TextDecoder(declared ?? 'utf-8').decode(body);
  } catch {
    return new TextDecoder().decode(body);
  }
}

/** `work`, or a timeout as soon as `signal` says so. The work itself goes on. */
function unlessAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAbort = (): void => reject(new MirrorError('timeout', 'Took too long to respond'));
    if (signal.aborted) onAbort();
    signal.addEventListener('abort', onAbort, { once: true });
    void work.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

export function createFetcher(transport: Transport = send, resolver?: Resolver) {
  /** One guarded request. Every hop is checked again; 4xx and 5xx answers are results, not errors. */
  return async function request(input: string, options: RequestOptions = {}): Promise<Upstream> {
    const { timeoutMs = 8000, maxBytes = 3_000_000, redirects = 5 } = options;
    const signal = AbortSignal.timeout(timeoutMs);
    let url = publicUrl(input);
    let hop = options;
    for (let left = redirects; ; left--) {
      let unknownName = false;
      await options.permit?.(url);
      await takeTurn(url.hostname);
      try {
        // With a proxy the proxy resolves names; a name it knows and we do not is fine, a private one never is.
        if (!/^[\d.]+$|^\[/.test(url.hostname))
          await unlessAborted(resolvePublic(url.hostname, resolver), signal).catch((error: MirrorError) => {
            if (!proxy || error.reason !== 'dns') throw error;
            unknownName = true;
          });
        const response = await transport(url, hop, signal);
        const status = response.statusCode ?? 0;
        const { location } = response.headers;
        if (REDIRECTS.has(status) && location && redirects > 0) {
          response.resume();
          if (left <= 0) throw new MirrorError('redirects', `${url.hostname} redirected too many times`);
          const next = publicUrl(new URL(location, url).href);
          // Credentials and bodies stay with the host they were meant for.
          if (next.host !== url.host || hop.body) hop = { accept: options.accept };
          next.hash ||= url.hash;
          url = next;
          continue;
        }
        if (status === 429 || (status === 503 && response.headers['retry-after']))
          backOff(url.hostname, response.headers['retry-after']);
        const contentType = response.headers['content-type'] ?? '';
        const { into } = options;
        if (into) {
          const about = { status, url: url.href, headers: flat(response.headers), contentType };
          await pour(response, maxBytes, signal, (piece) => into(piece, about));
        }
        const { body, truncated } = into
          ? { body: Buffer.alloc(0), truncated: false }
          : await read(response, maxBytes, signal);
        if (truncated && options.strictSize) throw new MirrorError('unreadable', 'The response is too large');
        return {
          status,
          url: url.href,
          headers: flat(response.headers),
          contentType,
          body,
          truncated,
          text: () => decodeText(body, contentType),
          json: <T>() => JSON.parse(body.toString('utf8')) as T
        };
      } catch (error) {
        const problem = explain(error, signal, url.hostname);
        throw unknownName && problem.reason === 'unreachable'
          ? new MirrorError('dns', `${url.hostname} could not be found`)
          : problem;
      }
    }
  };
}

export const request = createFetcher();

/** For APIs: anything but 2xx throws. */
export async function requestOk(url: string, options?: RequestOptions): Promise<Upstream> {
  const response = await request(url, options);
  if (response.status < 200 || response.status > 299)
    throw new MirrorError('status', `${new URL(url).hostname} answered ${response.status}`, response.status);
  return response;
}

export const getJson = async <T>(url: string, options: RequestOptions = {}): Promise<T> =>
  (await requestOk(url, { accept: 'application/json', strictSize: true, ...options })).json<T>();

/** Pages typed without a scheme or linked as http: try https first like a browser does. */
export async function requestPage(input: string, options: RequestOptions = {}): Promise<Upstream> {
  const url = publicUrl(input);
  if (url.protocol === 'https:') return request(url.href, options);
  const secure = new URL(url.href);
  secure.protocol = 'https:';
  try {
    return await request(secure.href, { ...options, timeoutMs: 5000 });
  } catch (error) {
    if (error instanceof MirrorError && ['refused', 'tls', 'timeout', 'unreachable'].includes(error.reason))
      return request(url.href, options);
    throw error;
  }
}

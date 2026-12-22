import { vfs } from '@/kernel/vfs';
import { handledHosts } from './handlers';
import { chromeError, fetchFrom } from './net';
import { errorPage, plainDocument, unreachablePage } from './pages';
import { hostingFor } from './resolve';
import { cookieHeader, localData, saveCookies } from './storage';
import type { AssembledPage } from './html';
import type { ShimConfig, VisitorForm } from './shim';
import type { SimRequest, SimResponse } from '@/contracts/web';

/** The browser side of the simulated web: requests with cookies and redirects, and loading a document. */

const MAX_REDIRECTS = 20;

const headerOf = (response: SimResponse, name: string): string | undefined =>
  Object.entries(response.headers).find(([key]) => key.toLowerCase() === name)?.[1];

/** Sends cookies along and stores the ones that come back. */
async function send(request: Partial<SimRequest> & { url: string }): Promise<SimResponse> {
  // Somebody else's browser: the player's cookies stay out of it.
  if (request.origin === 'visitor') return fetchFrom(request);
  const url = new URL(request.url);
  const cookie = cookieHeader(url.hostname, url.pathname);
  const response = await fetchFrom({
    origin: 'site',
    ...request,
    headers: { ...(cookie && { cookie }), ...request.headers }
  });
  const set = headerOf(response, 'set-cookie');
  if (set) saveCookies(url.hostname, set.split('\n'));
  return response;
}

export interface FollowedResponse {
  response: SimResponse;
  /** Where it ended up after redirects. */
  url: string;
}

/** fetch() as a page sees it: redirects are followed. */
export async function request(input: Partial<SimRequest> & { url: string }): Promise<FollowedResponse> {
  let current = input;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await send(current);
    const location = headerOf(response, 'location');
    if (![301, 302, 303, 307, 308].includes(response.status) || !location)
      return { response, url: current.url };
    const keep = response.status === 307 || response.status === 308;
    const url = new URL(location, current.url).href;
    current = keep ? { ...current, url } : { url, headers: {}, origin: current.origin };
  }
  throw new Error('net::ERR_TOO_MANY_REDIRECTS');
}

export type LoadedDocument =
  | ({ kind: 'page'; url: string; status: number } & AssembledPage)
  | { kind: 'redirect'; url: string }
  | { kind: 'download'; url: string; response: SimResponse };

export interface DocumentOptions {
  referrer?: string;
  session?: Record<string, string>;
  state?: unknown;
  onProblem?: (message: string) => void;
  probe?: boolean;
  form?: VisitorForm;
  /** Read the page as a visitor: no cookies, no latency. */
  visitor?: boolean;
}

/** Loads an address the way a tab does and prepares it for the frame. */
export async function loadDocument(
  input: Partial<SimRequest> & { url: string },
  options: DocumentOptions = {}
): Promise<LoadedDocument> {
  const url = new URL(input.url);
  let response: SimResponse;
  try {
    response = options.visitor
      ? await fetchFrom({ ...input, origin: 'visitor' })
      : await send({
          ...input,
          headers: {
            accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
            ...(options.referrer && { referer: options.referrer }),
            ...(options.referrer && input.method === 'POST' && { origin: new URL(options.referrer).origin }),
            ...input.headers
          }
        });
  } catch (error) {
    const srcdoc = unreachablePage(url.hostname, chromeError(error));
    return { kind: 'page', url: input.url, status: 0, srcdoc, title: url.hostname };
  }
  const location = headerOf(response, 'location');
  if (response.status >= 300 && response.status < 400 && location)
    return { kind: 'redirect', url: new URL(location, url).href };

  if (response.stream) {
    let body = '';
    for await (const text of response.stream) body += text;
    response = { ...response, body, stream: undefined };
  }
  const type = headerOf(response, 'content-type') ?? 'text/html';
  const attachment = /attachment/i.test(headerOf(response, 'content-disposition') ?? '');
  if (attachment || !/^(text|image)\/|json|javascript|xml/.test(type))
    return { kind: 'download', url: url.href, response };
  if (!/html/.test(type)) {
    const srcdoc = plainDocument(response.body, type, response.encoding);
    return { kind: 'page', url: url.href, status: response.status, srcdoc, title: '' };
  }

  const config: Omit<ShimConfig, 'assets' | 'hosts'> = {
    url: url.href,
    referrer: options.referrer ?? '',
    storage: options.visitor ? {} : localData(url.origin),
    session: options.session ?? {},
    cookies: options.visitor ? '' : cookieHeader(url.hostname, url.pathname, { script: true }),
    state: options.state ?? null,
    probe: options.probe,
    form: options.form
  };
  const { assemblePage } = await import('./html');
  const page = await assemblePage(response.body || errorPage(response.status, 'NO_RESPONSE', ''), config, {
    hosts: handledHosts(),
    assets: await assetPaths(url.hostname),
    load: async (target) => {
      try {
        const loaded = options.visitor
          ? { response: await fetchFrom({ url: target, origin: 'visitor' }) }
          : await request({ url: target, headers: { referer: url.href } });
        return loaded.response;
      } catch {
        return null;
      }
    },
    onProblem: options.onProblem ?? (() => undefined)
  });
  return { kind: 'page', url: url.href, status: response.status, ...page };
}

const ASSET = /\.(png|jpe?g|gif|webp|avif|svg|ico|bmp|woff2?|ttf|otf|mp3|wav|ogg|mp4|webm)$/i;

async function assetPaths(host: string): Promise<string[]> {
  const hosting = hostingFor(host);
  const volume = hosting?.deployment?.volume;
  if (!volume) return [];
  // A folder on a shared server is served as it is; a build has its own disk.
  const root = hosting.project.provider ? hosting.project.root : '';
  return (await vfs.tree(volume, root || '/'))
    .filter(({ type, path }) => type === 'file' && ASSET.test(path))
    .map(({ path }) => path.slice(root.length));
}

/** Answers a request made by a script on the page; `reply` posts back into the frame. */
export async function bridge(
  id: number,
  input: Partial<SimRequest> & { url: string },
  page: string,
  reply: (message: Record<string, unknown>) => void,
  signal: { aborted: boolean }
): Promise<void> {
  const { 'x-mw-dest': destination, ...headers } = input.headers ?? {};
  try {
    const { response, url } = await request({
      ...input,
      headers: { ...headers, origin: new URL(page).origin, referer: page },
      origin: input.origin ?? 'site'
    });
    if (signal.aborted) return;
    const { stream, ...rest } = response;
    const body = destination === 'script' ? (await import('./html')).pageScript(rest.body) : rest.body;
    const { 'set-cookie': _cookie, ...visible } = response.headers;
    reply({
      type: 'head',
      id,
      response: {
        ...rest,
        headers: visible,
        body,
        url,
        statusText: STATUS[response.status] ?? '',
        streaming: !!stream
      }
    });
    if (!stream) return;
    for await (const text of stream) {
      if (signal.aborted) return;
      reply({ type: 'chunk', id, text });
    }
    reply({ type: 'end', id });
  } catch (error) {
    const reason =
      error instanceof Error && error.message.startsWith('net::')
        ? error.message
        : `net::${chromeError(error)}`;
    reply({ type: 'failed', id, error: `${(input.method ?? 'GET').toUpperCase()} ${input.url} ${reason}` });
  }
}

const STATUS: Record<number, string> = {
  200: 'OK',
  201: 'Created',
  204: 'No Content',
  400: 'Bad Request',
  401: 'Unauthorized',
  402: 'Payment Required',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  409: 'Conflict',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout'
};

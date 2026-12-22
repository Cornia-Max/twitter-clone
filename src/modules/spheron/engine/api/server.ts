import { tryService } from '@/kernel/services';
import { restrictionOf } from '@/world/accounts';
import { SERVICE, team } from '../account';
import { keyOf } from '../keys';
import { ApiError, failure, json } from './errors';
import { ROUTES } from './routes';
import type { Unsubscribe } from '@/contracts/common';
import type { SimRequest, SimResponse } from '@/contracts/web';
import type { Route } from './routes';

const PAGE = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Spheron AI</title><link rel="icon" href="/favicon.ico"></head>
<body><noscript>You need to enable JavaScript to run this app.</noscript><div id="root"></div></body></html>`;

function match(route: Route, parts: string[]): string[] | null {
  const pattern = route.path.split('/').slice(1);
  if (pattern.length !== parts.length) return null;
  const ids: string[] = [];
  for (const [i, part] of pattern.entries()) {
    if (part === '*') ids.push(decodeURIComponent(parts[i]));
    else if (part !== parts[i]) return null;
  }
  return ids;
}

function readBody(body: string | null): Record<string, unknown> {
  if (!body?.trim()) return {};
  try {
    const value = JSON.parse(body) as unknown;
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // Answered below, like any other body that is no object.
  }
  throw new ApiError(400, 'bad_request', 'The request body is not valid JSON.');
}

async function answer(request: SimRequest, requestId: string): Promise<SimResponse> {
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const parts = url.pathname.replace(/\/+$/, '').split('/').slice(1);
  const known = ROUTES.flatMap((route) => {
    const ids = match(route, parts);
    return ids ? [{ route, ids }] : [];
  });
  // A fixed name wins over a placeholder: /api/volumes/regions is no volume.
  const hit = known
    .filter(({ route }) => route.method === method)
    .sort((a, b) => a.ids.length - b.ids.length)[0];
  const headers = Object.fromEntries(Object.entries(request.headers).map(([k, v]) => [k.toLowerCase(), v]));
  if (!hit?.route.open) {
    if (!headers.authorization)
      throw new ApiError(
        401,
        'authentication_required',
        'Authentication required. Send Authorization: Bearer <your-api-key>.'
      );
    if (!(await keyOf(headers.authorization)) || !team.get().id)
      throw new ApiError(
        401,
        'invalid_api_key',
        'Invalid API key. It is malformed, unknown, revoked or expired.'
      );
  }
  if (!hit) throw new ApiError(404, 'not_found', `Cannot ${method} ${url.pathname}`);
  const restriction = restrictionOf(SERVICE);
  if (restriction && method !== 'GET')
    throw new ApiError(403, 'account_restricted', `This account is restricted: ${restriction.reason}`);
  const result = await hit.route.run({ query: url.searchParams, body: readBody(request.body), ids: hit.ids });
  return json(result.status ?? 200, result.body, requestId);
}

export async function handleApi(request: SimRequest): Promise<SimResponse> {
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith('/api/'))
    return { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body: PAGE };
  const sent = Object.entries(request.headers).find(([name]) => name.toLowerCase() === 'x-request-id')?.[1];
  const requestId = sent && /^[\w.-]{8,64}$/.test(sent) ? sent : crypto.randomUUID();
  try {
    return await answer(request, requestId);
  } catch (error) {
    if (error instanceof ApiError) return failure(error, requestId);
    throw error;
  }
}

export const startApi = (): Unsubscribe[] => {
  const net = tryService('net');
  return net ? ['app.spheron.ai', 'console.spheron.network'].map((host) => net.handle(host, handleApi)) : [];
};

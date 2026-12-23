import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { accountNamed, namespaces } from '../me';
import { verify } from '../tokens';
import { bearer, callerOf, preflight, reply, serveModel } from './http';
import { listener, modelOf, settingsOf, settle, wake } from './life';
import { containerKey, isLoaded } from './runner';
import { endpoints, write } from './state';
import type { SimRequest, SimResponse } from '@/contracts/web';
import type { Call, Endpoint } from './state';

/** One line for one request that was made. */
function note(endpoint: Endpoint, call: Omit<Call, 'id'>): void {
  endpoints.set((s) => {
    const list = (s.calls[endpoint.id] ??= []);
    list.unshift({ id: newId('hfr'), ...call });
    if (list.length > 400) list.length = 300;
    const one = s.byId[endpoint.id];
    if (one) one.calls++;
  });
  write(
    endpoint.id,
    `${call.method} ${call.path} ${call.status} ${call.ms} ms, from ${call.from}${call.who ? ` (${call.who})` : ''}`,
    call.at
  );
}

type Entry = { ok: true; who: string | null } | { ok: false; status: number; error: string };
function admit(endpoint: Endpoint, secret: string): Entry {
  if (endpoint.access === 'public') return { ok: true, who: null };
  if (!secret) return { ok: false, status: 401, error: 'Unauthorized' };
  const token = verify(secret);
  if (!token) return { ok: false, status: 401, error: 'Unauthorized: this token is not valid.' };
  const mine = namespaces(accountNamed(token.owner)).some(
    (name) => name.toLowerCase() === endpoint.owner.toLowerCase()
  );
  if (endpoint.access === 'protected' && !mine)
    return { ok: false, status: 403, error: 'Forbidden: this token has no access to this endpoint.' };
  return { ok: true, who: token.owner };
}

const byHost = (host: string): Endpoint | undefined =>
  Object.values(endpoints.get().byId).find((one) => one.host === host);

/** https://<id>.<region>.<vendor>.endpoints.huggingface.cloud */
export async function answerEndpoint(request: SimRequest, inside = false): Promise<SimResponse> {
  settle();
  const url = new URL(request.url);
  const endpoint = byHost(url.host);
  if (!endpoint) return reply(404, { error: 'Not Found: there is no endpoint at this address.' });
  if (request.method === 'OPTIONS') return preflight();
  const path = url.pathname.replace(/(.)\/+$/, '$1');
  const at = clock.now();
  const seen = { at, method: request.method, path, from: inside ? 'the playground' : callerOf(request) };
  const turnAway = (status: number, body: unknown, headers?: Record<string, string>): SimResponse => {
    note(endpoint, { ...seen, status, ms: 0, who: null });
    return reply(status, body, headers);
  };
  const entry: Entry = inside ? { ok: true, who: endpoint.payer } : admit(endpoint, bearer(request));
  if (!entry.ok) return turnAway(entry.status, { error: entry.error });
  switch (endpoint.stage) {
    case 'paused':
      return turnAway(400, { error: 'Bad Request: Endpoint is paused, ask a maintainer to restart it' });
    case 'failed':
      return turnAway(400, { error: 'Bad Request: Endpoint is in error, check its log' });
    case 'scaledToZero':
      void wake(endpoint.id, 'call');
      return turnAway(
        503,
        { error: '503 Service Unavailable: the endpoint is waking up, try again in a moment' },
        { 'retry-after': '15' }
      );
    case 'pending':
    case 'initializing':
      return turnAway(
        503,
        { error: '503 Service Unavailable: the endpoint is starting' },
        { 'retry-after': '10' }
      );
  }
  const model = await modelOf(endpoint);
  if (!model)
    return turnAway(500, { error: `The repository ${endpoint.repository} cannot be read any more.` });
  endpoints.set((s) => {
    const one = s.byId[endpoint.id];
    if (one) one.lastCallAt = at;
  });
  const settings = settingsOf(endpoint);
  // The page was closed in between, or another model needed the memory.
  if (endpoint.kind === 'computes' && !isLoaded(containerKey(model, settings)))
    write(endpoint.id, 'The model is not in memory: loading it again for this request.', at);
  return serveModel(
    request,
    path,
    {
      model,
      settings,
      log: listener(endpoint.id)
    },
    endpoint.repository,
    request.origin === 'visitor' ? 'react' : 'live',
    ({ status, written, error }) => {
      if (error) write(endpoint.id, error, clock.now(), 'container');
      note(endpoint, {
        ...seen,
        status,
        ms: clock.now() - at,
        who: entry.who,
        tokensIn: written?.tokensIn,
        tokensOut: written?.tokensOut
      });
    }
  );
}

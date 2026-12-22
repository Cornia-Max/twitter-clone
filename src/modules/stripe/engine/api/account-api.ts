import { clock } from '@/kernel/clock';
import { API_VERSION, apiAccount, apiDispute, apiEndpoint, apiEvent, apiPayout } from '../api-objects';
import { acceptDispute, saveEvidence, submitEvidence } from '../disputes';
import { EVENT_TYPES, pendingFor } from '../events';
import { newToken } from '@/kernel/ids';
import { stripeId } from '../ids';
import { balance, payOut } from '../ledger';
import { dev, flows, getMerchant } from '../state';
import { cents, invalid, missingParam, notFound } from './errors';
import { bool, obj, str, strings } from './form';
import { page } from './page';
import type { Handler } from './context';
import type { Endpoint } from '../types';

export const account: Handler = () => apiAccount(getMerchant()!);

export const balanceNow: Handler = ({ live }) => {
  const now = balance(live);
  const row = (amount: number) => [{ amount, currency: 'usd', source_types: { card: amount } }];
  return {
    object: 'balance',
    available: row(now.availableCents),
    instant_available: row(Math.max(0, now.availableCents)),
    livemode: live,
    pending: row(now.pendingCents),
    refund_and_dispute_prefunding: { available: row(0), pending: row(0) }
  };
};

export const events: Handler = ({ params, live }, id) => {
  const all = dev.get().events;
  if (id) {
    const event = all.find((e) => e.id === id && e.live === live);
    if (!event) throw notFound('event', id);
    return apiEvent(event, Number(pendingFor(id)));
  }
  const type = str(params, 'type');
  const types = strings(params, 'types');
  return page(
    all.filter(
      (e) =>
        (!type || e.type === type || (type.endsWith('.*') && e.type.startsWith(type.slice(0, -1)))) &&
        (!types.length || types.includes(e.type))
    ),
    params,
    live,
    '/v1/events',
    (e) => apiEvent(e, Number(pendingFor(e.id))),
    (e) => e.at
  );
};

export function createEndpoint(
  live: boolean,
  input: { url: string; events: string[]; description?: string }
): Endpoint {
  const endpoint: Endpoint = {
    id: stripeId('we_1'),
    live,
    url: input.url,
    events: input.events,
    description: input.description,
    secret: newToken('whsec_', 32),
    enabled: true,
    createdAt: clock.now(),
    apiVersion: API_VERSION
  };
  dev.set((s) => void (s.endpoints[endpoint.id] = endpoint));
  return endpoint;
}

/** Why an address cannot receive webhooks, or null. */
export function endpointProblem(url: string, live: boolean): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'Invalid URL: An explicit scheme (such as https) must be provided.';
  }
  if (!/^https?:$/.test(parsed.protocol))
    return 'Invalid URL: An explicit scheme (such as https) must be provided.';
  if (/^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(parsed.host))
    return 'Invalid URL: URL must be publicly accessible.';
  if (live && parsed.protocol !== 'https:') return 'Invalid URL: Must be HTTPS in live mode.';
  return null;
}
const checkEvents = (wanted: string[]): string[] => {
  const known: readonly string[] = EVENT_TYPES;
  for (const [i, type] of wanted.entries())
    if (type !== '*' && !known.includes(type) && !/^[a-z_]+(\.[a-z_]+)+$/.test(type))
      throw invalid(`Invalid enabled_events[${i}]: ${type}`, `enabled_events[${i}]`);
  return wanted;
};

export const webhookEndpoints: Handler = ({ params, live, method }, id) => {
  const { endpoints } = dev.get();
  if (!id) {
    if (method === 'GET')
      return page(
        Object.values(endpoints).sort((a, b) => b.createdAt - a.createdAt),
        params,
        live,
        '/v1/webhook_endpoints',
        (e) => apiEndpoint(e)
      );
    const url = str(params, 'url');
    const wanted = strings(params, 'enabled_events');
    if (!url) throw missingParam('url');
    if (!wanted.length) throw missingParam('enabled_events');
    const problem = endpointProblem(url, live);
    if (problem) throw invalid(problem, 'url', 'url_invalid');
    if (Object.values(endpoints).filter((e) => e.live === live).length >= 16)
      throw invalid('You have reached the maximum of 16 test webhook endpoints.');
    return apiEndpoint(
      createEndpoint(live, { url, events: checkEvents(wanted), description: str(params, 'description') }),
      true
    );
  }
  const endpoint = endpoints[id];
  if (!endpoint || endpoint.live !== live) throw notFound('webhook_endpoint', id);
  if (method === 'DELETE') {
    dev.set((s) => void delete s.endpoints[id]);
    return { id, object: 'webhook_endpoint', deleted: true };
  }
  if (method === 'POST') {
    const url = str(params, 'url') ?? endpoint.url;
    const problem = endpointProblem(url, live);
    if (problem) throw invalid(problem, 'url', 'url_invalid');
    const wanted = strings(params, 'enabled_events');
    dev.set(
      (s) =>
        void Object.assign(s.endpoints[id], {
          url,
          events: wanted.length ? checkEvents(wanted) : endpoint.events,
          enabled: !(bool(params, 'disabled') ?? !endpoint.enabled)
        })
    );
  }
  return apiEndpoint(dev.get().endpoints[id]);
};

export const disputes: Handler = ({ params, live, method }, id, action) => {
  const all = flows.get().disputes;
  if (!id) return page(all, params, live, '/v1/disputes', apiDispute, (d) => d.openedAt);
  const dispute = all.find((d) => d.id === id && d.live === live);
  if (!dispute) throw notFound('dispute', id);
  if (action === 'close') acceptDispute(id);
  else if (method === 'POST') {
    if (dispute.status !== 'needs_response') throw invalid('This dispute is already closed or under review.');
    const evidence = Object.fromEntries(
      Object.entries(obj(params, 'evidence')).filter((e): e is [string, string] => typeof e[1] === 'string')
    );
    saveEvidence(id, { ...dispute.evidence, ...evidence });
    if (bool(params, 'submit') ?? true) submitEvidence(id);
  }
  return apiDispute(flows.get().disputes.find((d) => d.id === id)!);
};

export const payouts: Handler = ({ params, live, method }, id) => {
  const all = flows.get().payouts;
  if (id) {
    const payout = all.find((p) => p.id === id && p.live === live);
    if (!payout) throw notFound('payout', id);
    return apiPayout(payout);
  }
  if (method === 'GET') return page(all, params, live, '/v1/payouts', apiPayout, (p) => p.createdAt);
  const amount = cents(str(params, 'amount'), 'amount', 1);
  if (amount === undefined) throw missingParam('amount');
  const result = payOut(live, amount, str(params, 'method') === 'instant' ? 'instant' : 'standard');
  if (!result.ok) throw invalid(result.message, undefined, 'balance_insufficient');
  return apiPayout(result.payout);
};

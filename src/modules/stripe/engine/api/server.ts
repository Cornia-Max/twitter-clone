import { clock, DAY } from '@/kernel/clock';
import { bus } from '@/kernel/bus';
import { tryService } from '@/kernel/services';
import { API_VERSION } from '../api-objects';
import { findKey, maskKey, touchKey } from '../keys';
import { dev, getMerchant } from '../state';
import { stripeId } from '../ids';
import { account, balanceNow, disputes, events, payouts, webhookEndpoints } from './account-api';
import {
  activateIncomplete,
  checkoutSessions,
  customers,
  invoiceItems,
  invoices,
  subscriptions
} from './billing-api';
import { billing, coupons, paymentLinks, prices, products, promotionCodes } from './catalog-api';
import { ApiError, invalid } from './errors';
import { expand } from './expand';
import { decodeForm, strings } from './form';
import {
  balanceTransactions,
  charges,
  paymentIntents,
  paymentMethods,
  publishableOnly,
  refunds,
  tokens
} from './payments-api';
import { STRIPE_JS } from './stripe-js';
import type { SimRequest, SimResponse } from '@/contracts/web';
import type { JsonObject } from '../api-objects';
import type { ApiKey } from '../types';
import type { Context, Handler } from './context';

const ROUTES: Record<string, { run: Handler; scope: string; publishable?: boolean }> = {
  account: { run: account, scope: 'Balance' },
  accounts: { run: account, scope: 'Balance' },
  balance: { run: balanceNow, scope: 'Balance' },
  balance_transactions: { run: balanceTransactions, scope: 'Balance' },
  billing: { run: billing, scope: 'Meters' },
  charges: { run: charges, scope: 'Charges and Refunds' },
  checkout: { run: checkoutSessions, scope: 'Checkout Sessions' },
  coupons: { run: coupons, scope: 'Coupons' },
  customers: { run: customers, scope: 'Customers' },
  disputes: { run: disputes, scope: 'Disputes' },
  events: { run: events, scope: 'Events' },
  invoiceitems: { run: invoiceItems, scope: 'Invoices' },
  invoices: { run: invoices, scope: 'Invoices' },
  payment_intents: { run: paymentIntents, scope: 'PaymentIntents', publishable: true },
  payment_links: { run: paymentLinks, scope: 'Payment Links' },
  payment_methods: { run: paymentMethods, scope: 'PaymentMethods', publishable: true },
  payouts: { run: payouts, scope: 'Payouts' },
  prices: { run: prices, scope: 'Prices' },
  products: { run: products, scope: 'Products' },
  promotion_codes: { run: promotionCodes, scope: 'Coupons' },
  refunds: { run: refunds, scope: 'Charges and Refunds' },
  subscriptions: { run: subscriptions, scope: 'Subscriptions' },
  tokens: { run: tokens, scope: 'PaymentMethods', publishable: true },
  webhook_endpoints: { run: webhookEndpoints, scope: 'Webhook Endpoints' }
};

const unauthorized = (message: string, code?: string): ApiError =>
  new ApiError(401, { ...(code ? { code } : {}), message, type: 'invalid_request_error' });

/** The key from 'Bearer sk_…' or from curl's `-u sk_…:`. */
export function tokenOf(headers: Record<string, string>): string | undefined {
  const value = headers.authorization ?? '';
  if (/^bearer /i.test(value)) return value.slice(7).trim();
  if (/^basic /i.test(value))
    try {
      return atob(value.slice(6).trim()).split(':')[0];
    } catch {
      return undefined;
    }
  return undefined;
}

function authorize(headers: Record<string, string>, fallback?: string): ApiKey {
  const token = tokenOf(headers) ?? fallback;
  if (!token)
    throw unauthorized(
      "You did not provide an API key. You need to provide your API key in the Authorization header, using Bearer auth (e.g. 'Authorization: Bearer YOUR_SECRET_KEY'). See https://stripe.com/docs/api#authentication for details, or we can help at https://support.stripe.com/."
    );
  const key = findKey(token);
  if (key === 'expired') throw unauthorized(`Expired API Key provided: ${maskKey(token)}`, 'api_key_expired');
  if (!key || !getMerchant())
    throw unauthorized(
      `Invalid API Key provided: ${token.slice(0, 8)}${'*'.repeat(Math.max(0, Math.min(24, token.length - 12)))}${token.slice(-4)}`
    );
  return key;
}

function allowed(key: ApiKey, scope: string, method: string): boolean {
  if (key.kind !== 'restricted') return true;
  const level = key.scopes?.[scope] ?? 'none';
  return level === 'write' || (level === 'read' && method === 'GET');
}

const respond = (
  status: number,
  body: JsonObject,
  requestId: string,
  idempotencyKey?: string
): SimResponse => ({
  status,
  headers: {
    'content-type': 'application/json',
    server: 'nginx',
    'request-id': requestId,
    'stripe-version': API_VERSION,
    'access-control-allow-origin': '*',
    'access-control-expose-headers': 'Request-Id, Stripe-Manage-Version, X-Stripe-External-Auth-Required',
    ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
    'cache-control': 'no-cache, no-store'
  },
  body: JSON.stringify(body, null, 2)
});

/** Card data never reaches the logs. */
const redact = (body: string): string =>
  body.replace(/(card(?:%5B|\[)(?:number|cvc)(?:%5D|\])=)[^&]*/gi, '$1***');

export async function handleApi(request: SimRequest): Promise<SimResponse> {
  const requestId = stripeId('req_').slice(0, 18);
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS')
    return {
      status: 200,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, HEAD, PUT, PATCH, POST, DELETE',
        'access-control-allow-headers': '*'
      },
      body: ''
    };
  const headers = Object.fromEntries(Object.entries(request.headers).map(([k, v]) => [k.toLowerCase(), v]));
  const body = request.encoding === 'base64' && request.body ? atob(request.body) : (request.body ?? '');
  const params = { ...decodeForm(url.search.slice(1)), ...decodeForm(body) };
  const idempotencyKey = method === 'POST' ? headers['idempotency-key'] : undefined;
  let key: ApiKey | undefined;
  let response: SimResponse;
  try {
    key = authorize(headers, typeof params.key === 'string' ? params.key : undefined);
    touchKey(key.id);
    response = await answer({ key, method, url, params, body, headers, requestId, idempotencyKey });
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    response = respond(
      error.status,
      {
        error: {
          ...error.body,
          ...(key
            ? { request_log_url: `https://dashboard.stripe.com/${key.live ? '' : 'test/'}logs/${requestId}` }
            : {})
        }
      },
      requestId,
      idempotencyKey
    );
    if (idempotencyKey && key && error.status === 402) remember(key, idempotencyKey, url, body, response);
  }
  if (key) {
    const owner = key;
    dev.set((s) => {
      s.logs.unshift({
        id: requestId,
        live: owner.live,
        at: clock.now(),
        method,
        path: url.pathname,
        status: response.status,
        body: redact(body || url.search.slice(1)).slice(0, 4000),
        response: response.body.slice(0, 6000),
        origin: headers['user-agent'] ?? request.origin,
        keyId: owner.id
      });
      if (s.logs.length > 500) s.logs.length = 400;
    });
  }
  return response;
}

const memoryKey = (key: ApiKey, idempotencyKey: string): string =>
  `${key.live ? 'live' : 'test'}:${idempotencyKey}`;

function remember(key: ApiKey, idempotencyKey: string, url: URL, body: string, response: SimResponse): void {
  dev.set(
    (s) =>
      void (s.idempotency[memoryKey(key, idempotencyKey)] = {
        body: `${url.pathname}?${body}`,
        status: response.status,
        response: response.body,
        at: clock.now()
      })
  );
}

async function answer(input: {
  key: ApiKey;
  method: string;
  url: URL;
  params: Context['params'];
  body: string;
  headers: Record<string, string>;
  requestId: string;
  idempotencyKey?: string;
}): Promise<SimResponse> {
  const { key, method, url, params, body, headers, requestId, idempotencyKey } = input;
  const path = url.pathname.split('/').filter(Boolean);
  const route = path[0] === 'v1' ? ROUTES[path[1]] : undefined;
  if (!route)
    throw invalid(
      `Unrecognized request URL (${method}: ${url.pathname}). Please see https://stripe.com/docs or we can help at https://support.stripe.com/.`,
      undefined,
      undefined,
      404
    );
  if (
    key.kind === 'publishable' &&
    !(route.publishable && (method === 'POST' || path[1] === 'payment_intents'))
  )
    throw publishableOnly();
  if (!allowed(key, route.scope, method))
    throw new ApiError(403, {
      code: 'more_permissions_required_for_application',
      message: `The provided key '${maskKey(key.token)}' does not have the required permissions for this endpoint on account '${getMerchant()?.id}'. Having the '${route.scope}' permission would allow this request to continue.`,
      type: 'invalid_request_error'
    });
  if (idempotencyKey) {
    const known = dev.get().idempotency[memoryKey(key, idempotencyKey)];
    if (known && clock.now() - known.at < DAY) {
      if (known.body !== `${url.pathname}?${body}`)
        throw new ApiError(400, {
          message: `Keys for idempotent requests can only be used with the same parameters they were first used with. Try using a key other than '${idempotencyKey}' if you meant to execute a different request.`,
          type: 'idempotency_error'
        });
      const replay = respond(known.status, {}, requestId, idempotencyKey);
      return {
        ...replay,
        headers: { ...replay.headers, 'idempotent-replayed': 'true' },
        body: known.response
      };
    }
  }
  const context: Context = {
    live: key.live,
    key,
    method,
    path: path.slice(1),
    params,
    requestId,
    referer: headers.referer
  };
  const result = await route.run(context, path[2] ?? '', path[3]);
  if (path[1] === 'payment_intents' && typeof result.id === 'string') activateIncomplete(result.id);
  for (const wanted of strings(params, 'expand')) expand(result, wanted.split('.'));
  const response = respond(200, result, requestId, idempotencyKey);
  if (idempotencyKey) remember(key, idempotencyKey, url, body, response);
  return response;
}

const script = (body: string): SimResponse => ({
  status: 200,
  headers: {
    'content-type': 'text/javascript; charset=utf-8',
    'cache-control': 'max-age=60',
    'access-control-allow-origin': '*'
  },
  body
});

/** The network belongs to a module that may start after this one. */
export function startApi(): (() => void)[] {
  const stops: (() => void)[] = [];
  const serve = (): void => {
    const net = tryService('net');
    if (!net || stops.length > 1) return;
    stops.push(
      net.handle('api.stripe.com', handleApi),
      net.handle('js.stripe.com', async ({ url }) => {
        const { pathname } = new URL(url);
        return /^\/(v3|[a-z]+)(\/(stripe\.js)?)?$/.test(pathname)
          ? script(STRIPE_JS)
          : { status: 404, headers: { 'content-type': 'text/plain' }, body: 'Not Found' };
      })
    );
  };
  stops.push(bus.on('world.booted', serve));
  serve();
  return [() => stops.splice(0).forEach((stop) => stop())];
}

/** What the dashboard's shell runs: the same request a CLI would send, with the account's own secret key. */
export function callAsMerchant(live: boolean, method: string, path: string, form = ''): Promise<SimResponse> {
  const key = Object.values(dev.get().keys).find(
    (k) => k.live === live && k.kind === 'secret' && !k.expiresAt
  );
  const query = method === 'POST' || !form ? '' : `?${form}`;
  return handleApi({
    url: `https://api.stripe.com${path}${query}`,
    method,
    headers: { authorization: `Bearer ${key?.token ?? ''}`, 'user-agent': 'Stripe/v1 Dashboard-Shell' },
    body: method === 'POST' ? form : null,
    origin: 'app'
  });
}

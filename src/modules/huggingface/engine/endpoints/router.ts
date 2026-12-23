import { clock } from '@/kernel/clock';
import { getReal, peekReal } from '../../data/client';
import { verify } from '../tokens';
import { suggest } from './hardware';
import { bearer, bodyOf, failure, preflight, reply, serveModel } from './http';
import { isChatTask, lookUpAs } from './kinds';
import { ModelError } from './runner';
import { canAsk, spend } from './wallet';
import type { SimRequest, SimResponse } from '@/contracts/web';
import type { Answerer } from './kinds';
import type { Micro } from './state';

/** Inference Providers: who offers which model at which price is the real list of router.huggingface.co. */
const LIST = 'https://router.huggingface.co/v1/models';

export interface Offer {
  provider: string;
  name: string;
  /** Dollars for a million tokens. */
  input: number;
  output: number;
  context?: number;
  live: boolean;
}
interface Listed {
  data: {
    id: string;
    created?: number;
    owned_by?: string;
    providers?: {
      provider: string;
      provider_name?: string;
      status?: string;
      context_length?: number;
      pricing?: { input?: number; output?: number };
    }[];
  }[];
}
const offersIn = (listed: Listed | null, id: string): Offer[] =>
  (listed?.data.find((one) => one.id.toLowerCase() === id.toLowerCase())?.providers ?? [])
    .filter(({ pricing }) => pricing && typeof pricing.input === 'number')
    .map((one) => ({
      provider: one.provider,
      name: one.provider_name ?? one.provider,
      input: one.pricing?.input ?? 0,
      output: one.pricing?.output ?? 0,
      context: one.context_length,
      live: one.status !== 'error'
    }));
export const offersNow = (id: string): Offer[] => offersIn(peekReal<Listed>(LIST), id);
export const loadOffers = async (id: string): Promise<Offer[]> =>
  offersIn((await getReal<Listed>(LIST)).data, id);

/**
 * What a request costs. Providers take a price per token. Models nobody offers in reality are served like Hugging Face's
 * own service does it: by the second, at the price of the machine they fit on.
 */
export type Price = { offer: Offer } | { perSecond: number; machine: string } | { free: true };
export async function priceOf(model: Answerer, provider?: string): Promise<Price> {
  if (model.kind === 'computes') return { free: true };
  const offers = (await loadOffers(model.id)).filter(({ live }) => live);
  const offer =
    provider && !['auto', 'fastest', 'cheapest', 'preferred', 'hf-inference'].includes(provider)
      ? offers.find((one) => one.provider === provider)
      : provider === 'cheapest'
        ? [...offers].sort((a, b) => a.input + a.output - b.input - b.output)[0]
        : offers[0];
  if (offer) return { offer };
  if (offers.length && provider && provider !== 'hf-inference')
    throw new ModelError(400, `Model ${model.id} is not supported by provider ${provider}.`);
  const machine = suggest(model.bytes);
  return {
    perSecond: (machine?.usdPerHour ?? 40) / 3600,
    machine: machine ? `${machine.type} ${machine.size}` : 'nvidia-h200 x8'
  };
}
export const costOf = (price: Price, tokensIn: number, tokensOut: number, ms: number): Micro =>
  'offer' in price
    ? Math.round(tokensIn * price.offer.input + tokensOut * price.offer.output)
    : 'free' in price
      ? 0
      : Math.max(1, Math.round((ms / 1000) * price.perSecond * 1e6));

export const NO_CREDITS =
  'You have no credits for Inference Providers. Add credits or a payment method: https://huggingface.co/settings/billing';

/** Asks a model on somebody's account and pays for the answer. Used by the box on its page as well as by programs. */
export async function askRouter(
  request: SimRequest,
  username: string,
  model: Answerer,
  path: string,
  provider?: string
): Promise<SimResponse> {
  const price = await priceOf(model, provider);
  if (!('free' in price) && !canAsk(username)) throw new ModelError(402, NO_CREDITS);
  const at = clock.now();
  return serveModel(
    request,
    path,
    { model },
    model.id,
    request.origin === 'visitor' ? 'react' : 'live',
    ({ status, written }) => {
      if (status !== 200 || request.method !== 'POST') return;
      const micro = costOf(price, written?.tokensIn ?? 60, written?.tokensOut ?? 60, clock.now() - at);
      if (micro) spend(username, micro, { ref: `model:${model.id}`, label: model.id, units: 1 }, clock.now());
    }
  );
}

/** https://router.huggingface.co */
export async function answerRouter(request: SimRequest): Promise<SimResponse> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/(.)\/+$/, '$1');
  if (request.method === 'OPTIONS') return preflight();
  if (path === '/v1/models' && request.method === 'GET') {
    const { data } = await getReal<Listed>(LIST);
    return data ? reply(200, data) : reply(503, { error: 'The list of models cannot be reached right now.' });
  }
  const token = verify(bearer(request));
  if (!token) return reply(401, { error: 'Invalid username or password.' });
  if (token.role === 'fine-grained' && !token.scopes?.some((scope) => scope.startsWith('inference')))
    return reply(403, {
      error: `This authentication method does not have sufficient permissions to call Inference Providers on behalf of user ${token.owner}`
    });
  try {
    // /hf-inference/models/<owner>/<name>[/v1/chat/completions], /<provider>/v1/chat/completions, /v1/chat/completions
    const direct = /^\/hf-inference\/models\/(.+?)(\/v1\/(?:chat\/)?completions|\/pipeline\/[\w-]+)?$/.exec(
      path
    );
    let id = direct?.[1];
    let provider: string | undefined;
    let route = direct ? (direct[2]?.startsWith('/v1') ? direct[2] : '/') : path;
    if (!direct) {
      const [, first, rest] = /^\/([\w-]+)(\/v1\/(?:chat\/)?completions)$/.exec(path) ?? [];
      if (first && first !== 'v1' && rest) {
        provider = first;
        route = rest;
      }
      if (!/^\/v1\/(chat\/)?completions$/.test(route)) return reply(404, { error: 'Not Found' });
      const name = bodyOf(request)?.model;
      if (typeof name !== 'string')
        return reply(400, { error: { message: 'model is required', type: 'invalid_request_error' } });
      const [repository, suffix] = name.split(':');
      id = repository;
      provider = suffix ?? provider;
    }
    const found = await lookUpAs(decodeURIComponent(id ?? ''), token.owner);
    if (!found.ok)
      return found.status === 403
        ? reply(403, { error: found.error })
        : reply(direct ? 404 : 400, {
            error: direct
              ? 'Not Found'
              : {
                  message: `The requested model '${id}' does not exist`,
                  type: 'invalid_request_error',
                  param: 'model',
                  code: 'model_not_found'
                }
          });
    return await askRouter(request, token.owner, found.model, route, provider);
  } catch (error) {
    return failure(error);
  }
}

/** For questions about a model: who would answer it. As the Hub's API lists it. */
export const providersFor = (
  model: Answerer
): { provider: string; providerId: string; status: 'live'; task: string }[] => {
  const task = isChatTask(model.task) && model.chat ? 'conversational' : model.task;
  const offers = offersNow(model.id).map(({ provider }) => provider);
  return (offers.length ? offers : ['hf-inference']).map((provider) => ({
    provider,
    providerId: model.id,
    status: 'live',
    task
  }));
};

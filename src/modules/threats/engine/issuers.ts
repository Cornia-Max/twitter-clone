import { tryService } from '@/kernel/services';
import { masked } from '@/world/key-shapes';
import { publicHalf } from './secrets';
import type { Unsubscribe } from '@/contracts/common';
import type { KeyIssuer } from '@/contracts/security';
import type { SimResponse } from '@/contracts/web';

/* Who can say what a found key is good for. Keys nobody here has issued are left alone: they may be real. */

const extra = new Map<string, KeyIssuer>();

export function addIssuer(issuer: KeyIssuer): Unsubscribe {
  extra.set(issuer.id, issuer);
  return () => {
    if (extra.get(issuer.id) === issuer) extra.delete(issuer.id);
  };
}

/**
 * A request with somebody's key, only ever to an API that lives in this world. The first question carries no key: what
 * the real internet answers says that it was not sent.
 */
export async function askApi(
  base: string,
  path: string,
  secret: string,
  init: { method?: string; body?: string; headers?: Record<string, string> } = {}
): Promise<SimResponse | null> {
  const net = tryService('net');
  if (!net) return null;
  try {
    const probe = await net.fetch({ url: `${base}/`, method: 'POST', origin: 'visitor' });
    if (probe.headers['x-mirrorworld']) return null;
    return await net.fetch({
      url: `${base}${path}`,
      method: init.method ?? 'GET',
      headers: { authorization: `Bearer ${secret}`, 'user-agent': 'python-requests/2.32.3', ...init.headers },
      body: init.body ?? null,
      origin: 'visitor'
    });
  } catch {
    return null;
  }
}

const works = async (base: string, path: string, secret: string): Promise<boolean> =>
  (await askApi(base, path, secret))?.status === 200;

export const SPHERON = 'https://app.spheron.ai';
export const STRIPE = 'https://api.stripe.com';

const BUILT_IN: KeyIssuer[] = [
  {
    id: 'huggingface',
    name: 'Hugging Face',
    looksLike: /^hf_[A-Za-z]{34}$/,
    check: async (secret) => {
      const known = tryService('hub')?.verifyToken(secret);
      return known
        ? {
            label: `the Hugging Face token of ${known.username}`,
            can: known.role === 'write' ? ['read', 'write'] : ['read']
          }
        : null;
    }
  },
  {
    id: 'spheron',
    name: 'Spheron',
    looksLike: /^sai_pk_[a-f0-9]{64}$/,
    check: async (secret) =>
      (await works(SPHERON, '/api/deployments', secret))
        ? { label: 'a Spheron API key', can: ['read', 'write', 'spend'] }
        : null
  },
  {
    id: 'stripe',
    name: 'Stripe',
    looksLike: /^[sr]k_live_[A-Za-z0-9]{24,}$/,
    check: async (secret) =>
      tryService('billing')?.ready() && (await works(STRIPE, '/v1/customers?limit=1', secret))
        ? { label: 'the live Stripe key', can: ['read', 'write'] }
        : null
  },
  {
    id: 'ssh',
    name: 'SSH',
    looksLike: /BEGIN OPENSSH PRIVATE KEY/,
    check: async (secret) => {
      const half = publicHalf(secret);
      const open = half
        ? tryService('compute')
            ?.machines()
            .find((m) => m.authorizedKeys?.some((line) => line.split(/\s+/)[1] === half))
        : undefined;
      return open ? { label: `the SSH key of ${open.name}`, can: ['read', 'write', 'spend'] } : null;
    },
    revoke: (secret) => {
      const half = publicHalf(secret);
      const cloud = tryService('cloud');
      if (!half || !cloud) return false;
      for (const { id, authorizedKeys = [] } of tryService('compute')?.machines() ?? [])
        if (authorizedKeys.some((line) => line.split(/\s+/)[1] === half))
          cloud.setAuthorizedKeys(
            id,
            authorizedKeys.filter((line) => line.split(/\s+/)[1] !== half)
          );
      return true;
    }
  }
];

const all = (): KeyIssuer[] => [...extra.values(), ...BUILT_IN.filter(({ id }) => !extra.has(id))];
export const issuerOf = (id: string): KeyIssuer | undefined => all().find((issuer) => issuer.id === id);

export async function whatItOpens(
  secret: string
): Promise<{ issuer: KeyIssuer; label: string; can: ('read' | 'write' | 'spend')[] } | null> {
  for (const issuer of all()) {
    if (!issuer.looksLike.test(secret)) continue;
    const good = await Promise.resolve(issuer.check(secret)).catch(() => null);
    if (good) return { issuer, label: `${good.label} (${masked(secret)})`, can: good.can };
  }
  return null;
}

/** Machine an SSH key opens. */
export const machineFor = (secret: string): string | undefined => {
  const half = publicHalf(secret);
  return tryService('compute')
    ?.machines()
    .find((m) => half && m.authorizedKeys?.some((line) => line.split(/\s+/)[1] === half))?.id;
};

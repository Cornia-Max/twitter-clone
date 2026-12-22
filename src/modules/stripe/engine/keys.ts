import { clock, DAY, HOUR } from '@/kernel/clock';
import { newToken } from '@/kernel/ids';
import { stripeId } from './ids';
import { dev, getMerchant } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { ApiKey } from './types';

/** What a restricted key can be limited to. */
export const RESOURCES = [
  'Balance',
  'Charges and Refunds',
  'Customers',
  'Events',
  'PaymentIntents',
  'PaymentMethods',
  'Payouts',
  'Products',
  'Disputes',
  'Coupons',
  'Invoices',
  'Prices',
  'Subscriptions',
  'Meters',
  'Checkout Sessions',
  'Payment Links',
  'Webhook Endpoints'
] as const;

export function createKey(
  live: boolean,
  kind: ApiKey['kind'],
  name: string,
  scopes?: ApiKey['scopes']
): ApiKey {
  const prefix = { publishable: 'pk', secret: 'sk', restricted: 'rk' }[kind];
  const account = getMerchant()?.id.slice(6) ?? '';
  const key: ApiKey = {
    id: stripeId('key_1'),
    live,
    kind,
    name,
    token: newToken(`${prefix}_${live ? 'live' : 'test'}_51${account}`, 82),
    createdAt: clock.now(),
    scopes
  };
  dev.set((s) => void (s.keys[key.id] = key));
  return key;
}

/** Every account starts with one pair per mode. */
export function createStandardKeys(live: boolean): void {
  createKey(live, 'publishable', 'Publishable key');
  createKey(live, 'secret', 'Secret key');
}

export const keysOf = (live: boolean): ApiKey[] =>
  Object.values(dev.get().keys)
    .filter((k) => k.live === live && (!k.expiresAt || k.expiresAt > clock.now()))
    .sort((a, b) => a.createdAt - b.createdAt);

export function findKey(token: string): ApiKey | 'expired' | undefined {
  const key = Object.values(dev.get().keys).find((k) => k.token === token);
  return key?.expiresAt && key.expiresAt <= clock.now() ? 'expired' : key;
}

export function touchKey(id: Id): void {
  const at = clock.now();
  const last = dev.get().keys[id]?.lastUsedAt ?? 0;
  if (at - last > 60_000) dev.set((s) => void (s.keys[id].lastUsedAt = at));
}

export const markRevealed = (id: Id): void => dev.set((s) => void (s.keys[id].revealed = true));

/** Replaces a key; the old one keeps working for a while when asked to. */
export function rotateKey(id: Id, keepFor: Ms): ApiKey | undefined {
  const old = dev.get().keys[id];
  if (!old) return undefined;
  expireKey(id, clock.now() + keepFor);
  return createKey(old.live, old.kind, old.name, old.scopes);
}
export const expireKey = (id: Id, at: Ms = clock.now()): void =>
  dev.set((s) => void (s.keys[id].expiresAt = at));

export const ROTATION_CHOICES: { label: string; ms: Ms }[] = [
  { label: 'now', ms: 0 },
  { label: 'in 1 hour', ms: HOUR },
  { label: 'in 24 hours', ms: DAY },
  { label: 'in 3 days', ms: 3 * DAY },
  { label: 'in 7 days', ms: 7 * DAY }
];

/** 'sk_live_...4eC3', as the dashboard shows it. */
export const maskKey = (token: string): string => `${token.slice(0, 8)}...${token.slice(-4)}`;

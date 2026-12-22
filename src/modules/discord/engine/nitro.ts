import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { cancelSubscription, subscribe } from '@/world/money';
import './events';
import { systemLine } from './messages';
import { me, mine, myId, serverOf, setMe, setServer } from './state';
import type { NitroTier } from './types';
import type { Cents, Id, Unsubscribe } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';

export interface Plan {
  tier: Exclude<NitroTier, 'none'>;
  name: string;
  month: Cents;
  year: Cents;
  perks: string[];
}
export const PLANS: Plan[] = [
  {
    tier: 'basic',
    name: 'Nitro Basic',
    month: 299,
    year: 2999,
    perks: ['50MB uploads', 'Custom emoji anywhere', 'Special Nitro badge on your profile']
  },
  {
    tier: 'nitro',
    name: 'Nitro',
    month: 999,
    year: 9999,
    perks: [
      '500MB uploads',
      'Custom emoji anywhere',
      'Longer messages, up to 4,000 characters',
      'Profile banner and colour',
      '30% off extra Boosts and 2 free Boosts'
    ]
  }
];
export const BOOST_PRICE: Cents = 499;
export const boostPrice = (): Cents => (me().nitro.tier === 'nitro' ? 349 : BOOST_PRICE);

export type Bought = { ok: true } | { ok: false; message: string };

export function buyNitro(tier: Plan['tier'], interval: 'month' | 'year', source: PaySource): Bought {
  const plan = PLANS.find((p) => p.tier === tier);
  if (!plan) return { ok: false, message: 'Unknown plan.' };
  const result = subscribe({
    merchant: 'Discord',
    plan: plan.name,
    amountCents: plan[interval],
    interval,
    source,
    category: 'software',
    ref: `discord:nitro:${myId()}`
  });
  if (!result.ok) return result;
  const before = me().nitro.subscriptionId;
  const now = clock.now();
  setMe((m) => {
    m.nitro = { tier, subscriptionId: result.subscription.id, since: m.nitro.since ?? now };
    if (tier === 'nitro' && !m.boosts.some(({ subscriptionId }) => subscriptionId === undefined))
      m.boosts.push({ id: newId('boost'), since: now }, { id: newId('boost'), since: now });
  });
  if (before) cancelSubscription(before);
  return { ok: true };
}
export function cancelNitro(): void {
  const { subscriptionId } = me().nitro;
  if (subscriptionId) cancelSubscription(subscriptionId);
}

export function buyBoosts(count: number, source: PaySource): Bought {
  const result = subscribe({
    merchant: 'Discord',
    plan: `${count} Server Boost${count > 1 ? 's' : ''}`,
    amountCents: boostPrice() * count,
    interval: 'month',
    source,
    category: 'software',
    ref: `discord:boost:${myId()}`
  });
  if (!result.ok) return result;
  const now = clock.now();
  setMe((m) => {
    for (let i = 0; i < count; i++)
      m.boosts.push({ id: newId('boost'), subscriptionId: result.subscription.id, since: now });
  });
  return { ok: true };
}
export const freeBoosts = (): number => me().boosts.filter(({ serverId }) => !serverId).length;

/** Puts one of the player's boosts on a server. */
export function boostServer(serverId: Id): boolean {
  const boost = me().boosts.find((b) => !b.serverId);
  const server = serverOf(serverId);
  if (!boost || !server) return false;
  setMe((m) => {
    const mineOne = m.boosts.find(({ id }) => id === boost.id);
    if (mineOne) mineOne.serverId = serverId;
  });
  setServer(serverId, (s) => void s.boosts.push({ byId: myId(), at: clock.now() }));
  if (server.systemChannelId) systemLine(server.systemChannelId, 'boost', myId());
  return true;
}

/** A plan that is no longer paid for takes its perks and boosts along. */
function ended(subscriptionId: Id): void {
  for (const [accountId, saved] of Object.entries(mine.get().byId)) {
    const nitro = saved.nitro.subscriptionId === subscriptionId;
    const gone = saved.boosts.filter(
      (boost) => boost.subscriptionId === subscriptionId || (nitro && !boost.subscriptionId)
    );
    if (!nitro && !gone.length) continue;
    setMe((m) => {
      if (nitro) m.nitro = { tier: 'none' };
      m.boosts = m.boosts.filter(({ id }) => !gone.some((boost) => boost.id === id));
    }, accountId);
    for (const { serverId } of gone)
      if (serverId)
        setServer(serverId, (s) => {
          const at = s.boosts.findIndex(({ byId }) => byId === accountId);
          if (at >= 0) s.boosts.splice(at, 1);
        });
  }
}

export function startNitro(): Unsubscribe[] {
  return [
    bus.on('money.subscription', ({ subscription, event }) => {
      if (subscription.merchant !== 'Discord' || event !== 'canceled') return;
      // What is paid for stays until the end of the period; what bounced ends now.
      if (subscription.nextAt > clock.now() && !subscription.failedAttempts)
        schedule('discord.lapse', { subscriptionId: subscription.id }, { at: subscription.nextAt });
      else ended(subscription.id);
    }),
    onTask('discord.lapse', ({ subscriptionId }) => ended(subscriptionId))
  ];
}

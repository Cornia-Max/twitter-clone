import { bus } from '@/kernel/bus';
import { rng } from '@/kernel/rng';
import { schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { FAILURES, personaCard } from './cards';
import { expireKey, findKey, rotateKey } from './keys';
import { addToDay } from './ledger';
import { newPayment } from './payments';
import { flows, getMerchant } from './state';
import type { Ms } from '@/contracts/common';
import type { Payment } from './types';

/* What attackers do to the player's account, as Stripe sees it: stolen cards tried out by the hundred, leaked keys. */

/** Beyond this many of one wave only the number is kept. */
const MOST_ROWS = 120;

let testedAt: Ms = 0;

function writeDownFailures({ count, amountCents, at }: { count: number; amountCents: number; at: Ms }): void {
  testedAt = at;
  const year = new Date(at).getFullYear();
  const rows = Array.from({ length: Math.min(count, MOST_ROWS) }, (_, i): Payment => {
    const seed = `tested:${at}:${i}`;
    const r = rng(seed);
    const blocked = r.chance(0.4);
    const country = r.pick(['US', 'US', 'US', 'BR', 'FR', 'IN', 'MX']);
    const payment = newPayment(
      {
        live: true,
        amountCents,
        description: 'Payment link',
        email: `${r.pick(['j', 'mk', 'ax', 'tr', 'lo'])}${r.int(1000, 99_999)}@${r.pick(['outlook.com', 'gmail.com', 'proton.me'])}`,
        card: personaCard(seed, country, year),
        at: at - r.int(1, 540) * 1000,
        risk: blocked ? r.int(76, 98) : r.int(52, 74)
      },
      blocked ? 'blocked' : 'failed'
    );
    const reasons = ['declined', 'insufficient_funds', 'cvc', 'expired'] as const;
    return { ...payment, failure: FAILURES[blocked ? 'blocked' : r.pick([...reasons])] };
  });
  flows.set((s) => {
    s.payments = [...rows, ...s.payments].sort((a, b) => b.at - a.at);
    addToDay(s, at, true, { failed: count });
  });
}

export function startGuards(): (() => void)[] {
  const stops: (() => void)[] = [];
  const register = (): void => {
    const security = tryService('security');
    if (!security || stops.length) return;
    stops.push(
      security.checkout({ failedAttempts: writeDownFailures }),
      security.issuer({
        id: 'stripe',
        name: 'Stripe',
        looksLike: /^[sr]k_live_[A-Za-z0-9]{24,}$/,
        check: async (secret) => {
          const key = findKey(secret);
          if (!key || key === 'expired' || getMerchant()?.status !== 'active') return null;
          return {
            label: key.kind === 'secret' ? 'the live Stripe key' : `the restricted Stripe key "${key.name}"`,
            can: ['read', 'write']
          };
        },
        revoke: (secret) => {
          const key = findKey(secret);
          if (!key || key === 'expired') return false;
          // An account without a secret key could not take money at all: its place is taken by a new one.
          if (key.kind === 'secret') rotateKey(key.id, 0);
          else expireKey(key.id);
          return true;
        }
      })
    );
  };
  register();
  return [
    bus.on('world.booted', register),
    // The few stolen cards that went through belong to people who will see it on their statement.
    bus.on('stripe.sold', ({ payments, at }) => {
      if (at !== testedAt) return;
      const r = rng(`stolen:${at}`);
      for (const { id: paymentId } of payments)
        schedule('stripe.stolen', { paymentId }, { at: at + r.float(2, 26) * 86_400_000 });
    }),
    () => stops.splice(0).forEach((stop) => stop())
  ];
}

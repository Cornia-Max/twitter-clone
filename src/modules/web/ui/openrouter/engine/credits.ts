import { clock, DAY, HOUR } from '@/kernel/clock';
import { currentAccount } from '@/world/accounts';
import { deliverEmail, greeting } from '@/world/comms';
import { setMethodOnFile } from '@/world/methods';
import { charge, usd } from '@/world/money';
import { net } from '../../../engine';
import { refundAbility } from '../../shared/refunds';
import { startHelp } from '../../shared/support';
import { handleApi } from './api';
import { startConnect } from './connect';
import { balanceOf, exact, openrouter, SERVICE } from './state';
import type { Ability } from '@/contracts/actors';
import type { PaySource } from '@/contracts/money';
import type { Cents, Unsubscribe } from '@/contracts/common';

export const SUPPORT = 'openrouter.support';
export const LEAST = 5;
export const MOST = 25_000;

/** 5.5% on every purchase, at least 80 cents. */
export const feeFor = (credits: number): Cents => Math.max(80, Math.round(credits * 100 * 0.055));

export function buyCredits(credits: number, source: PaySource): string | null {
  const account = currentAccount(SERVICE);
  if (!account) return 'Sign in first.';
  if (!(credits >= LEAST && credits <= MOST))
    return `Choose an amount between $${LEAST} and $${MOST.toLocaleString('en-US')}.`;
  const fee = feeFor(credits);
  const total = Math.round(credits * 100) + fee;
  const paid = charge({
    source,
    amountCents: total,
    merchant: 'OpenRouter',
    memo: `${usd(Math.round(credits * 100))} in credits`,
    category: 'software',
    ref: 'openrouter:credits'
  });
  if (!paid.ok) return paid.message;
  setMethodOnFile(SERVICE, source);
  const at = clock.now();
  openrouter.set((s) => {
    const wallet = (s.wallets[account.id] ??= { bought: 0, used: 0 });
    wallet.bought = exact(wallet.bought + credits);
    s.purchases.unshift({ txnId: paid.txn.id, owner: account.id, at, usd: credits });
  });
  deliverEmail({
    from: { name: 'OpenRouter, Inc', email: 'receipts@openrouter.ai' },
    brand: 'openrouter',
    subject: `Your receipt from OpenRouter, Inc`,
    text: `${greeting()}

Thank you for your purchase.

OpenRouter credits: ${usd(Math.round(credits * 100))}
Service fee: ${usd(fee)}
Total: ${usd(total)}

Unused credits can be refunded within 24 hours. They expire one year after the purchase.`,
    category: 'updates'
  });
  return null;
}

function facts(): string {
  const account = currentAccount(SERVICE);
  if (!account) return 'The writer has no OpenRouter account.';
  const { keys, generations, purchases, wallets } = openrouter.get();
  const now = clock.now();
  const recent = generations.filter((g) => g.owner === account.id && now - g.at < 7 * DAY);
  return [
    `Account ${account.email}, since ${new Date(account.createdAt).toDateString()}.`,
    `Credits bought $${(wallets[account.id]?.bought ?? 0).toFixed(2)}, left $${balanceOf(account.id).toFixed(4)}.`,
    ...purchases
      .filter((p) => p.owner === account.id)
      .slice(0, 5)
      .map((p) => `Bought $${p.usd} on ${new Date(p.at).toUTCString()} (payment ${p.txnId})`),
    ...Object.values(keys)
      .filter((k) => k.owner === account.id)
      .slice(0, 8)
      .map(
        (k) =>
          `Key "${k.name.slice(0, 60)}" ${k.label}: ${k.disabled ? 'disabled' : 'active'}, used $${k.usedUsd.toFixed(4)}, limit ${k.limitUsd === null ? 'none' : `$${k.limitUsd} ${k.reset ?? 'in total'}`}`
      ),
    `Last 7 days: ${recent.length} requests, $${recent.reduce((sum, g) => sum + g.costUsd, 0).toFixed(4)}.`
  ].join('\n');
}

export const startOpenRouter = (): Unsubscribe[] => [
  net.handle('openrouter.ai', handleApi),
  ...startConnect(),
  startHelp({
    desk: {
      id: SUPPORT,
      org: 'OpenRouter',
      service: SERVICE,
      addresses: ['support@openrouter.ai', 'receipts@openrouter.ai', 'openrouter.ai'],
      role: 'support of OpenRouter, a router for AI models of many companies. A small team of engineers: brief, friendly, precise. Looks at the credits, keys and limits of the account first. Unused credits can be refunded within 24 hours of the purchase, the service fee and used credits never. What a model answers is the business of its maker.',
      facts,
      abilities: () => {
        const owner = currentAccount(SERVICE)?.id;
        const { purchases } = openrouter.get();
        const ability = refundAbility({
          merchant: 'OpenRouter',
          match: (t) => {
            const bought = purchases.find((p) => p.txnId === t.id);
            return !!bought && bought.owner === owner && balanceOf(bought.owner) >= bought.usd;
          },
          days: 1,
          rule: 'Only credits that are still unused, within 24 hours of the purchase. The credits are taken back.',
          after: (t) =>
            openrouter.set((s) => {
              const bought = s.purchases.find((p) => p.txnId === t.id);
              if (!bought) return;
              s.wallets[bought.owner].bought = exact(s.wallets[bought.owner].bought - bought.usd);
              s.purchases = s.purchases.filter((p) => p !== bought);
            })
        });
        const list: Ability[] = ability ? [ability] : [];
        if (owner)
          list.push({
            id: 'goodwill_credits',
            what: 'put free credits on the account: for a request that failed and was charged, for an outage, or as a small push for a project you like. amount: dollars, at most 25. Once within a month.',
            allow: ({ amount = 0 }) =>
              amount <= 0 || amount > 25
                ? 'between 1 and 25 dollars'
                : clock.now() - (openrouter.get().goodwillAt[owner] ?? 0) < 30 * DAY
                  ? 'they got some within the last month'
                  : true,
            run: ({ amount = 5 }) => {
              openrouter.set((s) => {
                const wallet = (s.wallets[owner] ??= { bought: 0, used: 0 });
                wallet.bought = exact(wallet.bought + amount);
                s.goodwillAt[owner] = clock.now();
              });
              return `OpenRouter added $${amount} in free credits.`;
            }
          });
        return list;
      }
    },
    situation: (now) => `A support conversation on openrouter.ai, ${new Date(now).toUTCString()}.`,
    delay: () => [2 * HOUR, 36 * HOUR]
  })
];

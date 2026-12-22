import { clock } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { deliverEmail, greeting } from '@/world/comms';
import { setMethodOnFile } from '@/world/methods';
import { charge, refund, usd } from '@/world/money';
import { feeFor, namecheap, priceFor, REGISTRAR, SERVICE, totals } from './state';
import type { PaySource } from '@/contracts/money';
import type { Order } from './state';

/** Order numbers of the shop are plain numbers. */
const orderId = (): string => String(100_000_000 + (Math.floor(clock.now() / 1000) % 100_000_000));

/**
 * Pays the whole cart once and registers the domains. A name somebody else took in the meantime is paid back.
 * Throws with the bank's message when the payment is declined; the cart stays as it is then.
 */
export async function placeOrder(source: PaySource): Promise<Order> {
  const web = service('web');
  const cart = namecheap.get().cart;
  if (!cart.length) throw new Error('Your cart is empty.');
  for (const item of cart) {
    const quote = await web.checkDomain(item.name, REGISTRAR);
    if (!quote.available) throw new Error(`${item.name} is no longer available. Remove it from your cart.`);
  }
  const { fee, total } = totals(cart);
  const id = orderId();
  const paid = charge({
    source,
    amountCents: total,
    merchant: REGISTRAR,
    memo: `Order ${id}`,
    category: 'domains',
    ref: `namecheap:${id}`
  });
  if (!paid.ok) throw new Error(paid.message);
  setMethodOnFile(SERVICE, source);

  let back = 0;
  const lines: Order['lines'] = [];
  for (const item of cart) {
    const cents = priceFor(item);
    const text = `${item.years} ${item.years === 1 ? 'year' : 'years'} registration`;
    try {
      const domain = await web.registerDomain(item.name, {
        registrar: REGISTRAR,
        years: item.years,
        autoRenew: false,
        privacy: item.privacy
      });
      if (item.autoRenew) web.updateDomain(domain.id, { autoRenew: true }, source);
      lines.push({ name: item.name, text, cents });
    } catch (error) {
      back += cents + feeFor(item.name, item.years);
      lines.push({ name: item.name, text, cents, failed: error instanceof Error ? error.message : 'Failed' });
    }
  }
  if (back) refund(paid.txn.id, back);
  const order: Order = { id, at: clock.now(), lines, feeCents: fee, totalCents: total, refundedCents: back };
  namecheap.set((s) => {
    s.orders.unshift(order);
    s.cart = [];
  });
  deliverEmail({
    from: { name: 'Namecheap', email: 'support@namecheap.com' },
    brand: 'namecheap',
    subject: `Namecheap Order Summary (Order# ${id})`,
    text: `${greeting()}

Thank you for your order. Here is what you bought.

Order number: ${id}
Date: ${new Date(order.at).toLocaleDateString('en-US', { dateStyle: 'long' })}

${lines.map((l) => `${l.name}, ${l.text}: ${usd(l.cents)}${l.failed ? ' (not registered, paid back)' : ''}`).join('\n')}
ICANN fee: ${usd(fee)}
Total: ${usd(total)}${back ? `\nPaid back: ${usd(back)}` : ''}

Manage your domains: https://ap.www.namecheap.com/domains/list/`,
    category: 'updates'
  });
  return order;
}

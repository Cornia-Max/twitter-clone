import { clock } from '@/kernel/clock';
import { charge, resolveSource, usd } from '@/world/money';
import { deliverEmail } from '@/world/comms';
import { getActor } from '@/world/actors';
import { legalName, paid, pay } from '@/world/pay';
import type { PaySource } from '@/contracts/money';

/* Payment pages of other people: their business, the player's card. */

const paying = new Set<string>();

/** Pays the page of somebody else once. Returns what went wrong, or null. */
export function payTheirPage(slug: string, source: PaySource | undefined, email: string): string | null {
  const ask = pay.get().asks[slug];
  const actor = getActor(ask?.actorId ?? '');
  if (!ask || !actor) return 'This page is no longer available.';
  if (ask.paid) return 'This has already been paid.';
  if (!source || !ask.amountCents || paying.has(slug)) return 'Choose a card to pay with.';
  paying.add(slug);
  try {
    const name = legalName(actor);
    const { account } = resolveSource(source);
    const result = charge({
      source,
      amountCents: ask.amountCents,
      merchant: name,
      memo: ask.what || undefined,
      category: 'other',
      ref: `stripe-page:${slug}`
    });
    if (!result.ok)
      return result.reason === 'insufficient_funds'
        ? 'Your card has insufficient funds. Try a different card.'
        : 'Your card was declined. Try a different card.';
    const at = clock.now();
    paid({
      id: `stripe-page:${slug}`,
      actorId: actor.id,
      cents: ask.amountCents,
      way: ask.way,
      key: slug,
      business: account?.owner === 'business',
      at
    });
    if (email)
      deliverEmail({
        from: { name: `${name} via Stripe`, email: 'receipts@stripe.com' },
        subject: `Your receipt from ${name}${ask.number ? ` #${ask.number}` : ''}`,
        text: `Receipt from ${name}\n\nAmount paid: ${usd(ask.amountCents)}${ask.what ? `\nFor: ${ask.what}` : ''}\n\nIf you have any questions, contact ${name}.`,
        category: 'updates',
        brand: 'stripe',
        at
      });
    return null;
  } finally {
    paying.delete(slug);
  }
}

import { clock } from '@/kernel/clock';
import { getActor } from '../actors';
import { canBePaid, legalName, payDetails } from './accounts';
import { keepMeans, meansOf } from './means';
import { pay } from './state';
import { newSlug, walletUrl } from './wallets';
import type { Id } from '@/contracts/common';
import type { ShownBalance } from '@/contracts/pay';

/** Somebody lets the player see what is in their own account. Returns the words that carry the card. */
export function showBalance(actorId: Id): string {
  const actor = getActor(actorId);
  if (!canBePaid(actor) || actor.kind !== 'persona') return '';
  keepMeans(actorId);
  const slug = newSlug(12);
  const shown: ShownBalance = { slug, actorId, cents: meansOf(actorId), at: clock.now() };
  pay.set((s) => void (s.shown[slug] = shown));
  return walletUrl(slug);
}

/** Whose account it is, as their bank writes it. */
export function shownAccount({ actorId }: Pick<ShownBalance, 'actorId'>): { name: string; account: string } {
  const actor = getActor(actorId);
  const bank = actor && payDetails(actor).bank;
  return {
    name: actor ? legalName(actor) : 'Somebody',
    account: bank ? `${bank.bank} (...${bank.account.slice(-4)})` : 'Bank account'
  };
}

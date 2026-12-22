import { clock } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { getActor } from '../actors';
import { bankingPlace } from './countries';
import { canBePaid, handleKey, ownAccount, payDetails, waysOf } from './accounts';
import { pay } from './state';
import { writeAsk } from './text';
import { newSlug } from './wallets';
import type { Id } from '@/contracts/common';
import type { Actor } from '@/contracts/actors';
import type { PayAsk, PayWay } from '@/contracts/pay';

const WORDS: Record<PayWay, RegExp> = {
  zelle: /^zelle\b/i,
  paypal: /^pay ?pal\b/i,
  bank: /^(bank|wire|transfer|account)\b/i,
  link: /^(link|stripe)\b/i,
  invoice: /^invoice\b/i
};
export const WAY_NAMES: Record<PayWay, string> = {
  zelle: 'Zelle',
  paypal: 'PayPal',
  bank: 'bank transfer',
  link: 'a Stripe payment link',
  invoice: 'a Stripe invoice'
};

/** 'new paypal: logo and banner' → the way, what it is for, and whether they switch to other details. */
export function parseWish(text = ''): { way?: PayWay; what: string; fresh: boolean } {
  const fresh = /^\W*new\b/i.test(text);
  const rest = text.replace(/^\W*(new\b\W*)?/i, '');
  const way = (Object.keys(WORDS) as PayWay[]).find((key) => WORDS[key].test(rest));
  const what = (way ? rest.replace(/^[^:,-]*[:,-]?\s*/, '') : rest).trim();
  return { way, what: what.replace(/^for\s+/i, '').slice(0, 120), fresh };
}

/** Somebody decided to say where money goes. Returns the words that carry the details, or '' when they have no such account. */
export function askForMoney(
  actorId: Id,
  input: { way: PayWay; amountCents?: number; what?: string; fresh?: boolean }
): string {
  const actor = getActor(actorId);
  if (!canBePaid(actor) || !waysOf(actor).includes(input.way)) return '';
  const known = Object.values(pay.get().asks).some((ask) => ask.actorId === actorId);
  const changed = !!input.fresh && known;
  if (changed) pay.set((s) => void (s.versions[actorId] = (s.versions[actorId] ?? 0) + 1));
  const { zelle, payPal, bank } = payDetails(actor);
  const page = input.way === 'link' || input.way === 'invoice';
  const handle = { zelle, paypal: payPal, bank: bank?.account, link: '', invoice: '' }[input.way] ?? '';
  const key = page
    ? input.way === 'link'
      ? newSlug(18)
      : `live_${newSlug(22)}`
    : handleKey(input.way, handle);
  const ask: PayAsk = {
    key,
    way: input.way,
    actorId,
    amountCents: input.amountCents && input.amountCents > 0 ? Math.round(input.amountCents) : undefined,
    what: input.what ?? '',
    at: clock.now(),
    ...(changed && { changed }),
    ...(input.way === 'invoice' && {
      number: `${rng(`invoice:${actorId}`).int(0x100000, 0xffffff).toString(16).toUpperCase()}-${String(
        Object.values(pay.get().asks).filter((a) => a.actorId === actorId && a.way === 'invoice').length + 1
      ).padStart(4, '0')}`
    })
  };
  pay.set((s) => {
    s.asks[key] = ask;
    if (!page) s.handles[key] = actorId;
  });
  if (input.way === 'bank' && bank) ownAccount(bank, actorId);
  return writeAsk(ask);
}

/** What somebody can choose from, as Claude reads it. */
export function waysFor(actor: Actor): string {
  const names: Record<PayWay, string> = {
    zelle: 'zelle (US phone or mail, arrives within minutes)',
    paypal: 'paypal (their PayPal.Me page)',
    bank: `bank (their account at ${payDetails(actor).bank?.bank ?? 'a bank'}${bankingPlace(actor).country === 'United States' ? '' : `, ${bankingPlace(actor).country}`})`,
    link: 'link (a Stripe page, by card)',
    invoice: 'invoice (a Stripe invoice)'
  };
  return waysOf(actor)
    .map((way) => names[way])
    .join(', ');
}
export const gaveBefore = (actorId: Id): PayAsk | undefined =>
  Object.values(pay.get().asks)
    .filter((ask) => ask.actorId === actorId)
    .sort((a, b) => b.at - a.at)[0];

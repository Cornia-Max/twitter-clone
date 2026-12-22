import { clock } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { getActor } from '../actors';
import { bankingPlace } from './countries';
import { canBePaid, handleKey, keepDetails, ownAccount, payDetails, switchDetails, waysOf } from './accounts';
import { asksThrough, isSettled } from './requests';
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

/** Their own words without the command that stands behind them: what it says is on the card. */
export function withoutCommand(message: string): string {
  return message
    .split('\n')
    .map((line) =>
      line.replace(
        /(^|[.!?,;]\s+)(?:new\s+)?(?:zelle|pay ?pal|bank|wire|link|stripe|invoice)\s?:(?!\s*\S*\/\/).*$/i,
        (_, before: string) => (/[.!?]/.test(before) ? before.trim() : '')
      )
    )
    .join('\n')
    .trim();
}

/** Somebody decided to say where money goes. Returns the words that carry the details, or '' when they have no such account. */
export function askForMoney(
  actorId: Id,
  input: { way: PayWay; amountCents?: number; what?: string; fresh?: boolean }
): string {
  const actor = getActor(actorId);
  if (!canBePaid(actor) || !waysOf(actor).includes(input.way)) return '';
  const { asks } = pay.get();
  const changed = !!input.fresh && Object.values(asks).some((ask) => ask.actorId === actorId);
  if (changed) switchDetails(actor);
  else keepDetails(actor);
  const { zelle, payPal, bank } = payDetails(actor);
  const page = input.way === 'link' || input.way === 'invoice';
  const handle = { zelle, paypal: payPal, bank: bank?.account, link: '', invoice: '' }[input.way] ?? '';
  const amountCents = input.amountCents && input.amountCents > 0 ? Math.round(input.amountCents) : undefined;
  const before = page ? [] : asksThrough(input.way, handle);
  // Saying the same thing twice is not a second request.
  const open = before.find((ask) => ask.amountCents === amountCents && !isSettled(ask) && !ask.sent);
  const base = handleKey(input.way, handle);
  const free = (): string => {
    for (let n = 2; ; n++) if (!asks[`${base}#${n}`]) return `${base}#${n}`;
  };
  const key = page
    ? input.way === 'link'
      ? newSlug(18)
      : `live_${newSlug(22)}`
    : (open?.key ?? (asks[base] ? free() : base));
  const ask: PayAsk = {
    key,
    way: input.way,
    actorId,
    amountCents,
    what: input.what || open?.what || '',
    at: open?.at ?? clock.now(),
    ...(changed && { changed }),
    ...(input.way === 'invoice' && {
      number: `${rng(`invoice:${actorId}`).int(0x100000, 0xffffff).toString(16).toUpperCase()}-${String(
        Object.values(asks).filter((a) => a.actorId === actorId && a.way === 'invoice').length + 1
      ).padStart(4, '0')}`
    }),
    ...(open?.paid && { paid: open.paid })
  };
  pay.set((s) => {
    s.asks[key] = ask;
    if (!page) s.handles[base] = actorId;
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

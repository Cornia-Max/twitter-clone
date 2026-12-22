import { clock } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { findActor, noteAbout } from '@/world/actors';
import { deliverEmail, playerEmail } from '@/world/comms';
import { record } from '@/world/journal';
import { charge, usd } from '@/world/money';
import { playerName } from '@/world/player';
import { mailAccount } from './messages';
import { amazon } from './state';
import type { Cents } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';

export const GIFT_DESIGNS = [
  { id: 'smile', name: 'Amazon Smile', colours: ['#232f3e', '#ff9900'] },
  { id: 'birthday', name: 'Happy Birthday', colours: ['#c7365f', '#ffd36e'] },
  { id: 'thanks', name: 'Thank You', colours: ['#1f7a5c', '#d8f3c4'] },
  { id: 'holiday', name: 'Happy Holidays', colours: ['#0a5a43', '#e3342f'] }
] as const;

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function giftCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(14));
  const code = [...bytes].map((b) => LETTERS[b % LETTERS.length]).join('');
  return `${code.slice(0, 4)}-${code.slice(4, 10)}-${code.slice(10)}`;
}

type Result = { ok: true } | { ok: false; message: string };

const pay = (cents: Cents, source: PaySource, memo: string): Result => {
  const paid = charge({ source, amountCents: cents, merchant: 'Amazon.com', memo, category: 'shopping' });
  return paid.ok ? { ok: true } : { ok: false, message: paid.message };
};

/** 'Reload Your Balance' */
export function reloadBalance(cents: Cents, source: PaySource): Result {
  const amount = Math.round(clamp(cents, 0, 2_000_00));
  if (amount < 1_00) return { ok: false, message: 'Enter an amount between $1 and $2,000.' };
  const paid = pay(amount, source, 'Gift card balance reload');
  if (!paid.ok) return paid;
  const at = clock.now();
  amazon.set((s) => {
    s.giftCents += amount;
    s.gifts.unshift({ at, text: 'Balance reload', cents: amount });
  });
  return { ok: true };
}

/** An eGift card. Whoever gets it hears about it by mail. */
export function sendGiftCard(input: {
  to: string;
  cents: Cents;
  message: string;
  design: string;
  source: PaySource;
}): Result {
  const to = input.to.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(to)) return { ok: false, message: 'Enter a valid email address.' };
  const amount = Math.round(clamp(input.cents, 0, 2_000_00));
  if (amount < 1_00) return { ok: false, message: 'Enter an amount between $1 and $2,000.' };
  const paid = pay(amount, input.source, `eGift card for ${to}`);
  if (!paid.ok) return paid;
  const code = giftCode();
  const at = clock.now();
  amazon.set((s) => {
    s.cards.unshift({
      code,
      cents: amount,
      at,
      from: playerName(),
      to,
      message: input.message.trim().slice(0, 300),
      design: input.design
    });
  });
  if (playerEmail()?.email.toLowerCase() === to)
    deliverEmail({
      from: { name: 'Amazon.com Gift Cards', email: 'gc-orders@gc.email.amazon.com' },
      subject: `${playerName()} sent you an Amazon Gift Card!`,
      text: `${usd(amount)}\n\n${input.message}\n\nClaim code: ${code}\n\nAdd it to your account: https://www.amazon.com/gift-cards`,
      category: 'updates',
      brand: 'amazon'
    });
  else {
    const actor = findActor('email', to);
    if (actor) {
      noteAbout(actor.id, `Got an Amazon gift card of ${usd(amount)} from ${playerName()}`, 6, 4);
      record({
        text: `${playerName()} sent ${actor.name} an Amazon gift card of ${usd(amount)}${input.message ? `, with the words: ${input.message.slice(0, 120)}` : ''}.`,
        who: [actor.id],
        weight: 0.3,
        mine: true
      });
    }
    mailAccount(
      `Your gift card for ${to} is on its way`,
      `Your ${usd(amount)} gift card was sent`,
      `We emailed it to ${to}. You can see it in your account.`,
      '/gift-cards',
      'View gift cards'
    );
  }
  return { ok: true };
}

export function redeemGiftCard(text: string): { ok: true; cents: Cents } | { ok: false; message: string } {
  const typed = text.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (typed.length !== 14) return { ok: false, message: 'Claim codes have 14 letters and numbers.' };
  const card = amazon.get().cards.find(({ code }) => code.replaceAll('-', '') === typed);
  if (!card)
    return { ok: false, message: 'The claim code you entered is not valid. Check it and try again.' };
  if (card.redeemedAt)
    return { ok: false, message: 'This gift card has already been redeemed to an Amazon account.' };
  const at = clock.now();
  amazon.set((s) => {
    const target = s.cards.find(({ code }) => code === card.code);
    if (target) target.redeemedAt = at;
    s.giftCents += card.cents;
    s.gifts.unshift({ at, text: `Gift card from ${card.from}`, cents: card.cents });
  });
  return { ok: true, cents: card.cents };
}

import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { charge } from '@/world/money';
import { isPro, me } from '../me';
import { endpoints, newWallet, walletOf } from './state';
import type { Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { Micro, Wallet } from './state';

/** What comes with an account every month for Inference Providers, as on the real Hub. Endpoints are never free. */
export const FREE_CREDITS: Micro = 100_000;
export const PRO_CREDITS: Micro = 2_000_000;
export const monthlyCredits = (): Micro => (isPro() ? PRO_CREDITS : FREE_CREDITS);
/** What is used on the card is collected until it is worth a payment, and settled on the first of the month. */
const WORTH_A_PAYMENT: Micro = 5_000_000;

export const monthOf = (at: Ms): string => new Date(at).toISOString().slice(0, 7);

const change = (username: string, recipe: (wallet: Wallet) => void): void =>
  endpoints.set((s) => {
    recipe((s.wallets[username.toLowerCase()] ??= newWallet()));
  });

/** Of the credits of this month. They belong to whoever is signed in on this phone. */
export function includedLeft(username: string, at = clock.now()): Micro {
  if (me()?.username.toLowerCase() !== username.toLowerCase()) return 0;
  const { included } = walletOf(username);
  return Math.max(0, monthlyCredits() - (included.month === monthOf(at) ? included.used : 0));
}

/** For an endpoint: bought credits or a card. */
export const canPay = (username: string): boolean => {
  const { credits, source, refused } = walletOf(username);
  return !refused && (credits > 0 || !!source);
};
/** For an answer of a provider the credits of the month are enough. */
export const canAsk = (username: string): boolean => includedLeft(username) > 0 || canPay(username);

/** Takes the card for what was used since the last payment. */
export function settleCard(username: string, at: Ms, all = false): boolean {
  const { owed, source } = walletOf(username);
  const cents = all ? Math.round(owed / 10_000) : Math.floor(owed / 10_000);
  if (cents < 1) return true;
  if (!source) return false;
  const paid = charge({
    source,
    amountCents: cents,
    merchant: 'Hugging Face',
    memo: 'Compute usage',
    category: 'compute',
    ref: `huggingface:usage:${username.toLowerCase()}`,
    at
  });
  change(username, (wallet) => {
    if (paid.ok) {
      wallet.owed = Math.max(0, wallet.owed - cents * 10_000);
      wallet.refused = undefined;
      wallet.payments.unshift({ id: paid.txn.id, at, label: 'Compute usage', cents });
    } else wallet.refused = paid.message;
  });
  return paid.ok;
}

/** Notes what was used and takes it from what is there: credits of the month, bought ones, the card. False: nobody pays any more. */
export function spend(
  username: string,
  micro: Micro,
  what: { ref: string; label: string; units: number },
  at: Ms
): boolean {
  const month = monthOf(at);
  const free = what.ref.startsWith('model:') ? Math.min(includedLeft(username, at), micro) : 0;
  change(username, (wallet) => {
    const rows = (wallet.usage[month] ??= []);
    const row = rows.find(({ ref }) => ref === what.ref);
    if (row)
      Object.assign(row, { micro: row.micro + micro, units: row.units + what.units, label: what.label });
    else rows.unshift({ ref: what.ref, label: what.label, units: what.units, micro });
    if (wallet.included.month !== month) wallet.included = { month, used: 0 };
    wallet.included.used += free;
    const bought = Math.min(wallet.credits, micro - free);
    wallet.credits -= bought;
    wallet.owed += micro - free - bought;
  });
  const { owed, source, credits } = walletOf(username);
  if (owed >= WORTH_A_PAYMENT) return settleCard(username, at);
  return !!source || credits > 0;
}

export function buyCredits(
  username: string,
  cents: number,
  source: PaySource
): { ok: true } | { ok: false; error: string } {
  if (!Number.isInteger(cents) || cents < 500 || cents > 1_000_000)
    return { ok: false, error: 'Choose an amount between $5 and $10,000.' };
  const paid = charge({
    source,
    amountCents: cents,
    merchant: 'Hugging Face',
    memo: 'Credits',
    category: 'compute',
    ref: `huggingface:credits:${newId('hfc')}`
  });
  if (!paid.ok) return { ok: false, error: paid.message };
  change(username, (wallet) => {
    // What is still open is paid from it first.
    const open = Math.min(wallet.owed, cents * 10_000);
    wallet.owed -= open;
    wallet.credits += cents * 10_000 - open;
    if (!wallet.owed) wallet.refused = undefined;
    wallet.payments.unshift({ id: paid.txn.id, at: clock.now(), label: 'Credits', cents });
  });
  return { ok: true };
}

/** Pay as you go: this card is taken for what no credits cover. An open bill is tried at once. */
export function setCard(username: string, source: PaySource | null): void {
  change(username, (wallet) => {
    wallet.source = source;
    wallet.refused = undefined;
  });
  if (source && walletOf(username).owed >= WORTH_A_PAYMENT) settleCard(username, clock.now());
}

/**
 * An earlier version let machines run on for up to a day after the credits had ended, and whoever bought new ones paid
 * for that first. Nobody without a card can owe anything for machines, so that goes, once.
 */
export function forgive(): void {
  if (endpoints.get().fair) return;
  endpoints.set((s) => {
    s.fair = true;
    for (const wallet of Object.values(s.wallets))
      if (!wallet.source && wallet.owed) {
        wallet.owed = 0;
        wallet.refused = undefined;
      }
  });
}

/** The first of the month: whatever is open is charged. */
export function closeMonths(from: Ms, to: Ms): void {
  if (monthOf(from) === monthOf(to)) return;
  const first = new Date(to);
  first.setUTCDate(1);
  first.setUTCHours(0, 5, 0, 0);
  for (const [username, wallet] of Object.entries(endpoints.get().wallets))
    if (wallet.owed >= 10_000) settleCard(username, Math.min(to, first.getTime()));
}

/** '$0.0077': what is less than a cent is shown as it is. */
export const dollars = (micro: Micro): string => {
  const value = micro / 1e6;
  if (!value) return '$0.00';
  if (value < 1 && Math.round(micro) % 10_000) return `$${value.toFixed(value < 0.0001 ? 6 : 4)}`;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
};

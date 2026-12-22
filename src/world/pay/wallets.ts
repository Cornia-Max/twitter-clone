import { clock } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { currentCompany } from '../company';
import { getActor, noteAbout } from '../actors';
import { record } from '../journal';
import { money, usd } from '../money';
import { playerName } from '../player';
import { inHomeTime } from '../brief';
import { bankName, cashAccounts } from './total';
import { pay } from './state';
import { findPayables, WALLET } from './text';
import type { Cents, Id } from '@/contracts/common';
import type { MoneyAccount } from '@/contracts/money';
import type { Place } from '@/contracts/hands';
import type { SharedWallet } from '@/contracts/pay';

const LETTERS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newSlug = (length: number): string =>
  Array.from({ length }, () => LETTERS[chaos.int(0, LETTERS.length - 1)]).join('');

export const walletUrl = (slug: string): string => `https://wallet.google.com/share/${slug}`;
export const walletsIn = (text: string): string[] => [...text.matchAll(WALLET)].map(([, slug]) => slug);

/** Nothing but the link: the card says it all. */
export const onlyWallet = (text: string): boolean =>
  /^\s*(?:https?:\/\/)?wallet\.google\.com\/share\/\w+\s*$/.test(text);

export function shareWallet(
  input: Pick<SharedWallet, 'accountIds' | 'owner' | 'withBalance' | 'askCents' | 'what'>
): SharedWallet {
  const wallet: SharedWallet = {
    ...input,
    slug: newSlug(12),
    public: false,
    actorIds: [],
    at: clock.now()
  };
  pay.set((s) => void (s.wallets[wallet.slug] = wallet));
  return wallet;
}

export const walletAccounts = (wallet: SharedWallet, state = money.get()): MoneyAccount[] => {
  const all = cashAccounts(wallet.owner, state);
  return wallet.accountIds.length ? all.filter(({ id }) => wallet.accountIds.includes(id)) : all;
};

/** What a visitor reads as the balance: live while it is shared, what it was at the end afterwards. */
export const walletCents = (wallet: SharedWallet, state = money.get()): Cents =>
  wallet.endedAt
    ? (wallet.lastCents ?? 0)
    : walletAccounts(wallet, state).reduce((sum, { balanceCents }) => sum + balanceCents, 0);

export const walletHolder = (wallet: SharedWallet): string =>
  (wallet.owner === 'business' && currentCompany()?.name) || playerName();

/** 'Chase Total Checking (...4555)' */
export const accountLabel = ({ institution, name, number }: MoneyAccount): string =>
  `${bankName(institution)} ${name.replace(new RegExp(`^${bankName(institution)} `, 'i'), '')} (...${number.slice(-4)})`;

export function endWallet(slug: string): void {
  const wallet = pay.get().wallets[slug];
  if (!wallet || wallet.endedAt) return;
  const lastCents = walletCents(wallet);
  pay.set((s) => void Object.assign(s.wallets[slug], { endedAt: clock.now(), lastCents }));
}

/** Everything the player sends anywhere is looked through for a wallet: from then on those people can see it. */
export function noticeWallets(
  text: string,
  seen: { where: string; public: boolean; actorIds: Id[]; place?: Place }
): void {
  for (const slug of walletsIn(text)) {
    const wallet = pay.get().wallets[slug];
    if (!wallet || wallet.endedAt) continue;
    pay.set((s) => {
      const target = s.wallets[slug];
      target.where = [...new Set([...(target.where?.split(' · ') ?? []), seen.where])].join(' · ');
      target.place ??= seen.place;
      target.public ||= seen.public;
      target.actorIds = [...new Set([...target.actorIds, ...seen.actorIds])].slice(0, 40);
    });
    if (seen.place)
      for (const actorId of seen.actorIds.slice(0, 40))
        if (!seen.public) pay.set((s) => void (s.places[actorId] = { ...seen.place!, at: clock.now() }));
    const what = `${playerName()} shared ${wallet.owner === 'business' ? `the account of ${walletHolder(wallet)}` : 'their own account'} (${walletAccounts(
      wallet
    )
      .map(accountLabel)
      .slice(0, 3)
      .join(', ')})${
      wallet.withBalance ? ` with the balance visible: ${usd(walletCents(wallet))}` : ' without the balance'
    }${wallet.askCents ? `, asking for ${usd(wallet.askCents)}${wallet.what ? ` for ${wallet.what}` : ''}` : ''}, in ${seen.where}.`;
    record({
      text: what,
      who: seen.actorIds.slice(0, 40),
      public: seen.public,
      weight: wallet.withBalance ? 0.35 : 0.15,
      key: `wallet:${slug}:${seen.where}`
    });
    // They may have seen this very card before.
    const fresh = seen.actorIds.filter((id) => !wallet.actorIds.includes(id));
    if (!seen.public) for (const actorId of fresh.slice(0, 3)) noteAbout(actorId, what, 0, 1);
  }
}

/** Wallets this person was shown and can still see. */
export const walletsFor = (actorId: Id): SharedWallet[] =>
  Object.values(pay.get().wallets)
    .filter((w) => !w.endedAt && w.actorIds.includes(actorId))
    .sort((a, b) => b.at - a.at);

const clockTime = (at: number): string => inHomeTime(at, { hour: 'numeric', minute: '2-digit' });

/** What stands on the card of a shared account. */
function cardOf(slug: string): string {
  const { wallets, shown } = pay.get();
  const wallet = wallets[slug];
  const theirs = shown[slug];
  if (theirs) {
    const name = getActor(theirs.actorId)?.name ?? 'somebody';
    return `[card: the bank account of ${name}, shown by ${name}; balance ${usd(theirs.cents)} on ${inHomeTime(theirs.at, { month: 'short', day: 'numeric' })} at ${clockTime(theirs.at)}]`;
  }
  if (!wallet) return '';
  const accounts = walletAccounts(wallet).map(accountLabel).join(', ');
  return `[card in the chat itself: the account of ${walletHolder(wallet)}${accounts ? `, ${accounts}` : ''}; ${
    wallet.endedAt
      ? `no longer shared since ${clockTime(wallet.endedAt)}${wallet.withBalance ? `, it showed ${usd(wallet.lastCents ?? 0)}` : ''}`
      : `${
          wallet.withBalance
            ? `the card shows the live balance, ${usd(walletCents(wallet))}`
            : 'how much is in it is not shown'
        }; whoever sees it can send money to that account straight from their own bank app, with nothing to open, to install or to sign in to, and nobody can take money out through it`
  }${wallet.askCents ? `; asks to be sent ${usd(wallet.askCents)}` : ''}${wallet.what ? ` for ${wallet.what}` : ''}]`;
}

/** A message as whoever reads it sees it: the app draws a card in place of the link, or behind one it keeps. */
export function readable(text: string): string {
  let out = text.replace(WALLET, (link, slug: string) => cardOf(slug) || link);
  for (const item of findPayables(text)) {
    if (item.way !== 'link' && item.way !== 'invoice') continue;
    const ask = pay.get().asks[item.handle];
    out += ` [${item.way === 'link' ? 'payment page' : 'invoice'} of ${item.name}${item.amountCents ? ` over ${usd(item.amountCents)}` : ''}${item.what ? ` for ${item.what}` : ''}, ${ask?.paid ? 'paid' : 'not paid'}]`;
  }
  return out;
}

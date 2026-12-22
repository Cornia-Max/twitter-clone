import cn from 'clsx';
import { BadgeCheck, Clock, Lock } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { openUrl, toast } from '@/os/api';
import { getActor } from '@/world/actors';
import { inHomeTime } from '@/world/brief';
import { currentCompany } from '@/world/company';
import { money, usd } from '@/world/money';
import {
  accountLabel,
  askOnCard,
  endWallet,
  findPayables,
  isSettled,
  pay,
  shownAccount,
  walletAccounts,
  walletCents,
  walletHolder,
  walletsIn,
  walletUrl
} from '@/world/pay';
import { Avatar } from '../avatar';
import { SimMark } from '../sim-mark';
import { LOOKS } from './looks';
import { WAY_COLOUR, WayMark } from './marks';
import { copyPayment, openPayment, openReceipt, payUrl } from './open';
import type { ReactNode } from 'react';
import type { Id, Ms } from '@/contracts/common';
import type { Place } from '@/contracts/hands';
import type { PayAsk, Payable, PayWay } from '@/contracts/pay';
import type { Look } from './looks';

/** One frame for every app: what differs is in looks.ts. */
function Frame({
  look,
  way,
  mark,
  label,
  onOpen,
  children
}: {
  look: Look;
  way: PayWay | 'wallet';
  mark?: ReactNode;
  label: string;
  onOpen: () => void;
  children: ReactNode;
}): React.JSX.Element {
  const style = LOOKS[look];
  return (
    <section
      aria-label={label}
      className={cn(style.card, 'relative overflow-hidden text-left', style.mark === 'side' && 'flex')}
      style={look === 'discord' ? { borderLeftColor: WAY_COLOUR[way] } : undefined}
      onClick={(event) => {
        event.stopPropagation();
        if (!(event.target as HTMLElement).closest('button')) onOpen();
      }}
    >
      <div className={style.markBox}>
        {mark ?? <WayMark way={way} size={look === 'gmail' ? 40 : look === 'discord' ? 44 : 48} />}
      </div>
      <div className={style.body}>{children}</div>
    </section>
  );
}

const SITE: Record<PayWay, (item: Payable) => string> = {
  zelle: () => 'Zelle®',
  bank: ({ bank }) => bank?.bank || 'Bank transfer',
  paypal: () => 'PayPal.Me',
  link: () => 'buy.stripe.com',
  invoice: () => 'invoice.stripe.com'
};
const BUTTON: Record<PayWay, string> = {
  zelle: 'Send with Zelle',
  bank: 'Send a wire',
  paypal: 'Pay with PayPal',
  link: 'Pay',
  invoice: 'View invoice'
};

const dayOf = (at: Ms): string => inHomeTime(at, { month: 'short', day: 'numeric' });

/** How far the payment for a request is. Nothing while nobody has paid. */
function Progress({ ask }: { ask: PayAsk }): React.JSX.Element | null {
  const { sent, paid, amountCents } = ask;
  if (sent) {
    const sum = sent.cents === amountCents ? '' : `${usd(sent.cents)} `;
    const text =
      (sent.leavesAt ?? 0) > clock.now()
        ? `${sum}planned for ${dayOf(sent.leavesAt!)}`
        : `${sum}sent ${dayOf(sent.at)}, on its way`;
    return (
      <span className='flex items-center gap-1.5 text-[14px] font-medium opacity-80'>
        <Clock size={17} />
        {text.charAt(0).toUpperCase() + text.slice(1)}
      </span>
    );
  }
  if (!paid) return null;
  return (
    <span className='flex items-center gap-1.5 text-[14px] font-medium text-[#1a8754] dark:text-[#4ac98a]'>
      <BadgeCheck size={18} />
      {!amountCents
        ? `You paid ${usd(paid.cents)}`
        : isSettled(ask)
          ? `Paid ${dayOf(paid.at)}`
          : `${usd(paid.cents)} of ${usd(amountCents)} paid`}
    </span>
  );
}

function PayCard({
  item: written,
  at,
  look,
  place
}: {
  item: Payable;
  at?: Ms;
  look: Look;
  place?: Place;
}): React.JSX.Element {
  const style = LOOKS[look];
  const { ask } = pay.use((s) => ({ ask: askOnCard(written, at, s.asks) }));
  const closed = !!ask && (!!ask.sent || (!!ask.amountCents && isSettled(ask)));
  // Whoever has paid a part of it pays the rest.
  const item =
    ask?.amountCents && ask.paid && !closed
      ? { ...written, amountCents: ask.amountCents - ask.paid.cents }
      : written;
  const actor = item.actorId ? getActor(item.actorId) : undefined;
  const open = (): void => (closed ? openReceipt(ask) : openPayment(item, place));
  const title =
    item.way === 'paypal'
      ? `Pay ${item.name} using PayPal.Me`
      : item.way === 'invoice'
        ? `Invoice${ask?.number ? ` ${ask.number}` : ''} from ${item.name}`
        : item.way === 'link'
          ? item.what || `Pay ${item.name}`
          : `Send money to ${item.name}`;
  return (
    <Frame look={look} way={item.way} label={title} onOpen={open}>
      <p className={style.site}>
        {SITE[item.way](item)}
        {actor?.real && <SimMark provenance='simulated' className='ml-1.5' />}
      </p>
      <button type='button' className={cn(style.title, 'block text-left break-words')} onClick={open}>
        {title}
      </button>
      {written.amountCents && <p className={style.sum}>{usd(written.amountCents)}</p>}
      {item.way === 'link' ? (
        <p className={style.text}>{item.name}</p>
      ) : (
        item.what && <p className={style.text}>For {item.what}</p>
      )}
      {item.way === 'zelle' && <p className={cn(style.text, 'break-all')}>{item.handle}</p>}
      {item.way === 'paypal' && <p className={cn(style.text, 'break-all')}>{payUrl(item)}</p>}
      {item.bank && (
        <dl className={cn(style.text, 'mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5')}>
          {item.bank.lines.map(([label, value]) => (
            <div key={label} className='contents'>
              <dt className='opacity-70'>{label}</dt>
              <dd className='break-all tabular-nums'>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className={cn(style.row, 'items-center')}>
        {ask && <Progress ask={ask} />}
        {!closed && (
          <button type='button' className={style.main} onClick={open}>
            {BUTTON[item.way]}
            {item.way === 'link' && item.amountCents ? ` ${usd(item.amountCents)}` : ''}
          </button>
        )}
        <button
          type='button'
          className={style.second}
          onClick={() => (closed ? openReceipt(ask) : void copyPayment(item))}
        >
          {closed ? 'View payment' : 'Copy'}
        </button>
      </div>
    </Frame>
  );
}

/** The player's own accounts, as everybody else sees them. */
function OwnWallet({ slug, look }: { slug: string; look: Look }): React.JSX.Element | null {
  const style = LOOKS[look];
  const { wallet } = pay.use((s) => ({ wallet: s.wallets[slug] }));
  money.use((s) => s.accounts);
  if (!wallet) return null;
  const holder = walletHolder(wallet);
  const accounts = walletAccounts(wallet);
  const logo = wallet.owner === 'business' ? currentCompany()?.logoUrl : undefined;
  const ended = wallet.endedAt;
  const open = (): void => openUrl(walletUrl(slug));
  return (
    <Frame
      look={look}
      way='wallet'
      label={`Account of ${holder}`}
      onOpen={open}
      mark={logo ? <Avatar src={logo} name={holder} size={44} square /> : undefined}
    >
      <p className={style.site}>Google Wallet</p>
      <button type='button' className={cn(style.title, 'block text-left break-words')} onClick={open}>
        {holder}
      </button>
      {wallet.withBalance ? (
        <p className={style.sum}>
          <span className='block text-[12px] leading-4 font-normal opacity-70'>Balance</span>
          {usd(walletCents(wallet))}
        </p>
      ) : (
        <p className={cn(style.text, 'flex items-center gap-1.5')}>
          <Lock size={13} /> Balance not shown
        </p>
      )}
      {accounts.slice(0, 4).map((account) => (
        <p key={account.id} className={style.text}>
          {accountLabel(account)}
        </p>
      ))}
      {!!wallet.askCents && (
        <p className={cn(style.text, 'mt-1 font-semibold')}>
          Asks for {usd(wallet.askCents)}
          {wallet.what ? ` for ${wallet.what}` : ''}
        </p>
      )}
      <p className={cn(style.text, 'mt-1.5')}>
        {ended
          ? `${wallet.withBalance ? `As of ${inHomeTime(ended, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. ` : ''}No longer shared.`
          : wallet.withBalance
            ? 'Live'
            : 'Shared'}
      </p>
      {!ended && (
        <div className={style.row}>
          <button
            type='button'
            className={style.second}
            onClick={() => {
              endWallet(slug);
              toast('You stopped sharing. The card keeps the last balance.');
            }}
          >
            Stop sharing
          </button>
        </div>
      )}
    </Frame>
  );
}

/** What somebody else has in the bank, because they wanted the player to see it. */
function BalanceCard({ slug, look }: { slug: string; look: Look }): React.JSX.Element | null {
  const style = LOOKS[look];
  const { shown } = pay.use((s) => ({ shown: s.shown[slug] }));
  if (!shown) return null;
  const { name, account } = shownAccount(shown);
  return (
    <Frame look={look} way='wallet' label={`Account of ${name}`} onOpen={() => openUrl(walletUrl(slug))}>
      <p className={style.site}>Google Wallet</p>
      <p className={cn(style.title, 'break-words')}>{name}</p>
      <p className={style.sum}>
        <span className='block text-[12px] leading-4 font-normal opacity-70'>Balance</span>
        {usd(shown.cents)}
      </p>
      <p className={style.text}>{account}</p>
      <p className={cn(style.text, 'mt-1.5')}>
        As of {inHomeTime(shown.at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
      </p>
    </Frame>
  );
}

export const WalletCard = (props: { slug: string; look: Look }): React.JSX.Element =>
  pay.get().shown[props.slug] ? <BalanceCard {...props} /> : <OwnWallet {...props} />;

/** Draws a card for every way to pay and every wallet a message mentions; nothing when there is none. */
export function PayCards({
  text,
  authorId,
  at,
  look,
  place,
  className
}: {
  text: string;
  /** Whose words these are, when it is somebody else's message. */
  authorId?: Id;
  /** When it was written: the same account can be asked for twice, and each card knows its own payment. */
  at?: Ms;
  look: Look;
  place?: Place;
  className?: string;
}): React.JSX.Element | null {
  const found = findPayables(text, authorId, at);
  const wallets = [...new Set(walletsIn(text))].slice(0, 2);
  if (!found.length && !wallets.length) return null;
  return (
    <div className={cn('grid w-full gap-1.5', className)}>
      {found.map((item) => (
        <PayCard key={`${item.way}:${item.handle}`} item={item} at={at} look={look} place={place} />
      ))}
      {wallets.map((slug) => (
        <WalletCard key={slug} slug={slug} look={look} />
      ))}
    </div>
  );
}

/** Whether a message has such a card, for apps that lay it out differently. */
export const hasPayCards = (text: string, authorId?: Id): boolean =>
  /paypal\.me|stripe\.com|zelle|account number|iban|wallet\.google/i.test(text) &&
  (findPayables(text, authorId).length > 0 || walletsIn(text).length > 0);

import { useState } from 'react';
import cn from 'clsx';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Share2,
  CreditCard,
  FileText,
  Landmark,
  LogOut,
  MailQuestion,
  Plus,
  ReceiptText,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X
} from 'lucide-react';
import { openApp, toast } from '@/os/api';
import { clock, DAY, useNow } from '@/kernel/clock';
import { Avatar } from '@/ui/avatar';
import { shortDate } from '@/ui/format';
import { shareAccount } from '@/ui/pay';
import { listPaymentSources } from '@/ui/payment-sources';
import { CardForm } from '@/ui/pay-with';
import { signOut, useAccount } from '@/world/accounts';
import { getActor } from '@/world/actors';
import { inHomeTime } from '@/world/brief';
import { availableCents, cancelSubscription, usd } from '@/world/money';
import { cashOf } from '@/world/pay';
import { CARD_FORM, saveTaxForm, taxForms } from '@/world/tax-forms';
import { isDeposit } from '../../engine/accounts';
import { canDispute, disputeOf, DISPUTE_REASONS, openDispute, withdrawDispute } from '../../engine/disputes';
import { longDate, midDate } from '../../engine/notice';
import {
  isLinked,
  linkMethod,
  PAYPAL_FEES,
  payPalId,
  preferMethod,
  topUp,
  unlinkMethod,
  withdraw
} from '../../engine/paypal';
import { acquaintances, cancelRequest, personBehind, remindOf, requestMoney } from '../../engine/people';
import { bank } from '../../engine/state';
import { Switch } from '../chase/kit';
import { useMoney } from '../kit/hooks';
import { MerchantIcon } from '../kit/merchant-icon';
import {
  display,
  Facts,
  Input,
  Line,
  Monogram,
  Note,
  Page,
  partner,
  Pill,
  RoundIcon,
  sourceName,
  useNav,
  usePayPalTxns
} from './kit';
import { BigAmount, centsOf } from './send';
import type { Ms } from '@/contracts/common';
import type { MoneyAccount, PaySource, Txn } from '@/contracts/money';
import type { Transit } from '@/world/pay';
import type { MoneyRequest } from '../../engine/types';

const kindOf = (t: Txn): string =>
  t.status === 'declined'
    ? 'Declined'
    : t.category === 'transfer'
      ? t.amountCents > 0
        ? 'Money added'
        : (t.memo ?? 'Transfer')
      : t.category === 'fees'
        ? 'Fee'
        : t.category === 'refund'
          ? 'Refund'
          : t.amountCents > 0
            ? 'Money received'
            : t.ref === 'paypal:friends'
              ? 'Money sent'
              : t.ref === 'paypal:goods'
                ? 'Payment'
                : 'Online purchase';

const isPerson = (t: Txn): boolean =>
  t.ref?.startsWith('paypal:') ||
  t.ref?.startsWith('request:') ||
  t.category === 'income' ||
  t.category === 'sales';
export function TxnLine({ txn }: { txn: Txn }): React.JSX.Element {
  const { navigate } = useNav();
  const name = partner(txn);
  const actor = isPerson(txn) ? acquaintances().find((a) => a.name === name) : undefined;
  return (
    <Line
      icon={
        isPerson(txn) ? (
          <Avatar src={actor?.avatarUrl} name={name} size={44} />
        ) : (
          <MerchantIcon txn={txn} size={44} />
        )
      }
      title={name}
      detail={`${shortDate(txn.at)} · ${kindOf(txn)}`}
      value={
        <span
          className={cn(
            txn.amountCents > 0 && 'text-[#0a8051]',
            txn.status === 'declined' && 'text-[#5f6166] line-through'
          )}
        >
          {usd(txn.amountCents, { sign: true })}
        </span>
      }
      onClick={() => navigate(`/activity/${txn.id}`)}
    />
  );
}

const useComing = (wallet: MoneyAccount): Transit[] => {
  useNow(60_000);
  return cashOf().underway.filter(({ accountId }) => accountId === wallet.id);
};
/** Transfers from a bank that have left it and are not here yet. */
const Coming = ({ transfers }: { transfers: Transit[] }): React.JSX.Element[] =>
  transfers.map(({ arrivesAt, cents, from }) => (
    <Line
      key={`${arrivesAt}:${cents}`}
      icon={
        <RoundIcon>
          <Landmark className='size-5' strokeWidth={1.6} />
        </RoundIcon>
      }
      title={from}
      detail={`Pending · Expected by ${midDate(arrivesAt)}`}
      value={<span className='text-[#5f6166]'>{usd(cents, { sign: true })}</span>}
    />
  ));

export function HomeTab({ wallet }: { wallet: MoneyAccount }): React.JSX.Element {
  const { navigate } = useNav();
  const txns = usePayPalTxns(wallet.id);
  const requests = bank.use((s) => s.requests).filter((r) => r.rail !== 'zelle' && r.status === 'open');
  const linked = bank.use((s) => s.paypal.linked);
  const coming = useComing(wallet);
  const people = acquaintances().slice(0, 8);
  return (
    <div className='mx-auto grid max-w-5xl gap-x-10 px-4 pb-28 @3xl:grid-cols-[1fr_1fr]'>
      <div className='min-w-0'>
        <section className='relative overflow-hidden rounded-3xl bg-[#002992] p-5 text-white'>
          <span className='absolute top-5 right-5'>
            <Monogram size={34} light />
          </span>
          <p className='text-[14px] text-white/85'>PayPal balance</p>
          <p className={cn(display, 'pt-1 text-[46px] leading-none font-extrabold tracking-[-0.03em]')}>
            {usd(wallet.balanceCents)}
          </p>
          <div className='relative flex gap-2 pt-6'>
            <button
              type='button'
              onClick={() => navigate('/transfer')}
              className='flex h-10 items-center gap-2 rounded-full bg-[#5fcdfe] px-4 text-[14px] font-medium text-black hover:bg-[#8ddcff]'
            >
              <ArrowUpFromLine className='size-4' /> Transfer
            </button>
            <button
              type='button'
              onClick={() => navigate('/add')}
              className='flex h-10 items-center gap-2 rounded-full bg-white/15 px-4 text-[14px] font-medium hover:bg-white/25'
            >
              <ArrowDownToLine className='size-4' /> Add money
            </button>
            <button
              type='button'
              aria-label='Share your account'
              onClick={() => void shareAccount(wallet.id)}
              className='grid size-10 place-items-center rounded-full bg-white/15 hover:bg-white/25'
            >
              <Share2 className='size-4' />
            </button>
          </div>
        </section>
        {!linked.length && (
          <button
            type='button'
            onClick={() => navigate('/accounts/link')}
            className='mt-4 flex w-full items-center gap-4 rounded-3xl bg-[#f6f7fb] p-4 text-left hover:bg-[#eceff6]'
          >
            <CreditCard className='size-7' strokeWidth={1.5} />
            <span>
              <span className='block text-[15px] font-medium'>Link a card or bank</span>
              <span className='block text-[14px] text-[#5f6166]'>Then you can pay online and send money</span>
            </span>
          </button>
        )}
        {people.length > 0 && (
          <>
            <h2 className={cn(display, 'pt-7 pb-3 text-[20px] font-bold tracking-[-0.01em]')}>
              {txns.length ? 'Send again' : 'Send to'}
            </h2>
            <div className='-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]'>
              {people.map((a) => (
                <button
                  key={a.id}
                  type='button'
                  onClick={() => navigate(`/send?to=${encodeURIComponent(a.id)}`)}
                  className='w-19 shrink-0 rounded-xl py-1 text-center hover:bg-[#f6f7fb]'
                >
                  <Avatar src={a.avatarUrl} name={a.name} size={56} className='mx-auto' />
                  <span className='mt-1.5 block truncate px-1 text-[13px]'>{a.name.split(' ')[0]}</span>
                </button>
              ))}
            </div>
          </>
        )}
        <div className='grid grid-cols-2 gap-3 pt-7'>
          {[
            { label: 'Invoices', detail: 'Bill a customer', path: '/invoices', icon: FileText },
            {
              label: 'Resolution Center',
              detail: 'Purchase Protection',
              path: '/resolution',
              icon: ShieldCheck
            }
          ].map(({ label, detail, path, icon: Icon }) => (
            <button
              key={path}
              type='button'
              onClick={() => navigate(path)}
              className='rounded-3xl bg-[#f6f7fb] p-4 text-left hover:bg-[#eceff6]'
            >
              <Icon className='mb-5 size-6' strokeWidth={1.6} />
              <span className='block text-[15px] font-medium'>{label}</span>
              <span className='block text-[13px] text-[#5f6166]'>{detail}</span>
            </button>
          ))}
        </div>
      </div>
      <div className='min-w-0'>
        {requests.length > 0 && (
          <>
            <h2 className={cn(display, 'pt-7 text-[20px] font-bold tracking-[-0.01em] @3xl:pt-0')}>
              Waiting for
            </h2>
            {requests.slice(0, 4).map((r) => (
              <RequestLine key={r.id} request={r} />
            ))}
          </>
        )}
        <div className={cn('flex items-center justify-between pt-7', !requests.length && '@3xl:pt-0')}>
          <h2 className={cn(display, 'text-[20px] font-bold tracking-[-0.01em]')}>Recent activity</h2>
          {txns.length > 0 && (
            <button
              type='button'
              className='rounded-full bg-[#eceff6] px-4 py-2 text-[13px] font-medium'
              onClick={() => navigate('/activity')}
            >
              Show all
            </button>
          )}
        </div>
        <Coming transfers={coming} />
        {txns.slice(0, 6).map((t) => (
          <TxnLine key={t.id} txn={t} />
        ))}
        {!txns.length && !coming.length && (
          <p className='py-8 text-[15px] text-[#5f6166]'>
            Payments you make and get with PayPal appear here.
          </p>
        )}
      </div>
    </div>
  );
}

function RequestLine({ request: r }: { request: MoneyRequest }): React.JSX.Element {
  const { navigate } = useNav();
  return (
    <Line
      icon={<Avatar src={getActor(r.actorId)?.avatarUrl} name={r.name} size={44} />}
      title={r.name}
      detail={
        r.status === 'open'
          ? `${r.rail === 'invoice' ? 'Invoice sent' : 'Asked'} ${shortDate(r.sentAt)}`
          : r.status === 'paid'
            ? `Paid ${shortDate(r.closedAt ?? r.sentAt)}`
            : r.status === 'declined'
              ? 'Declined'
              : 'Canceled'
      }
      value={usd(r.amountCents)}
      onClick={() => navigate(`/requests/${r.id}`)}
    />
  );
}

export function RequestScreen({ id }: { id: string }): React.JSX.Element {
  const { back } = useNav();
  const r = bank.use((s) => s.requests.find((x) => x.id === id));
  if (!r)
    return (
      <Page title='Request'>
        <p>This request no longer exists.</p>
      </Page>
    );
  return (
    <Page
      title={r.rail === 'invoice' ? `Invoice ${r.number ?? ''}` : 'Money request'}
      footer={
        r.status === 'open' && (
          <div className='grid grid-cols-2 gap-3'>
            <Pill kind='danger' onClick={() => (cancelRequest(id), toast('Canceled.'), back())}>
              Cancel
            </Pill>
            <Pill
              onClick={() =>
                toast(remindOf(id) ? `We reminded ${r.name}.` : 'You can send one reminder a day.')
              }
            >
              Remind
            </Pill>
          </div>
        )
      }
    >
      <div className='flex items-center gap-4 pb-5'>
        <Avatar src={getActor(r.actorId)?.avatarUrl} name={r.name} size={56} />
        <div>
          <p className='text-[17px] font-medium'>{r.name}</p>
          <p className='text-[14px] text-[#5f6166]'>{r.handle}</p>
        </div>
      </div>
      <div className='space-y-4'>
        <p className={cn(display, 'text-[44px] leading-none font-extrabold tracking-[-0.03em]')}>
          {usd(r.amountCents)}
        </p>
        {r.items?.length ? (
          <table className='w-full text-[15px]'>
            <tbody>
              {r.items.map((item, i) => (
                <tr key={i} className='border-b border-[#e9ebf1]'>
                  <td className='py-2.5'>
                    {item.name}
                    <span className='block text-[13px] text-[#5f6166]'>
                      {item.quantity} x {usd(item.priceCents)}
                    </span>
                  </td>
                  <td className='text-right'>{usd(item.quantity * item.priceCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        <Facts
          rows={[
            [
              'Status',
              r.status === 'open'
                ? r.dueAt && r.dueAt < clock.now()
                  ? 'Overdue'
                  : 'Waiting for payment'
                : r.status === 'paid'
                  ? `Paid ${usd(r.paidCents ?? 0)}`
                  : r.status === 'declined'
                    ? 'Declined'
                    : 'Canceled'
            ],
            ['Sent', longDate(r.sentAt)],
            !!r.dueAt && ['Due', longDate(r.dueAt)],
            r.note && ['Note', r.note]
          ]}
        />
        {r.reply && (
          <Note>
            {r.name.split(' ')[0]} wrote: &ldquo;{r.reply}&rdquo;
          </Note>
        )}
      </div>
    </Page>
  );
}

export function ActivityTab({ wallet }: { wallet: MoneyAccount }): React.JSX.Element {
  const txns = usePayPalTxns(wallet.id);
  const coming = useComing(wallet);
  const requests = bank.use((s) => s.requests).filter((r) => r.rail !== 'zelle');
  const [text, setText] = useState('');
  const [searching, setSearching] = useState(false);
  const [filter, setFilter] = useState<'all' | 'in' | 'out' | 'requests'>('all');
  const [filtering, setFiltering] = useState(false);
  const shown = txns.filter(
    (t) =>
      (filter !== 'in' || t.amountCents > 0) &&
      (filter !== 'out' || t.amountCents < 0) &&
      `${t.merchant} ${t.memo ?? ''} ${usd(Math.abs(t.amountCents))}`
        .toLowerCase()
        .includes(text.trim().toLowerCase())
  );
  const monthOf = (at: Ms): string =>
    inHomeTime(at, {
      month: 'long',
      year: new Date(at).getFullYear() === new Date(clock.now()).getFullYear() ? undefined : 'numeric'
    });
  const waiting = filter === 'all' && !text ? coming : [];
  // The first heading shares its line with the two buttons.
  const first =
    filter === 'requests' ? '' : waiting.length ? 'Pending' : shown[0] ? monthOf(shown[0].at) : '';
  let month = first;
  const round = 'flex size-9 items-center justify-center rounded-full';
  return (
    <div className='mx-auto max-w-xl px-4 pb-28'>
      <div className='flex items-center gap-2 pt-1 pb-1'>
        <h2 className='flex-1 text-[20px] font-medium'>{first}</h2>
        <button
          type='button'
          aria-label='Filter'
          aria-pressed={filtering}
          className={cn(round, filtering || filter !== 'all' ? 'bg-black text-white' : 'bg-[#eceff6]')}
          onClick={() => setFiltering(!filtering)}
        >
          <SlidersHorizontal className='size-4.5' />
        </button>
        <button
          type='button'
          aria-label='Search'
          aria-pressed={searching}
          className={cn(round, searching ? 'bg-black text-white' : 'bg-[#eceff6]')}
          onClick={() => (setSearching(!searching), setText(''))}
        >
          {searching ? <X className='size-4.5' /> : <Search className='size-4.5' />}
        </button>
      </div>
      {searching && (
        <input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder='Name or amount'
          aria-label='Search activity'
          className='mt-3 h-12 w-full rounded-full border border-[#929496] px-5 text-[15px] outline-none focus:border-black'
        />
      )}
      {filtering && (
        <div className='flex flex-wrap gap-2 pt-3'>
          {(['all', 'in', 'out', 'requests'] as const).map((f) => (
            <button
              key={f}
              type='button'
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={cn(
                'h-9 rounded-full px-4 text-[14px]',
                filter === f ? 'bg-black text-white' : 'bg-[#eceff6]'
              )}
            >
              {{ all: 'All', in: 'Received', out: 'Paid', requests: 'Requests' }[f]}
            </button>
          ))}
        </div>
      )}
      <Coming transfers={waiting} />
      {filter === 'requests'
        ? requests.map((r) => <RequestLine key={r.id} request={r} />)
        : shown.slice(0, 200).map((t) => {
            const name = monthOf(t.at);
            const head = name !== month;
            month = name;
            return (
              <div key={t.id}>
                {head && <h2 className='pt-5 pb-1 text-[20px] font-medium'>{name}</h2>}
                <TxnLine txn={t} />
              </div>
            );
          })}
      {((filter === 'requests' && !requests.length) ||
        (filter !== 'requests' && !shown.length && !waiting.length)) && (
        <p className='py-14 text-center text-[15px] text-[#5f6166]'>
          {txns.length
            ? 'Nothing matches.'
            : 'Nothing here yet. Send money or pay with PayPal to get started.'}
        </p>
      )}
    </div>
  );
}

export function TxnScreen({ id }: { id: string }): React.JSX.Element {
  const { navigate } = useNav();
  const txn = useMoney((s) => s.txns.find((t) => t.id === id));
  bank.use((s) => s.disputes);
  if (!txn)
    return (
      <Page title='Activity'>
        <p>This payment is no longer available.</p>
      </Page>
    );
  const dispute = disputeOf(id);
  const name = partner(txn);
  const protectedPayment = txn.amountCents < 0 && txn.ref !== 'paypal:friends';
  return (
    <Page>
      <div className='flex flex-col items-center pt-2 pb-6 text-center'>
        {isPerson(txn) ? (
          <Avatar src={acquaintances().find((a) => a.name === name)?.avatarUrl} name={name} size={72} />
        ) : (
          <MerchantIcon txn={txn} size={72} />
        )}
        <p className='pt-3 text-[17px] font-medium'>{name}</p>
        <p className={cn(display, 'pt-1 text-[48px] leading-none font-extrabold tracking-[-0.03em]')}>
          {usd(txn.amountCents, { sign: true })}
        </p>
        <p className='pt-2 text-[14px] text-[#5f6166]'>
          {kindOf(txn)} · {midDate(txn.at)}
        </p>
      </div>
      <div className='space-y-4'>
        <Facts
          rows={[
            [
              'Status',
              txn.status === 'declined' ? 'Declined' : txn.status === 'refunded' ? 'Refunded' : 'Completed'
            ],
            ['Paid with', sourceName(txn.cardId ? { cardId: txn.cardId } : { accountId: txn.accountId })],
            txn.memo && ['Note', txn.memo],
            ['Transaction ID', payPalId(txn.id)]
          ]}
        />
        {dispute && (
          <Note>
            <b className='font-medium'>
              {
                {
                  open: 'We are looking into it',
                  won: 'Decided for you',
                  lost: 'Case closed',
                  withdrawn: 'You closed this case'
                }[dispute.status]
              }
            </b>
            <span className='block pt-1'>
              {dispute.letter ?? `${dispute.reason}. The seller has a few days to answer.`}
            </span>
          </Note>
        )}
        {dispute?.status === 'open' && (
          <Pill kind='grey' onClick={() => withdrawDispute(dispute.id)}>
            Close the case
          </Pill>
        )}
        {!dispute && protectedPayment && canDispute(id) === true && (
          <Pill kind='grey' onClick={() => navigate(`/resolution/new/${id}`)}>
            Report a problem
          </Pill>
        )}
        {txn.ref === 'paypal:friends' && txn.status !== 'declined' && (
          <p className='text-[13px] text-[#5f6166]'>
            Payments to friends and family are not covered by Purchase Protection. Ask {name.split(' ')[0]} to
            send it back if something went wrong.
          </p>
        )}
      </div>
    </Page>
  );
}

export function AccountsTab({ wallet }: { wallet: MoneyAccount }): React.JSX.Element {
  const { navigate } = useNav();
  const { linked, preferred } = bank.use((s) => s.paypal);
  useMoney((s) => s.accounts);
  const [open, setOpen] = useState<string>();
  return (
    <div className='mx-auto max-w-xl px-4 pb-28'>
      <button
        type='button'
        onClick={() => navigate('/transfer')}
        className='mt-2 flex w-full items-center justify-between rounded-3xl bg-[#002992] p-5 text-left text-white'
      >
        <span>
          <span className='block text-[14px] text-white/85'>PayPal balance</span>
          <span
            className={cn(display, 'block pt-1 text-[34px] leading-none font-extrabold tracking-[-0.02em]')}
          >
            {usd(wallet.balanceCents)}
          </span>
        </span>
        <span className='rounded-full bg-[#5fcdfe] px-4 py-2 text-[14px] font-medium text-black'>
          Transfer
        </span>
      </button>
      <div className='flex items-center justify-between pt-7'>
        <h2 className='text-[20px] font-medium'>Linked</h2>
        <button
          type='button'
          aria-label='Link a card or bank'
          onClick={() => navigate('/accounts/link')}
          className='flex size-9 items-center justify-center rounded-full bg-[#eceff6]'
        >
          <Plus className='size-5' />
        </button>
      </div>
      {linked.map((source) => {
        const key = 'cardId' in source ? source.cardId : source.accountId;
        const main = preferred && ('cardId' in preferred ? preferred.cardId : preferred.accountId) === key;
        return (
          <div key={key} className='border-b border-[#e9ebf1] last:border-0'>
            <Line
              icon={
                <RoundIcon>
                  {'cardId' in source ? (
                    <CreditCard className='size-5' strokeWidth={1.6} />
                  ) : (
                    <Landmark className='size-5' strokeWidth={1.6} />
                  )}
                </RoundIcon>
              }
              title={sourceName(source)}
              detail={main ? 'Preferred' : 'cardId' in source ? 'Card' : 'Bank account'}
              onClick={() => setOpen(open === key ? undefined : key)}
            />
            {open === key && (
              <div className='grid grid-cols-2 gap-3 pb-4'>
                <Pill kind='grey' className='h-10!' onClick={() => preferMethod(main ? undefined : source)}>
                  {main ? 'Not preferred' : 'Prefer this'}
                </Pill>
                <Pill kind='danger' className='h-10!' onClick={() => unlinkMethod(source)}>
                  Remove
                </Pill>
              </div>
            )}
          </div>
        );
      })}
      {!linked.length && (
        <p className='py-6 text-[15px] text-[#5f6166]'>No card or bank account linked yet.</p>
      )}
    </div>
  );
}

export function LinkScreen(): React.JSX.Element {
  const { back } = useNav();
  useMoney((s) => ({ a: s.accounts, c: s.cards }));
  bank.use((s) => s.paypal);
  const [typing, setTyping] = useState(false);
  const banks = listPaymentSources().filter((s) => !s.card && isDeposit(s.account) && !isLinked(s.source));
  const cards = listPaymentSources().filter(
    (s) => s.card && !isLinked(s.source) && !s.card.label.endsWith('(replaced)')
  );
  const link = (source: PaySource): void => {
    linkMethod(source);
    toast(`${sourceName(source)} is linked.`);
    back();
  };
  return (
    <Page title='Link a card or bank'>
      {banks.length > 0 && <h2 className='pt-2 text-[17px] font-medium'>Your banks</h2>}
      {banks.map((s) => (
        <Line
          key={s.key}
          icon={
            <RoundIcon>
              <Landmark className='size-5' strokeWidth={1.6} />
            </RoundIcon>
          }
          title={s.title}
          detail={s.disabled ?? s.detail}
          onClick={s.disabled ? undefined : () => link(s.source)}
        />
      ))}
      {cards.length > 0 && <h2 className='pt-6 text-[17px] font-medium'>Your cards</h2>}
      {cards.map((s) => (
        <Line
          key={s.key}
          icon={
            <RoundIcon>
              <CreditCard className='size-5' strokeWidth={1.6} />
            </RoundIcon>
          }
          title={s.title}
          detail={s.disabled ?? s.detail}
          onClick={s.disabled ? undefined : () => link(s.source)}
        />
      ))}
      <div className='pt-6'>
        {typing ? (
          <CardForm submitLabel='Link card' onCard={(card) => link({ cardId: card.id })} />
        ) : (
          <Pill kind='grey' onClick={() => setTyping(true)}>
            Enter a card number
          </Pill>
        )}
      </div>
    </Page>
  );
}

/** Balance to bank, at once for a fee or in one to three days for free. */
export function TransferScreen({ wallet }: { wallet: MoneyAccount }): React.JSX.Element {
  const { navigate } = useNav();
  const linked = bank.use((s) => s.paypal.linked);
  const targets = linked.filter((l) => !('cardId' in l));
  const [amount, setAmount] = useState(wallet.balanceCents > 0 ? (wallet.balanceCents / 100).toFixed(2) : '');
  const [to, setTo] = useState<PaySource | undefined>(targets[0]);
  const [instant, setInstant] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const cents = centsOf(amount);
  const fee = PAYPAL_FEES.instant(cents);
  if (done)
    return (
      <Page
        title={`${usd(cents - (instant ? fee : 0))} is on its way`}
        footer={<Pill onClick={() => navigate('/', { replace: true })}>Done</Pill>}
      >
        <p className='text-[15px] text-[#5f6166]'>
          {instant
            ? 'It should be in your account within minutes.'
            : 'It arrives in one to three banking days.'}{' '}
          We send you an email with the details.
        </p>
      </Page>
    );
  if (!targets.length)
    return (
      <Page
        title='Transfer money'
        footer={<Pill onClick={() => navigate('/accounts/link')}>Link a bank</Pill>}
      >
        <p className='text-[15px] text-[#5f6166]'>Link a bank account to move your balance there.</p>
      </Page>
    );
  const submit = (): void => {
    if (!to) return;
    const result = withdraw({ amountCents: cents, to, instant });
    if (result.ok) setDone(true);
    else setProblem(result.message);
  };
  return (
    <Page
      title='Transfer money'
      footer={
        <Pill disabled={!cents || !to} onClick={submit}>
          Transfer {usd(cents)}
        </Pill>
      }
    >
      <BigAmount value={amount} onChange={(v) => (setAmount(v), setProblem(null))} error={problem} />
      <p className='pb-5 text-center text-[14px] text-[#5f6166]'>
        {usd(Math.max(0, availableCents(wallet)))} available
      </p>
      <div role='radiogroup' aria-label='Speed' className='mb-4 rounded-2xl bg-[#f6f7fb] px-4'>
        {[
          { now: true, title: 'In minutes', detail: `1.75% fee, ${usd(fee)}` },
          { now: false, title: 'In 1 to 3 days', detail: 'No fee' }
        ].map((o) => (
          <label
            key={o.title}
            className='flex min-h-14 cursor-pointer items-center border-b border-[#e9ebf1] last:border-0'
          >
            <span className='flex-1 py-2 text-[15px]'>
              {o.title}
              <span className='block text-[13px] text-[#5f6166]'>{o.detail}</span>
            </span>
            <input
              type='radio'
              name='speed'
              checked={instant === o.now}
              onChange={() => setInstant(o.now)}
              className='size-5 accent-black'
            />
          </label>
        ))}
      </div>
      <BankChoice value={to} options={targets} onChange={setTo} />
    </Page>
  );
}
const BankChoice = ({
  value,
  options,
  onChange
}: {
  value?: PaySource;
  options: PaySource[];
  onChange: (s: PaySource) => void;
}): React.JSX.Element => (
  <div role='radiogroup' aria-label='Bank account' className='rounded-2xl bg-[#f6f7fb] px-4'>
    {options.map((o) => (
      <label
        key={sourceName(o)}
        className='flex min-h-14 cursor-pointer items-center border-b border-[#e9ebf1] text-[15px] last:border-0'
      >
        <span className='flex-1'>{sourceName(o)}</span>
        <input
          type='radio'
          name='bank'
          checked={value === o || sourceName(value) === sourceName(o)}
          onChange={() => onChange(o)}
          className='size-5 accent-black'
        />
      </label>
    ))}
  </div>
);

export function AddMoney(): React.JSX.Element {
  const { navigate } = useNav();
  const targets = bank.use((s) => s.paypal.linked).filter((l) => !('cardId' in l));
  const [amount, setAmount] = useState('');
  const [from, setFrom] = useState<PaySource | undefined>(targets[0]);
  const [problem, setProblem] = useState<string | null>(null);
  const cents = centsOf(amount);
  if (!targets.length)
    return (
      <Page title='Add money' footer={<Pill onClick={() => navigate('/accounts/link')}>Link a bank</Pill>}>
        <p className='text-[15px] text-[#5f6166]'>Link a bank account first.</p>
      </Page>
    );
  const submit = (): void => {
    if (!from || 'cardId' in from) return;
    const result = topUp(from.accountId, cents);
    if (!result.ok) return setProblem(result.message);
    toast(`${usd(cents)} will be in your balance in 3 to 5 days.`);
    navigate('/', { replace: true });
  };
  return (
    <Page
      title='Add money'
      footer={
        <Pill disabled={!cents} onClick={submit}>
          Add {usd(cents)}
        </Pill>
      }
    >
      <BigAmount value={amount} onChange={(v) => (setAmount(v), setProblem(null))} error={problem} />
      <BankChoice value={from} options={targets} onChange={setFrom} />
      <p className='pt-4 text-[13px] text-[#5f6166]'>
        Money from a bank takes 3 to 5 days. You can pay straight from the bank at once.
      </p>
    </Page>
  );
}

export function SubscriptionsTab({ wallet }: { wallet: MoneyAccount }): React.JSX.Element {
  const subs = useMoney((s) =>
    Object.values(s.subscriptions).filter(
      (x) => 'accountId' in x.source && x.source.accountId === wallet.id && x.status !== 'canceled'
    )
  );
  return (
    <div className='mx-auto max-w-xl px-4 pb-28'>
      <h2 className='pt-3 text-[20px] font-medium'>Paid with PayPal</h2>
      {subs.map((s) => (
        <div key={s.id} className='border-b border-[#e9ebf1] last:border-0'>
          <Line
            icon={<MerchantIcon txn={{ merchant: s.merchant, category: s.category }} size={48} />}
            title={s.merchant}
            detail={`${s.plan}. ${s.status === 'past_due' ? 'Payment failed' : `Next ${shortDate(s.nextAt)}`}`}
            value={usd(s.amountCents)}
          />
          <button
            type='button'
            className='mb-3 ml-[60px] text-[14px] text-[#0544b5] hover:underline'
            onClick={() => (cancelSubscription(s.id), toast(`${s.merchant} is canceled.`))}
          >
            Cancel automatic payments
          </button>
        </div>
      ))}
      {!subs.length && (
        <p className='py-6 text-[15px] text-[#5f6166]'>
          Subscriptions you pay from your PayPal balance are listed here, and can be stopped here.
        </p>
      )}
    </div>
  );
}

export function TaxDocuments(): React.JSX.Element {
  useMoney((s) => s.txns.length);
  const forms = taxForms('paypal');
  return (
    <Page title='Tax documents'>
      <p className='pb-4 text-[15px] text-[#5f6166]'>
        We send you and the IRS a Form 1099-K by January 31 when you were paid more than{' '}
        {usd(CARD_FORM.cents, { compact: true })} for goods and services in more than {CARD_FORM.payments}{' '}
        payments in a year.
      </p>
      {forms.map((form) => (
        <Line
          key={form.id}
          icon={
            <RoundIcon>
              <FileText className='size-5' strokeWidth={1.6} />
            </RoundIcon>
          }
          title={`${form.year} Form ${form.form}`}
          detail={form.boxes[0][1]}
          onClick={() =>
            void saveTaxForm(form).then((path) => toast(`Saved as ${path.split('/').at(-1)} in Downloads`))
          }
        />
      ))}
      {!forms.length && <p className='text-[15px]'>There are no forms for your account.</p>}
    </Page>
  );
}

export function SettingsTab(): React.JSX.Element {
  const { navigate } = useNav();
  const account = useAccount('paypal');
  const autoTransfer = bank.use((s) => s.paypal.autoTransfer);
  const unseen = bank.use((s) => s.disputes.filter((d) => d.rail === 'paypal' && d.status === 'open').length);
  return (
    <div className='mx-auto max-w-xl px-4 pb-28'>
      <div className='flex items-center gap-4 py-4'>
        <Avatar src={account?.avatarUrl} name={account?.displayName ?? ''} size={64} />
        <div className='min-w-0'>
          <p className='text-[17px] font-medium'>{account?.displayName}</p>
          <p className='truncate text-[14px] text-[#5f6166]'>{account?.email}</p>
          <p className='text-[14px] text-[#5f6166]'>{account?.phone}</p>
        </div>
      </div>
      <div className='flex items-center gap-4 rounded-2xl bg-[#f6f7fb] p-4 text-[15px]'>
        <span className='flex-1'>
          Move money to my bank automatically
          <span className='block text-[13px] text-[#5f6166]'>
            Every payment you get goes on to your first linked bank, free, in 1 to 3 days.
          </span>
        </span>
        <Switch
          on={autoTransfer}
          colour='#000000'
          label='Move money to my bank automatically'
          onChange={(on) => bank.set((s) => void (s.paypal.autoTransfer = on))}
        />
      </div>
      <div className='pt-3'>
        <Line
          icon={
            <RoundIcon>
              <FileText className='size-5' strokeWidth={1.6} />
            </RoundIcon>
          }
          title='Invoices'
          onClick={() => navigate('/invoices')}
        />
        <Line
          icon={
            <RoundIcon>
              <ShieldCheck className='size-5' strokeWidth={1.6} />
            </RoundIcon>
          }
          title='Resolution Center'
          detail={unseen ? `${unseen} open` : undefined}
          onClick={() => navigate('/resolution')}
        />
        <Line
          icon={
            <RoundIcon>
              <ReceiptText className='size-5' strokeWidth={1.6} />
            </RoundIcon>
          }
          title='Tax documents'
          onClick={() => navigate('/tax')}
        />
        <Line
          icon={
            <RoundIcon>
              <MailQuestion className='size-5' strokeWidth={1.6} />
            </RoundIcon>
          }
          title='Contact us'
          detail='service@paypal.com'
          onClick={() => openApp('gmail', '/compose?to=service@paypal.com')}
        />
        <Line
          icon={
            <RoundIcon>
              <LogOut className='size-5' strokeWidth={1.6} />
            </RoundIcon>
          }
          title='Log out'
          onClick={() => (navigate('/', { replace: true }), signOut('paypal'))}
        />
      </div>
      <p className='pt-6 text-[13px] text-[#5f6166]'>Simulated service. No real money moves here.</p>
    </div>
  );
}

/* ------------------------------------------------------ invoices -------------------------------------------------- */

export function Invoices(): React.JSX.Element {
  const { navigate } = useNav();
  const all = bank.use((s) => s.requests).filter((r) => r.rail === 'invoice');
  const open = all.filter((r) => r.status === 'open');
  return (
    <Page title='Invoices' footer={<Pill onClick={() => navigate('/invoices/new')}>Create invoice</Pill>}>
      {all.length > 0 && (
        <div className='mb-3 grid grid-cols-2 gap-3'>
          <Note>
            <span className='block text-[13px] text-[#5f6166]'>Waiting</span>
            <span className={cn(display, 'text-[24px] font-bold')}>
              {usd(open.reduce((s, r) => s + r.amountCents, 0))}
            </span>
          </Note>
          <Note>
            <span className='block text-[13px] text-[#5f6166]'>Paid</span>
            <span className={cn(display, 'text-[24px] font-bold')}>
              {usd(all.reduce((s, r) => s + (r.paidCents ?? 0), 0))}
            </span>
          </Note>
        </div>
      )}
      {all.map((r) => (
        <RequestLine key={r.id} request={r} />
      ))}
      {!all.length && (
        <div className='py-10 text-center'>
          <ReceiptText className='mx-auto size-12' strokeWidth={1.2} />
          <p className='pt-4 text-[15px] text-[#5f6166]'>
            Send an invoice by email. Customers can pay with PayPal, or with a card and no account. The fee is
            3.49% + $0.49 when it is paid.
          </p>
        </div>
      )}
    </Page>
  );
}

interface Item {
  name: string;
  quantity: string;
  price: string;
}
export function NewInvoice(): React.JSX.Element {
  const { navigate } = useNav();
  const count = bank.use((s) => s.requests.filter((r) => r.rail === 'invoice').length);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [items, setItems] = useState<Item[]>([{ name: '', quantity: '1', price: '' }]);
  const [note, setNote] = useState('');
  const [days, setDays] = useState(30);
  const [problem, setProblem] = useState<string | null>(null);
  const lines = items
    .map((i) => ({
      name: i.name.trim(),
      quantity: Math.max(1, Math.floor(Number(i.quantity)) || 1),
      priceCents: centsOf(i.price)
    }))
    .filter((i) => i.name && i.priceCents);
  const total = lines.reduce((s, i) => s + i.quantity * i.priceCents, 0);
  const change = (index: number, patch: Partial<Item>): void =>
    setItems(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  const known = acquaintances()
    .filter(
      (a) => name.length > 1 && !email && a.handles.email && a.name.toLowerCase().includes(name.toLowerCase())
    )
    .slice(0, 3);
  const send = (): void => {
    const actor = personBehind(email, name);
    if (typeof actor === 'string') return setProblem(actor);
    const request = requestMoney({
      rail: 'invoice',
      actorId: actor.id,
      handle: email.trim(),
      amountCents: total,
      note: note.trim(),
      items: lines,
      number: String(count + 1).padStart(4, '0'),
      dueAt: clock.now() + days * DAY
    });
    toast('Your invoice was sent.');
    navigate(`/requests/${request.id}`, { replace: true });
  };
  return (
    <Page
      title='New invoice'
      footer={
        <Pill disabled={!total || !email || !name} onClick={send}>
          {total ? `Send invoice for ${usd(total)}` : 'Send invoice'}
        </Pill>
      }
    >
      <div className='space-y-3'>
        <Input label='Customer' value={name} onChange={setName} maxLength={60} />
        {known.map((a) => (
          <Line
            key={a.id}
            icon={<Avatar src={a.avatarUrl} name={a.name} size={40} />}
            title={a.name}
            detail={a.handles.email}
            onClick={() => (setName(a.name), setEmail(a.handles.email!))}
          />
        ))}
        <Input
          label='Their email'
          value={email}
          onChange={(v) => (setEmail(v), setProblem(null))}
          inputMode='email'
          error={problem}
        />
        <h2 className='pt-3 text-[17px] font-medium'>Items</h2>
        {items.map((item, i) => (
          <div key={i} className='space-y-2 rounded-2xl bg-[#f6f7fb] p-3'>
            <Input
              label='Item or service'
              value={item.name}
              onChange={(v) => change(i, { name: v })}
              maxLength={80}
            />
            <div className='grid grid-cols-[1fr_2fr_auto] items-center gap-2'>
              <Input
                label='Quantity'
                value={item.quantity}
                onChange={(v) => change(i, { quantity: v.replace(/\D/g, '').slice(0, 5) })}
                inputMode='numeric'
              />
              <Input
                label='Price in dollars'
                value={item.price}
                onChange={(v) => change(i, { price: v.replace(/[^\d.]/g, '').slice(0, 10) })}
                inputMode='decimal'
              />
              {items.length > 1 && (
                <button
                  type='button'
                  aria-label='Remove item'
                  onClick={() => setItems(items.filter((_, n) => n !== i))}
                  className='flex size-10 items-center justify-center rounded-full hover:bg-[#eceff6]'
                >
                  <X className='size-5' />
                </button>
              )}
            </div>
          </div>
        ))}
        {items.length < 20 && (
          <Pill kind='grey' onClick={() => setItems([...items, { name: '', quantity: '1', price: '' }])}>
            <Plus className='size-4.5' /> Add an item
          </Pill>
        )}
        <Input label='Note to customer' value={note} onChange={setNote} maxLength={400} />
        <div className='flex gap-2 pt-1' role='group' aria-label='Due in'>
          {[7, 14, 30].map((d) => (
            <button
              key={d}
              type='button'
              aria-pressed={days === d}
              onClick={() => setDays(d)}
              className={cn(
                'h-10 flex-1 rounded-full text-[14px]',
                days === d ? 'bg-black text-white' : 'bg-[#eceff6]'
              )}
            >
              Due in {d} days
            </button>
          ))}
        </div>
      </div>
    </Page>
  );
}

/* ------------------------------------------------- resolution center ---------------------------------------------- */

export function Resolution(): React.JSX.Element {
  const { navigate } = useNav();
  const cases = bank.use((s) => s.disputes.filter((d) => d.rail === 'paypal'));
  return (
    <Page title='Resolution Center'>
      <Note>
        <b className='font-medium'>Purchase Protection</b>
        <span className='block pt-1'>
          If something you paid for with PayPal never arrives, or is not what the seller promised, you can get
          the full price back. Open a case within 120 days. Payments to friends and family do not count.
        </span>
      </Note>
      {cases.map((d) => (
        <Line
          key={d.id}
          title={partner({ merchant: d.merchant } as Txn)}
          detail={`${d.reason}. ${{ open: 'Open', won: 'Money back', lost: 'Closed', withdrawn: 'Closed by you' }[d.status]}`}
          value={usd(d.amountCents)}
          onClick={() => navigate(`/activity/${d.txnId}`)}
        />
      ))}
      <div className='pt-5'>
        <Pill kind='grey' onClick={() => navigate('/activity')}>
          Choose a payment to report
        </Pill>
      </div>
    </Page>
  );
}

export function NewCase({ txnId }: { txnId: string }): React.JSX.Element {
  const { navigate } = useNav();
  const txn = useMoney((s) => s.txns.find((t) => t.id === txnId));
  const [reason, setReason] = useState<string>();
  const [text, setText] = useState('');
  const allowed = canDispute(txnId);
  if (!txn || allowed !== true)
    return (
      <Page title='Report a problem'>
        <Note tone='bad'>
          {typeof allowed === 'string' ? allowed : 'This payment is no longer available.'}
        </Note>
      </Page>
    );
  const send = (): void => {
    if (!reason || !openDispute({ txnId, rail: 'paypal', reason, text: text.trim() })) return;
    toast('Your case is open. The seller can answer now.');
    navigate(`/activity/${txnId}`, { replace: true });
  };
  return (
    <Page
      title='What went wrong?'
      footer={
        <Pill disabled={!reason || text.trim().length < 10} onClick={send}>
          Open a case
        </Pill>
      }
    >
      <p className='pb-4 text-[15px] text-[#5f6166]'>
        {partner(txn)}, {usd(-txn.amountCents)} on {midDate(txn.at)}
      </p>
      <div role='radiogroup' className='mb-4 rounded-2xl bg-[#f6f7fb] px-4'>
        {DISPUTE_REASONS.map((r) => (
          <label
            key={r}
            className='flex min-h-13 cursor-pointer items-center border-b border-[#e9ebf1] text-[15px] last:border-0'
          >
            <span className='flex-1'>{r}</span>
            <input
              type='radio'
              name='reason'
              checked={reason === r}
              onChange={() => setReason(r)}
              className='size-5 accent-black'
            />
          </label>
        ))}
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={1000}
        rows={5}
        aria-label='Tell us what happened'
        placeholder='Tell us what happened: what you ordered, when, and what the seller said.'
        className='w-full rounded-xl border border-[#929496] p-4 text-[15px] outline-none focus:border-black'
      />
    </Page>
  );
}

import { useState } from 'react';
import cn from 'clsx';
import {
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  Plus,
  RefreshCcw,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  TrendingUp
} from 'lucide-react';
import { openApp, toast } from '@/os/api';
import { clock } from '@/kernel/clock';
import { issueCard, usd } from '@/world/money';
import { isDeposit, setCard } from '../../engine/accounts';
import { dayOf, eastern } from '../../engine/calendar';
import { isReplaced, replaceCard } from '../../engine/fraud';
import { CardArt } from '../kit/card-art';
import { useMoney } from '../kit/hooks';
import { confirmPin } from '../kit/pin';
import { askText } from './account';
import {
  Button,
  Card,
  Choice,
  Empty,
  Facts,
  Field,
  Heading,
  Note,
  parseCents,
  Row,
  Screen,
  Switch,
  title,
  useNav
} from './kit';
import { TxnRow } from './txn-list';
import type { PaymentCard } from '@/contracts/money';

const nameOnCard = (card: PaymentCard): string =>
  `${card.kind === 'debit' ? 'DEBIT/ATM CARD' : card.kind === 'credit' ? 'CREDIT CARD' : card.label.toUpperCase()} (...${card.last4})`;

const useChaseCards = (): PaymentCard[] =>
  useMoney((s) =>
    Object.values(s.cards)
      .filter(
        (c) =>
          s.accounts[c.accountId]?.institution === 'chase' && s.accounts[c.accountId]?.status !== 'closed'
      )
      .sort((a, b) => a.createdAt - b.createdAt)
  );

export function Cards(): React.JSX.Element {
  const { navigate } = useNav();
  const all = useChaseCards();
  const live = all.filter((c) => !isReplaced(c));
  const old = all.filter(isReplaced);
  return (
    <Screen title='Cards' tone='band'>
      <div className='grid gap-5 p-4'>
        {live.map((card) => (
          <button
            key={card.id}
            type='button'
            onClick={() => navigate(`/cards/${card.id}`)}
            className='block text-left'
          >
            <CardArt card={card} />
            <span className='flex items-center justify-between px-1 pt-2 text-[14px]'>
              <span>{nameOnCard(card)}</span>
              <span
                className={cn('flex items-center gap-1', card.frozen ? 'text-[#bf2155]' : 'text-[#5c5f61]')}
              >
                {card.frozen ? <Lock className='size-3.5' /> : <LockOpen className='size-3.5' />}
                {card.frozen ? 'Locked' : 'Active'}
              </span>
            </span>
          </button>
        ))}
        {!live.length && <Empty title='You have no cards with us' />}
        <Card>
          <Row
            icon={<Plus strokeWidth={1.5} />}
            detail='An extra number for one shop, with its own limit'
            onClick={() => navigate('/cards/new')}
          >
            Create a virtual card
          </Row>
          <Row icon={<CreditCard strokeWidth={1.5} />} onClick={() => navigate('/open')}>
            Apply for a credit card
          </Row>
        </Card>
        {old.length > 0 && (
          <p className='text-[13px] text-[#5c5f61]'>
            Closed numbers: {old.map((c) => `...${c.last4}`).join(', ')}
          </p>
        )}
      </div>
    </Screen>
  );
}

const copy = (text: string, what: string): void =>
  void navigator.clipboard
    .writeText(text)
    .then(() => toast(`${what} copied`))
    .catch(() => toast('Your browser does not allow copying here.'));

export function CardScreen({ id }: { id: string }): React.JSX.Element {
  const { navigate } = useNav();
  const card = useMoney((s) => s.cards[id]);
  const account = useMoney((s) => (card ? s.accounts[card.accountId] : undefined));
  const txns = useMoney((s) => s.txns.filter((t) => t.cardId === id));
  const subscriptions = useMoney((s) =>
    Object.values(s.subscriptions).filter(
      (x) => 'cardId' in x.source && x.source.cardId === id && x.status !== 'canceled'
    )
  );
  const [shown, setShown] = useState(false);
  if (!card || !account)
    return (
      <Screen title='Card'>
        <Empty title='This card does not exist' />
      </Screen>
    );
  const replaced = isReplaced(card);
  const day = dayOf(clock.now());
  const spent = txns
    .filter((t) => t.at >= eastern(day.year, day.month, 1) && t.status !== 'declined')
    .reduce((s, t) => s - t.amountCents, 0);
  const reveal = async (): Promise<void> => {
    if (shown) setShown(false);
    else if (await confirmPin('Show your card details')) setShown(true);
  };
  const limit = async (): Promise<void> => {
    const text = await askText(
      'Spending limit per month',
      card.monthlyLimitCents ? String(card.monthlyLimitCents / 100) : '',
      'In dollars. Leave empty for no limit.'
    );
    if (text === undefined) return;
    const cents = parseCents(text);
    setCard(id, { monthlyLimitCents: cents || undefined });
    toast(cents ? `This card now stops at ${usd(cents)} a month.` : 'The limit was removed.');
  };
  const replace = async (): Promise<void> => {
    if (
      !(await confirmPin(
        'Replace this card?',
        `Card ...${card.last4} stops working now. The new number is ready at once, and your subscriptions move to it.`
      ))
    )
      return;
    const fresh = replaceCard(id);
    if (!fresh) return;
    toast(`Your new card ends in ${fresh.last4}.`);
    navigate(`/cards/${fresh.id}`, { replace: true });
  };
  return (
    <Screen
      title={card.kind === 'credit' ? 'Credit card' : card.kind === 'debit' ? 'Debit card' : 'Virtual card'}
    >
      <div className='bg-[#f5f7f8] px-8 py-6'>
        <CardArt card={card} reveal={shown} className='mx-auto max-w-[330px]' />
        <div className='mt-4 flex justify-center gap-3'>
          <button
            type='button'
            onClick={() => void reveal()}
            className='flex h-10 items-center gap-2 rounded-full border border-[#0060f0] bg-white px-4 text-[14px] font-semibold text-[#0060f0]'
          >
            {shown ? <EyeOff className='size-4' /> : <Eye className='size-4' />}{' '}
            {shown ? 'Hide details' : 'Show details'}
          </button>
          {shown && (
            <button
              type='button'
              onClick={() => copy(card.pan, 'Card number')}
              className='flex h-10 items-center gap-2 rounded-full border border-[#0060f0] bg-white px-4 text-[14px] font-semibold text-[#0060f0]'
            >
              <Copy className='size-4' /> Copy number
            </button>
          )}
        </div>
      </div>
      {replaced ? (
        <Note>This number was replaced and no longer works.</Note>
      ) : (
        <>
          <div className='flex items-center gap-3 px-4 pt-5'>
            <div className='flex-1'>
              <p className='text-[15px]'>{nameOnCard(card)}</p>
              <p className='text-[13px] text-[#5c5f61]'>{title(account)}</p>
            </div>
            <span className='text-[14px]'>{card.frozen ? 'Locked' : 'Unlocked'}</span>
            <Switch label='Lock card' on={card.frozen} onChange={(frozen) => setCard(id, { frozen })} />
          </div>
          {card.frozen ? (
            <Note>
              <b>You&apos;ve locked your card.</b> New purchases are declined, subscriptions too. Unlock it
              any time.
            </Note>
          ) : (
            <p className='px-4 pt-3 text-[14px] text-[#414042]'>
              Misplaced your card? Lock it to stop new purchases while you look for it. If it is gone, replace
              it.
            </p>
          )}
          <Heading>Manage</Heading>
          <Row
            icon={<SlidersHorizontal strokeWidth={1.5} />}
            detail={
              card.monthlyLimitCents
                ? `${usd(spent)} of ${usd(card.monthlyLimitCents)} used this month`
                : 'No limit'
            }
            onClick={() => void limit()}
          >
            Monthly spending limit
          </Row>
          {card.kind === 'credit' && (
            <Row
              icon={<TrendingUp strokeWidth={1.5} />}
              detail={`${usd(account.creditLimitCents ?? 0)} now`}
              onClick={() =>
                navigate(
                  `/support/chat?about=${encodeURIComponent(`I would like a higher credit limit on my card ending in ${card.last4}. `)}`
                )
              }
            >
              Request a credit limit increase
            </Row>
          )}
          {card.kind !== 'virtual' && (
            <Row
              icon={<RefreshCcw strokeWidth={1.5} />}
              detail='Lost, stolen or used by somebody else'
              onClick={() => void replace()}
            >
              Replace card
            </Row>
          )}
          <Row
            icon={<Smartphone strokeWidth={1.5} />}
            detail='Pay with your phone'
            onClick={() => openApp('wallet', `/card/${id}`)}
          >
            Google Wallet
          </Row>
          {card.kind === 'virtual' && (
            <Row
              icon={<Trash2 strokeWidth={1.5} />}
              detail='Payments on this number are declined from now on'
              onClick={() => {
                setCard(id, { frozen: true, label: `${card.label} (replaced)` });
                toast('The virtual card is closed.');
                navigate('/cards', { replace: true });
              }}
            >
              Close virtual card
            </Row>
          )}
        </>
      )}
      <Facts
        rows={[
          ['Name on card', card.holder],
          ['Expires', `${String(card.expMonth).padStart(2, '0')}/${card.expYear}`],
          ['Billing ZIP code', card.zip]
        ]}
      />
      {subscriptions.length > 0 && (
        <>
          <Heading>Stored with merchants</Heading>
          {subscriptions.map((s) => (
            <Row
              key={s.id}
              value={`${usd(s.amountCents)} / ${s.interval}`}
              detail={s.status === 'past_due' ? 'Payment failed, they will try again' : s.plan}
            >
              {s.merchant}
            </Row>
          ))}
        </>
      )}
      <Heading>Recent activity</Heading>
      {txns.length ? (
        txns
          .slice(0, 15)
          .map((t) => (
            <TxnRow key={t.id} txn={t} onOpen={() => navigate(`/account/${account.id}/txn/${t.id}`)} />
          ))
      ) : (
        <p className='px-4 text-[14px] text-[#5c5f61]'>This card has not been used yet.</p>
      )}
    </Screen>
  );
}

export function NewVirtualCard(): React.JSX.Element {
  const { navigate } = useNav();
  const accounts = useMoney((s) =>
    Object.values(s.accounts).filter(
      (a) =>
        a.institution === 'chase' &&
        a.status === 'active' &&
        (isDeposit(a) || a.kind === 'credit') &&
        a.kind !== 'savings'
    )
  );
  const [account, setAccount] = useState(accounts[0]?.id);
  const [label, setLabel] = useState('');
  const [limit, setLimit] = useState('');
  const create = (): void => {
    if (!account) return;
    const card = issueCard({
      accountId: account,
      kind: 'virtual',
      label: label.trim(),
      monthlyLimitCents: parseCents(limit) || undefined
    });
    navigate(`/cards/${card.id}`, { replace: true });
  };
  return (
    <Screen
      title='Create a virtual card'
      cancel='/cards'
      footer={
        <Button disabled={!label.trim() || !account} onClick={create}>
          Create card
        </Button>
      }
    >
      <p className='px-4 pt-4 text-[15px]'>
        A number of its own for one shop or one project. When it leaks, close it and keep your card.
      </p>
      <Choice
        label='Charges go to'
        value={account}
        options={accounts.map((a) => ({ value: a.id, label: title(a) }))}
        onChange={setAccount}
      />
      <Field
        label='Name of the card'
        value={label}
        onChange={setLabel}
        maxLength={24}
        placeholder='Cloud servers'
        autoFocus
      />
      <Field
        label='Limit per month in dollars (optional)'
        value={limit}
        onChange={(v) => setLimit(v.replace(/[^\d.]/g, ''))}
        inputMode='decimal'
        maxLength={9}
      />
    </Screen>
  );
}

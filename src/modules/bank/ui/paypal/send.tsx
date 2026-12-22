import { useMemo, useState } from 'react';
import cn from 'clsx';
import { Check, Search, UserPlus } from 'lucide-react';
import { Avatar } from '@/ui/avatar';
import { sameSource } from '@/ui/payment-sources';
import { getActor } from '@/world/actors';
import { availableCents, usd } from '@/world/money';
import { asksThrough, legalName, ownerOf } from '@/world/pay';
import { openPayment } from '@/ui/pay';
import { payPalAccount, PAYPAL_SEND_LIMIT, preferMethod, quoteSend, sendOnPayPal } from '../../engine/paypal';
import { acquaintances, personBehind, requestMoney } from '../../engine/people';
import { bank } from '../../engine/state';
import { useMoney } from '../kit/hooks';
import { display, Facts, Input, Note, Page, Pill, sourceName, useNav } from './kit';
import type { Actor } from '@/contracts/actors';
import type { PaySource } from '@/contracts/money';

export const centsOf = (text: string): number => Math.round(Number(text) * 100) || 0;

/** The amount as big as the screen allows. */
export function BigAmount({
  value,
  onChange,
  error
}: {
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
}): React.JSX.Element {
  const size = value.length > 8 ? 44 : value.length > 5 ? 60 : 84;
  return (
    <div className='py-6 text-center'>
      <label
        className={cn(
          display,
          'inline-flex max-w-full items-start justify-center leading-none font-black tracking-[-0.04em]'
        )}
        style={{ fontSize: size }}
      >
        <span className='sr-only'>Amount in US dollars</span>
        <span className='mt-[0.08em] mr-[0.06em] text-[0.42em] font-bold'>$</span>
        <input
          inputMode='decimal'
          value={value}
          autoFocus
          placeholder='0'
          autoComplete='off'
          onChange={(event) => {
            const next = event.target.value.replace(/[^\d.]/g, '').replace(/^0+(?=\d)/, '');
            if (/^\d{0,7}(\.\d{0,2})?$/.test(next)) onChange(next);
          }}
          className='field-sizing-content min-w-[0.62em] bg-transparent outline-none placeholder:text-[#d6d6d6]'
        />
      </label>
      {error && (
        <p role='alert' className='pt-3 text-[14px] text-[#c4122f]'>
          {error}
        </p>
      )}
    </div>
  );
}

export function SendTab(): React.JSX.Element {
  const { navigate, path } = useNav();
  const query = new URLSearchParams(path.split('?')[1]);
  const [amount, setAmount] = useState(query.get('amount') ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const cents = centsOf(amount);
  const go = (mode: 'send' | 'request'): void => {
    if (cents < 1) return setProblem('Enter an amount first.');
    if (cents > PAYPAL_SEND_LIMIT) return setProblem(`Up to ${usd(PAYPAL_SEND_LIMIT)} in one payment.`);
    const rest = ['to', 'handle', 'note', 'ask'].flatMap((key) => {
      const value = query.get(key);
      return value ? [`&${key}=${encodeURIComponent(value)}`] : [];
    });
    navigate(`/${mode}/who?amount=${amount}${rest.join('')}`);
  };
  const wallet = payPalAccount();
  return (
    <div className='mx-auto max-w-xl px-4 pb-28'>
      <BigAmount value={amount} onChange={(v) => (setAmount(v), setProblem(null))} error={problem} />
      <p className='mx-auto mb-8 w-fit rounded-full bg-[#eceff6] px-4 py-2 text-[14px] font-medium'>USD</p>
      <div className='grid grid-cols-2 gap-3'>
        <Pill onClick={() => go('request')}>Request</Pill>
        <Pill onClick={() => go('send')}>Send</Pill>
      </div>
      {wallet && (
        <p className='pt-5 text-center text-[14px] text-[#5f6166]'>
          {usd(wallet.balanceCents)} in your balance
        </p>
      )}
    </div>
  );
}

const Person = ({
  actor,
  detail,
  onClick
}: {
  actor: Actor;
  detail: string;
  onClick: () => void;
}): React.JSX.Element => (
  <button
    type='button'
    onClick={onClick}
    className='-mx-2 flex min-h-16 w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 text-left hover:bg-[#f6f7fb]'
  >
    <Avatar src={actor.avatarUrl} name={actor.name} size={44} />
    <span className='min-w-0'>
      <span className='block truncate text-[15px] font-medium'>{actor.name}</span>
      <span className='block truncate text-[14px] text-[#5f6166]'>{detail}</span>
    </span>
  </button>
);

function Who({ onPick }: { onPick: (actor: Actor, handle: string) => void }): React.JSX.Element {
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const people = useMemo(() => acquaintances(), []);
  const wanted = text.trim().toLowerCase();
  const hits = people
    .filter((a) => [a.name, a.handles.email, a.handles.phone].some((v) => v?.toLowerCase().includes(wanted)))
    .slice(0, 30);
  const looksNew = /@.+\..+|\d{7,}/.test(text.replace(/[ ()-]/g, '')) && !hits.length;
  const add = (): void => {
    const actor = personBehind(text, name);
    if (typeof actor === 'string') setProblem(actor);
    else onPick(actor, text.trim());
  };
  return (
    <Page title='Who is it for?'>
      <label className='mb-3 flex h-12 items-center gap-3 rounded-full border border-[#929496] px-4 focus-within:border-black'>
        <Search className='size-5 text-[#5f6166]' />
        <input
          value={text}
          autoFocus
          onChange={(e) => (setText(e.target.value), setProblem(null))}
          placeholder='Name, email or mobile'
          aria-label='Name, email or mobile'
          className='min-w-0 flex-1 bg-transparent text-[15px] outline-none'
        />
      </label>
      {looksNew ? (
        <div className='space-y-4 pt-2'>
          <p className='flex items-center gap-3 text-[15px]'>
            <UserPlus className='size-5' /> Somebody new. What is their name?
          </p>
          <Input label='First and last name' value={name} onChange={setName} error={problem} maxLength={60} />
          <Pill disabled={name.trim().length < 2} onClick={add}>
            Continue
          </Pill>
        </div>
      ) : (
        hits.map((a) => {
          const handle = a.handles.email ?? a.handles.phone ?? '';
          return <Person key={a.id} actor={a} detail={handle} onClick={() => onPick(a, handle)} />;
        })
      )}
      {!hits.length && !looksNew && (
        <p className='px-4 py-10 text-center text-[15px] text-[#5f6166]'>
          {wanted
            ? 'Nobody you know. Type their whole email or mobile number.'
            : 'Type an email address or mobile number.'}
        </p>
      )}
    </Page>
  );
}

/** Radio list of everything the player can pay with. */
export function Methods({
  value,
  onChange,
  balance = true
}: {
  value: PaySource | undefined;
  onChange: (source: PaySource) => void;
  balance?: boolean;
}): React.JSX.Element {
  const wallet = payPalAccount();
  const linked = bank.use((s) => s.paypal.linked);
  useMoney((s) => s.accounts);
  const all: PaySource[] = [...(balance && wallet ? [{ accountId: wallet.id }] : []), ...linked];
  return (
    <div role='radiogroup' className='rounded-2xl bg-[#f6f7fb] px-4'>
      {all.map((source) => {
        const isWallet = 'accountId' in source && source.accountId === wallet?.id;
        const key = 'cardId' in source ? source.cardId : source.accountId;
        return (
          <label
            key={key}
            className='flex min-h-14 cursor-pointer items-center gap-3 border-b border-[#e9ebf1] last:border-0'
          >
            <span className='flex-1 py-2 text-[15px]'>
              {sourceName(source)}
              <span className='block text-[13px] text-[#5f6166]'>
                {isWallet
                  ? `${usd(Math.max(0, availableCents(wallet!)))} available`
                  : 'cardId' in source
                    ? 'Card, 2.9% + $0.30 to friends'
                    : 'Bank account, no fee'}
              </span>
            </span>
            <input
              type='radio'
              name='method'
              checked={sameSource(value, source)}
              onChange={() => onChange(source)}
              className='size-5 accent-black'
            />
          </label>
        );
      })}
    </div>
  );
}

/** The confirmation has an address of its own, so that a reload does not bring the filled in form back. */
export function SendDone({ mode }: { mode: 'send' | 'request' }): React.JSX.Element {
  const { navigate, path } = useNav();
  const query = new URLSearchParams(path.split('?')[1]);
  const actor = getActor(query.get('to') ?? '');
  const txn = useMoney((s) => s.txns.find((t) => t.id === query.get('txn')));
  const feeCents = Number(query.get('fee')) || 0;
  const cents = txn ? -txn.amountCents - feeCents : centsOf(query.get('amount') ?? '');
  const name = actor?.name ?? txn?.merchant.replace(/^PayPal \*/, '') ?? '';
  if (!name || !cents)
    return (
      <Page title='Activity'>
        <p>This payment is no longer available.</p>
      </Page>
    );
  return (
    <Page footer={<Pill onClick={() => navigate('/', { replace: true })}>Done</Pill>}>
      <div className='flex flex-col items-center pt-10 pb-6 text-center'>
        <span className='relative'>
          <Avatar src={actor?.avatarUrl} name={name} size={88} />
          <span className='absolute -right-1 -bottom-1 flex size-9 items-center justify-center rounded-full border-4 border-white bg-[#0a8051] text-white'>
            <Check className='size-5' strokeWidth={3} />
          </span>
        </span>
        <h1
          role='status'
          className={cn(display, 'pt-6 text-[28px] leading-tight font-bold tracking-[-0.02em]')}
        >
          {mode === 'send' ? `${usd(cents)} sent to ${name}` : `You asked ${name} for ${usd(cents)}`}
        </h1>
        <p className='pt-2 text-[15px] text-[#5f6166]'>
          {mode === 'send' ? 'They get an email and a notification now.' : 'We let you know when they pay.'}
        </p>
      </div>
      {txn && (
        <Facts
          rows={[
            ['Paid with', sourceName(txn.cardId ? { cardId: txn.cardId } : { accountId: txn.accountId })],
            ['Fee', usd(feeCents)],
            ['Total', usd(cents + feeCents)]
          ]}
        />
      )}
    </Page>
  );
}

export function SendFlow({ mode }: { mode: 'send' | 'request' }): React.JSX.Element {
  const { navigate, path } = useNav();
  const query = new URLSearchParams(path.split('?')[1]);
  const preset = getActor(query.get('to') ?? '');
  const [who, setWho] = useState<{ actor: Actor; handle: string } | undefined>(
    preset && {
      actor: preset,
      handle: query.get('handle') ?? preset.handles.email ?? preset.handles.phone ?? ''
    }
  );
  const wallet = payPalAccount();
  const paypal = bank.use((s) => s.paypal);
  const cents = centsOf(query.get('amount') ?? '');
  const [note, setNote] = useState(query.get('note') ?? '');
  const [goods, setGoods] = useState(false);
  const enough = !!wallet && availableCents(wallet) >= cents;
  const [source, setSource] = useState<PaySource | undefined>(
    enough
      ? { accountId: wallet.id }
      : (paypal.preferred ?? paypal.linked[0] ?? (wallet && { accountId: wallet.id }))
  );
  const [problem, setProblem] = useState<string | null>(null);
  if (!who) return <Who onPick={(actor, handle) => setWho({ actor, handle })} />;
  const { actor, handle } = who;
  const quote =
    goods || !source ? { feeCents: 0, totalCents: cents } : quoteSend({ amountCents: cents, source });
  const submit = (): void => {
    if (mode === 'request') {
      requestMoney({ rail: 'paypal', actorId: actor.id, handle, amountCents: cents, note: note.trim() });
      return navigate(`/request/done?to=${actor.id}&amount=${query.get('amount')}`, { replace: true });
    }
    if (!source) return setProblem('Link a card or bank account first.');
    const result = sendOnPayPal({
      to: actor,
      amountCents: cents,
      source,
      note: note.trim(),
      commercial: goods,
      ask: actor.id === query.get('to') ? (query.get('ask') ?? undefined) : undefined
    });
    if (result.ok)
      navigate(`/send/done?txn=${result.txn.id}&to=${actor.id}&fee=${result.feeCents}`, { replace: true });
    else setProblem(result.message);
  };
  return (
    <Page
      footer={
        <Pill disabled={!cents || (mode === 'send' && !source)} onClick={submit}>
          {mode === 'send' ? `Send ${usd(quote.totalCents)}` : 'Request now'}
        </Pill>
      }
    >
      <div className='flex flex-col items-center pt-4 pb-6 text-center'>
        <Avatar src={actor.avatarUrl} name={actor.name} size={72} />
        <p className='pt-3 text-[17px] font-medium'>{actor.name}</p>
        <p className='text-[14px] text-[#5f6166]'>{handle}</p>
        <p className={cn(display, 'pt-3 text-[52px] leading-none font-black tracking-[-0.04em]')}>
          {usd(cents)}
        </p>
      </div>
      <div className='space-y-4'>
        {problem && <Note tone='bad'>{problem}</Note>}
        <Input label='Add a note' value={note} onChange={setNote} maxLength={250} />
        {mode === 'send' && (
          <>
            <div className='grid grid-cols-2 gap-2 rounded-full bg-[#eceff6] p-1 text-[14px] font-medium'>
              {[false, true].map((commercial) => (
                <button
                  key={String(commercial)}
                  type='button'
                  aria-pressed={goods === commercial}
                  onClick={() => setGoods(commercial)}
                  className={cn('h-10 rounded-full', goods === commercial && 'bg-white shadow-sm')}
                >
                  {commercial ? 'Goods and services' : 'Friends and family'}
                </button>
              ))}
            </div>
            <p className='text-[13px] text-[#5f6166]'>
              {goods
                ? 'Purchase Protection covers this payment. The seller pays the fee.'
                : 'Free from your balance or bank. There is no Purchase Protection for payments to friends.'}
            </p>
            <Methods value={source} onChange={(s) => (setSource(s), setProblem(null), preferMethod(s))} />
            {!paypal.linked.length && (
              <Pill kind='grey' onClick={() => navigate('/accounts/link')}>
                Link a card or bank
              </Pill>
            )}
            <Facts
              rows={[
                ['Amount', usd(cents)],
                ['Fee', usd(quote.feeCents)],
                ['Total', usd(quote.totalCents)]
              ]}
            />
          </>
        )}
      </div>
    </Page>
  );
}

/** paypal.me/<name>: somebody's own page, with the amount they put into the link. */
export function PayPalMe({ slug, amount }: { slug: string; amount?: string }): React.JSX.Element {
  const actor = ownerOf('paypal', slug);
  const cents = centsOf((amount ?? '').replace(/usd$/i, ''));
  if (!actor)
    return (
      <Page title='We cannot find this page'>
        <p className='text-[15px] text-[#5f6166]'>
          Nobody uses paypal.me/{slug}. Check the link with the person who sent it.
        </p>
      </Page>
    );
  const send = (): void =>
    openPayment({
      way: 'paypal',
      actorId: actor.id,
      name: actor.name,
      handle: slug,
      amountCents: cents || undefined,
      ask: asksThrough('paypal', slug).find(({ amountCents }) => (amountCents ?? 0) === cents)?.key,
      text: ''
    });
  return (
    <Page footer={<Pill onClick={send}>Send</Pill>}>
      <div className='flex flex-col items-center pt-12 text-center'>
        <Avatar src={actor.avatarUrl} name={actor.name} size={96} />
        <h1 className={cn(display, 'pt-5 text-[28px] leading-tight font-bold tracking-[-0.02em]')}>
          {legalName(actor)}
        </h1>
        <p className='pt-1 text-[15px] text-[#5f6166]'>paypal.me/{slug}</p>
        {cents > 0 && (
          <p className={cn(display, 'pt-8 text-[56px] leading-none font-black tracking-[-0.04em]')}>
            {usd(cents)}
          </p>
        )}
      </div>
    </Page>
  );
}

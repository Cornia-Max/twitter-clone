import { useEffect, useState } from 'react';
import cn from 'clsx';
import { clock, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { money, usd } from '@/world/money';
import { timeAgo } from '@/ui/format';
import {
  answerSuitor,
  COMMISSION,
  declineOffer,
  names,
  priceNow,
  sellName,
  takeOffer,
  unlist
} from '../../../engine/names';
import { left } from './market';
import { readMoney } from './offers';
import { REGISTRAR, SERVICE } from '../engine/state';
import { Button, Field, focus, Input, Modal, Notice, Select } from '../kit';
import type { DomainRecord } from '@/contracts/web';
import type { Sale, Suitor } from '../../../engine/names';
import type { Go } from '../shop/frame';

const KINDS = [
  ['price', 'Fixed price'],
  ['auction', 'Auction'],
  ['offers', 'Offers only']
] as const;

function Offer({ sale, suitor }: { sale: Sale; suitor: Suitor }): React.JSX.Element {
  const [words, setWords] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const open = suitor.stage === 'open' && sale.stage === 'listed';
  return (
    <li className='border-b border-(--line) py-4'>
      <div className='flex items-center justify-between gap-3'>
        <b className='text-lg text-(--strong) tabular-nums'>{usd(suitor.offerCents)}</b>
        <span className='text-[13px] text-(--muted)'>
          {open
            ? 'Open offer'
            : { bought: 'Sold to them', declined: 'You declined', gone: 'They left', open: 'Closed' }[
                suitor.stage
              ]}
        </span>
      </div>
      <ol className='mt-2 space-y-2'>
        {suitor.lines.map((entry) => (
          <li
            key={entry.id}
            className={cn(
              'w-fit max-w-[88%] rounded px-3 py-2 text-sm leading-6',
              entry.from === 'me' ? 'ml-auto bg-(--teal-soft)' : 'bg-(--panel)'
            )}
          >
            {entry.cents !== undefined && <b className='mr-2 tabular-nums'>{usd(entry.cents)}</b>}
            <span className='break-words whitespace-pre-wrap'>{entry.text}</span>{' '}
            <span className='text-[12px] text-(--faint)'>{timeAgo(entry.at)}</span>
          </li>
        ))}
      </ol>
      {open && (
        <form
          className='mt-3 grid gap-2'
          onSubmit={(event) => {
            event.preventDefault();
            const problem = answerSuitor(sale.name, suitor.id, words, readMoney(amount));
            setError(problem);
            if (problem) return;
            setWords('');
            setAmount('');
          }}
        >
          <Input
            aria-label='Message to the buyer'
            placeholder='Write to the buyer'
            value={words}
            onChange={(event) => setWords(event.target.value)}
          />
          <span className='flex gap-2'>
            <Input
              aria-label='Your price in US dollars'
              placeholder='Your price (optional)'
              inputMode='decimal'
              autoComplete='off'
              value={amount}
              onChange={(event) => {
                setAmount(event.target.value);
                setError(null);
              }}
            />
            <Button type='submit' className='h-10' disabled={!words.trim() && !amount.trim()}>
              Send
            </Button>
          </span>
          {error && (
            <p role='alert' className='text-[13px] text-(--red)'>
              {error}
            </p>
          )}
          <span className='flex gap-2'>
            <Button look='orange' className='h-10 flex-1' onClick={() => setSure(true)}>
              Accept {usd(suitor.offerCents)}
            </Button>
            <Button className='h-10' onClick={() => declineOffer(sale.name, suitor.id)}>
              Decline
            </Button>
          </span>
        </form>
      )}
      {sure && (
        <Modal
          title={`Sell ${sale.name}?`}
          action='Sell it'
          onClose={() => setSure(false)}
          onAction={() => {
            setSure(false);
            const problem = takeOffer(sale.name, suitor.id);
            if (problem) toast(problem);
          }}
        >
          You get {usd(Math.round(suitor.offerCents * (1 - COMMISSION)))} within a day. The domain, and every
          site and mailbox on it, belongs to the buyer at once.
        </Modal>
      )}
    </li>
  );
}

function Listing({ sale }: { sale: Sale }): React.JSX.Element {
  const now = useNow(1000);
  const { auctions = {} } = names.use((s) => ({ auctions: s.auctions }));
  const lot = sale.kind === 'auction' ? auctions[sale.name] : undefined;
  useEffect(() => {
    names.set((s) => {
      if (s.sales?.[sale.name]) s.sales[sale.name].readAt = clock.now();
    });
  }, [sale.name, sale.suitors.length]);
  return (
    <section className='mt-8'>
      <div className='flex flex-wrap items-center justify-between gap-3 border-b-2 border-(--teal) pb-3'>
        <div className='min-w-0'>
          <h2 className='text-xl font-bold break-all text-(--strong)'>{sale.name}</h2>
          <p className='text-[13px] text-(--muted)'>
            {sale.stage === 'sold'
              ? `Sold for ${usd(sale.soldCents ?? 0)}`
              : sale.stage === 'ended'
                ? 'Not listed any more'
                : lot
                  ? `Auction at ${usd(priceNow(lot))}, ${lot.bids.length} ${lot.bids.length === 1 ? 'bid' : 'bids'}, ends in ${left(lot.endsAt - now)}`
                  : sale.kind === 'price'
                    ? `For sale at ${usd(sale.priceCents ?? 0)}`
                    : 'Open for offers'}
          </p>
        </div>
        {sale.stage === 'listed' && (
          <Button
            onClick={() => {
              const problem = unlist(sale.name);
              if (problem) toast(problem);
            }}
          >
            Stop selling
          </Button>
        )}
      </div>
      <ul>
        {[...sale.suitors].reverse().map((suitor) => (
          <Offer key={suitor.id} sale={sale} suitor={suitor} />
        ))}
      </ul>
      {sale.stage === 'listed' && !sale.suitors.length && !lot?.bids.length && (
        <p className='py-5 text-sm text-(--muted)'>
          Nobody has asked yet. Most names wait a long time. You get an email when somebody does.
        </p>
      )}
    </section>
  );
}

export function Sell({
  domains,
  wanted,
  go
}: {
  domains: DomainRecord[];
  wanted: string;
  go: Go;
}): React.JSX.Element {
  const account = useAccount(SERVICE);
  const { sales = {} } = names.use((s) => ({ sales: s.sales }));
  const { accounts } = money.use((s) => ({ accounts: s.accounts }));
  const payable = Object.values(accounts).filter(
    ({ kind, status }) => status === 'active' && (kind === 'checking' || kind === 'savings')
  );
  const free = domains.filter(
    ({ registrar, releasedAt, name }) =>
      registrar === REGISTRAR && !releasedAt && sales[name]?.stage !== 'listed'
  );
  const [picked, setPicked] = useState(wanted);
  const [kind, setKind] = useState<Sale['kind']>('price');
  const [amount, setAmount] = useState('');
  const [days, setDays] = useState(7);
  const [to, setTo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const signedIn = !!account;
  useEffect(() => {
    if (!signedIn) go(`/myaccount/login/?next=${encodeURIComponent('/market/sell/')}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for the page that was opened
  }, [signedIn]);
  if (!account) return <></>;
  const domain = free.find(({ name }) => name === picked) ?? free[0];
  const target = payable.find(({ id }) => id === to) ?? payable[0];
  const price = readMoney(amount);
  return (
    <div className='mx-auto max-w-xl px-4 py-8'>
      <h1 className='text-3xl font-light text-(--muted)'>Sell a domain</h1>
      <p className='mt-2 leading-7 text-(--muted)'>
        We take {COMMISSION * 100}% of the price, and only when it sells.
      </p>
      {!free.length ? (
        <div className='mt-5'>
          <Notice>You have no domain here that is not listed yet.</Notice>
        </div>
      ) : !target ? (
        <div className='mt-5'>
          <Notice kind='warning'>Open a bank account first, so that we can pay you.</Notice>
        </div>
      ) : (
        <form
          className='mt-5 grid grid-cols-[minmax(0,1fr)] gap-4'
          onSubmit={(event) => {
            event.preventDefault();
            const problem = sellName({
              domainId: domain.id,
              kind,
              cents: price,
              days,
              accountId: target.id
            });
            setError(problem);
            if (!problem) setAmount('');
          }}
        >
          <Field label='Domain'>
            {(id) => (
              <Select
                id={id}
                className='h-11! w-full'
                value={domain.name}
                onChange={(event) => setPicked(event.target.value)}
              >
                {free.map(({ id: key, name }) => (
                  <option key={key}>{name}</option>
                ))}
              </Select>
            )}
          </Field>
          <div className='grid grid-cols-3 gap-2' role='radiogroup' aria-label='How to sell'>
            {KINDS.map(([id, label]) => (
              <button
                key={id}
                type='button'
                role='radio'
                aria-checked={kind === id}
                onClick={() => setKind(id)}
                className={cn(
                  focus,
                  'min-h-11 rounded-[3px] border px-2 text-[13px] font-bold',
                  kind === id
                    ? 'border-(--teal) bg-(--teal-soft) text-(--teal-ink)'
                    : 'border-[#cccccc] text-(--muted)'
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {kind !== 'offers' && (
            <div className='flex gap-3'>
              <div className='min-w-0 flex-1'>
                <Field label={kind === 'price' ? 'Price in US dollars' : 'Starting price in US dollars'}>
                  {(id) => (
                    <Input
                      id={id}
                      inputMode='decimal'
                      autoComplete='off'
                      className='h-11!'
                      value={amount}
                      onChange={(event) => {
                        setAmount(event.target.value);
                        setError(null);
                      }}
                    />
                  )}
                </Field>
              </div>
              {kind === 'auction' && (
                <Field label='Runs for'>
                  {(id) => (
                    <Select
                      id={id}
                      className='h-11!'
                      value={days}
                      onChange={(event) => setDays(Number(event.target.value))}
                    >
                      {[1, 3, 7, 10].map((n) => (
                        <option key={n} value={n}>
                          {n} {n === 1 ? 'day' : 'days'}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              )}
            </div>
          )}
          <Field label='Pay me to'>
            {(id) => (
              <Select
                id={id}
                className='h-11! w-full'
                value={target.id}
                onChange={(event) => setTo(event.target.value)}
              >
                {payable.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ••{a.number.slice(-4)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {error && <Notice kind='error'>{error}</Notice>}
          <Button
            type='submit'
            look='orange'
            className='h-12 text-sm!'
            disabled={kind !== 'offers' && !price}
          >
            List {domain.name}
          </Button>
        </form>
      )}
      {Object.values(sales)
        .sort((a, b) => b.at - a.at)
        .map((sale) => (
          <Listing key={sale.id} sale={sale} />
        ))}
    </div>
  );
}

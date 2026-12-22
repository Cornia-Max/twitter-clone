import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Gavel, Search } from 'lucide-react';
import { DAY, HOUR, MINUTE, useNow } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { useAccount } from '@/world/accounts';
import { setMethodOnFile, useMethodOnFile } from '@/world/methods';
import { money, usd } from '@/world/money';
import { timeAgo } from '@/ui/format';
import { PayWith } from '@/ui/pay-with';
import { useDomains } from '../../../engine';
import {
  auctionOf,
  COMMISSION,
  join,
  leaderOf,
  leastBid,
  mayBid,
  MEMBER_FEE,
  names,
  openAuctions,
  placeBid,
  priceNow
} from '../../../engine/names';
import { readMoney } from './offers';
import { Sell } from './sell';
import { SERVICE } from '../engine/state';
import { Button, Field, focus, Input, Notice, payLook, Select } from '../kit';
import type { Auction } from '../../../engine/names';
import type { PaySource } from '@/contracts/money';
import type { Go } from '../shop/frame';

const heading = 'text-3xl font-light break-words text-(--muted)';

export function left(ms: number): string {
  if (ms <= 0) return 'Ended';
  if (ms < MINUTE) return `${Math.ceil(ms / 1000)}s`;
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)}m ${Math.floor((ms % MINUTE) / 1000)}s`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)}h ${Math.floor((ms % HOUR) / MINUTE)}m`;
  return `${Math.floor(ms / DAY)}d ${Math.floor((ms % DAY) / HOUR)}h`;
}

const RESULT: Record<NonNullable<Auction['result']>, string> = {
  won: 'You won',
  lost: 'Lost',
  unpaid: 'Payment declined',
  sold: 'Sold',
  unsold: 'No bids'
};

function Lot({ lot, now, go }: { lot: Auction; now: number; go: Go }): React.JSX.Element {
  const mine = lot.limits.me !== undefined;
  const leads = leaderOf(lot) === 'me';
  return (
    <li className='border-b border-(--hair)'>
      <button
        type='button'
        onClick={() => go(`/market/${lot.name}/`)}
        className={cn(focus, 'flex w-full items-center gap-4 px-2 py-3.5 text-left hover:bg-(--panel)')}
      >
        <span className='min-w-0 flex-1'>
          <b className='block truncate text-[17px] text-(--strong)'>{lot.name}</b>
          <span className='text-[13px] text-(--muted)'>
            {lot.bids.length} {lot.bids.length === 1 ? 'bid' : 'bids'}
            {mine && !lot.result && (
              <b className={leads ? 'text-(--green)' : 'text-(--red)'}> · {leads ? 'You lead' : 'Outbid'}</b>
            )}
          </span>
        </span>
        <span className='shrink-0 text-right'>
          <b className='block text-(--strong) tabular-nums'>{usd(priceNow(lot))}</b>
          <span
            className={cn(
              'text-[13px] tabular-nums',
              lot.endsAt - now < HOUR && !lot.result ? 'font-bold text-(--red)' : 'text-(--muted)'
            )}
          >
            {lot.result ? RESULT[lot.result] : left(lot.endsAt - now)}
          </span>
        </span>
      </button>
    </li>
  );
}

/** What the registry says is free is not up for sale by anybody, whatever the calendar of auctions says. */
function useTaken(lots: Auction[]): Auction[] {
  const [free, setFree] = useState<ReadonlySet<string>>(new Set());
  const key = lots.map(({ name }) => name).join();
  useEffect(() => {
    let open = true;
    for (const name of key.split(',').filter(Boolean))
      void service('web')
        .checkDomain(name)
        .then(
          (quote) => open && quote.available && setFree((now) => new Set([...now, name])),
          () => undefined
        );
    return () => void (open = false);
  }, [key]);
  return lots.filter(({ name }) => !free.has(name));
}

function AllLots({ go }: { go: Go }): React.JSX.Element {
  const now = useNow(1000);
  const { auctions = {} } = names.use((s) => ({ auctions: s.auctions }));
  const [mine, setMine] = useState(false);
  const [text, setText] = useState('');
  const [sort, setSort] = useState<'ends' | 'low' | 'high' | 'bids'>('ends');
  const [want, setWant] = useState(20);
  const minute = Math.floor(now / MINUTE);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- worked out anew every minute and when the player bids
  const all = useMemo(() => openAuctions(now), [minute, auctions]);
  const wanted = text.trim().toLowerCase();
  const ordered = all
    .filter((lot) => lot.name.includes(wanted) && !lot.domainId && lot.endsAt > now)
    .sort((a, b) =>
      sort === 'low'
        ? priceNow(a) - priceNow(b)
        : sort === 'high'
          ? priceNow(b) - priceNow(a)
          : sort === 'bids'
            ? b.bids.length - a.bids.length
            : a.endsAt - b.endsAt
    );
  const shown = useTaken(ordered.slice(0, want));
  const own = Object.values(auctions)
    .filter((lot) => lot.limits.me !== undefined)
    .sort((a, b) => Number(!!a.result) - Number(!!b.result) || a.endsAt - b.endsAt);
  const list = mine ? own : shown;
  const tab = (on: boolean): string =>
    cn(
      focus,
      '-mb-px border-b-3 px-3 py-3 text-sm font-bold whitespace-nowrap',
      on ? 'border-(--orange) text-(--strong)' : 'border-transparent text-(--muted)'
    );
  return (
    <div className='mx-auto max-w-3xl px-4 py-8'>
      <h1 className={heading}>Market</h1>
      <p className='mt-2 leading-7 text-(--muted)'>Names whose owners let them go, to the highest bidder.</p>
      <div className='mt-4 flex border-b border-(--line)' role='tablist'>
        <button
          type='button'
          role='tab'
          aria-selected={!mine}
          className={tab(!mine)}
          onClick={() => setMine(false)}
        >
          Auctions
        </button>
        <button
          type='button'
          role='tab'
          aria-selected={mine}
          className={tab(mine)}
          onClick={() => setMine(true)}
        >
          My bids{own.length ? ` (${own.length})` : ''}
        </button>
        <button type='button' className={tab(false)} onClick={() => go('/market/sell/')}>
          Sell a domain
        </button>
      </div>
      {!mine && (
        <div className='mt-4 flex gap-2'>
          <span className='relative min-w-0 flex-1'>
            <Search size={16} className='absolute top-1/2 left-3 -translate-y-1/2 text-(--faint)' />
            <Input
              type='search'
              aria-label='Search auctions'
              placeholder='Search'
              autoCapitalize='off'
              value={text}
              className='pl-9!'
              onChange={(event) => setText(event.target.value)}
            />
          </span>
          <Select
            aria-label='Sort'
            value={sort}
            onChange={(event) => setSort(event.target.value as typeof sort)}
          >
            <option value='ends'>Ending soon</option>
            <option value='low'>Price: low to high</option>
            <option value='high'>Price: high to low</option>
            <option value='bids'>Most bids</option>
          </Select>
        </div>
      )}
      <ul className='mt-4 border-t border-(--hair)'>
        {list.map((lot) => (
          <Lot key={lot.name} lot={lot} now={now} go={go} />
        ))}
      </ul>
      {!list.length && (
        <p className='py-12 text-center text-(--muted)'>
          {mine ? 'You have not bid on anything yet.' : 'No auction fits this search.'}
        </p>
      )}
      {!mine && ordered.length > want && (
        <div className='mt-6 text-center'>
          <Button onClick={() => setWant(want + 20)}>Show more</Button>
        </div>
      )}
    </div>
  );
}

function LotPage({ name, go }: { name: string; go: Go }): React.JSX.Element {
  const now = useNow(1000);
  const account = useAccount(SERVICE);
  const onFile = useMethodOnFile(SERVICE);
  const [source, setSource] = useState<PaySource | null>(onFile);
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [good, setGood] = useState<string | null>(null);
  const { auctions = {} } = names.use((s) => ({ auctions: s.auctions }));
  const member = money.use(() => mayBid());
  const minute = Math.floor(now / MINUTE);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- worked out anew every minute and when the player bids
  const lot = useMemo(() => auctionOf(name, now), [name, minute, auctions]);
  const back = (
    <button
      type='button'
      onClick={() => go('/market/')}
      className={cn(focus, 'flex items-center gap-1.5 py-1 text-[13px] font-bold text-(--teal-ink)')}
    >
      <ArrowLeft size={15} /> All auctions
    </button>
  );
  if (!lot)
    return (
      <div className='mx-auto max-w-xl px-4 py-8'>
        {back}
        <h1 className={cn(heading, 'mt-4')}>{name}</h1>
        <div className='mt-5'>
          <Notice>There is no auction for this name now.</Notice>
        </div>
      </div>
    );
  const leads = leaderOf(lot) === 'me';
  const limit = lot.limits.me;
  const over = !!lot.result || lot.endsAt <= now;
  const bid = (): void => {
    if (!account) return go(`/myaccount/login/?next=${encodeURIComponent(`/market/${name}/`)}`);
    if (!source) return;
    const problem = placeBid(name, readMoney(amount) ?? NaN, source);
    setError(problem);
    setGood(null);
    if (problem) return;
    setMethodOnFile(SERVICE, source);
    setAmount('');
    const after = names.get().auctions?.[name];
    setGood(
      after && leaderOf(after) === 'me'
        ? `You lead at ${usd(priceNow(after))}. We bid for you up to your limit.`
        : 'Somebody has a higher limit and outbid you at once.'
    );
  };
  return (
    <div className='mx-auto max-w-xl px-4 py-6'>
      {back}
      <h1 className='mt-2 text-2xl font-bold break-all text-(--strong)'>{lot.name}</h1>
      <dl className='mt-4 grid grid-cols-2 border-y-2 border-(--teal)'>
        <div className='py-3'>
          <dt className='text-[13px] text-(--muted)'>{lot.bids.length ? 'Current bid' : 'Starts at'}</dt>
          <dd className='text-xl font-bold text-(--strong) tabular-nums'>{usd(priceNow(lot))}</dd>
        </div>
        <div className='border-l border-(--hair) py-3 pl-4'>
          <dt className='text-[13px] text-(--muted)'>{over ? 'Ended' : 'Ends in'}</dt>
          <dd
            className={cn(
              'text-xl font-bold tabular-nums',
              !over && lot.endsAt - now < HOUR ? 'text-(--red)' : 'text-(--strong)'
            )}
          >
            {over ? timeAgo(lot.endsAt) : left(lot.endsAt - now)}
          </dd>
        </div>
      </dl>
      {limit !== undefined && (
        <div className='mt-4'>
          <Notice kind={lot.result === 'won' || (!over && leads) ? 'good' : lot.result ? 'info' : 'warning'}>
            {lot.result === 'won'
              ? `You won it for ${usd(priceNow(lot))}.${now < lot.endsAt + DAY ? ' It arrives in your account within a day.' : ''}`
              : lot.result === 'unpaid'
                ? 'You won, but the payment was declined.'
                : lot.result
                  ? `Somebody else got it for ${usd(priceNow(lot))}. You were not charged.`
                  : leads
                    ? `You lead. Your limit is ${usd(limit)}.`
                    : `You have been outbid. Your limit was ${usd(limit)}.`}
          </Notice>
        </div>
      )}
      {!over && !lot.domainId && (
        <form
          className='mt-5 grid grid-cols-[minmax(0,1fr)] gap-4 rounded bg-(--panel) p-4'
          onSubmit={(event) => {
            event.preventDefault();
            bid();
          }}
        >
          <Field
            label='Your limit in US dollars'
            hint={`At least ${usd(leads && limit !== undefined ? limit + 100 : leastBid(lot))}. We bid only as much as it takes to lead.`}
          >
            {(id) => (
              <Input
                id={id}
                inputMode='decimal'
                autoComplete='off'
                value={amount}
                className='h-12! text-lg! font-bold'
                onChange={(event) => {
                  setAmount(event.target.value);
                  setError(null);
                }}
              />
            )}
          </Field>
          {account && <PayWith value={source} onChange={setSource} autoSelect appearance={payLook} />}
          {error && <Notice kind='error'>{error}</Notice>}
          {good && <Notice kind={leads ? 'good' : 'warning'}>{good}</Notice>}
          {account && !member ? (
            <Button
              look='orange'
              className='h-12 text-sm!'
              disabled={!source}
              onClick={() => source && setError(join(source))}
            >
              Get access to bidding, {usd(MEMBER_FEE)} a year
            </Button>
          ) : (
            <Button
              type='submit'
              look='orange'
              className='h-12 text-sm!'
              disabled={!!account && (!source || !readMoney(amount))}
            >
              <Gavel size={16} /> {account ? 'Place bid' : 'Sign in to bid'}
            </Button>
          )}
          <p className='text-[13px] leading-5 text-(--muted)'>
            A bid is binding. A bid in the last 5 minutes moves the end by 5 minutes.
          </p>
        </form>
      )}
      <h2 className='mt-7 mb-1 text-lg font-light text-(--muted)'>Bids</h2>
      <ol className='border-t border-(--hair)'>
        {[...lot.bids].reverse().map((entry, i) => (
          <li
            key={`${entry.at}:${entry.cents}:${i}`}
            className='flex gap-3 border-b border-(--hair) py-2.5 text-sm'
          >
            <span className={cn('min-w-0 flex-1', entry.by === 'me' && 'font-bold text-(--strong)')}>
              {entry.by === 'me' ? 'You' : `Bidder ${entry.by}`}
            </span>
            <span className='text-(--faint)'>{timeAgo(entry.at)}</span>
            <b className='w-28 text-right text-(--strong) tabular-nums'>{usd(entry.cents)}</b>
          </li>
        ))}
      </ol>
      {!lot.bids.length && <p className='py-6 text-(--muted)'>Nobody has bid yet.</p>}
      <p className='mt-6 text-[13px] text-(--faint)'>The market takes {COMMISSION * 100}% from the seller.</p>
    </div>
  );
}

export function MarketPage({
  segments,
  query,
  go
}: {
  segments: string[];
  query: URLSearchParams;
  go: Go;
}): React.JSX.Element {
  const domains = useDomains();
  const [first = ''] = segments.map((s) => decodeURIComponent(s).toLowerCase());
  if (first === 'sell') return <Sell domains={domains} wanted={query.get('domain') ?? ''} go={go} />;
  if (first.includes('.')) return <LotPage key={first} name={first} go={go} />;
  return <AllLots go={go} />;
}

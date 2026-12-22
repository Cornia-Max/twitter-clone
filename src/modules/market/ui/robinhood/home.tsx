import { useContext, useState } from 'react';
import cn from 'clsx';
import { ChevronRight, Info, Plus, Settings2 } from 'lucide-react';
import { SECOND, useNow } from '@/kernel/clock';
import { usd } from '@/world/money';
import { Sparkline } from '@/ui/charts';
import { useQuotes, shortName } from '../../engine/book';
import { broker } from '../../engine/broker';
import { nextOpen, sessionAt } from '../../engine/calendar';
import { isLive } from '../../engine/orders';
import {
  accentOf,
  LookContext,
  Pill,
  price,
  RANGES,
  shares,
  signedCents,
  rate,
  Title,
  Tone,
  useNav
} from './kit';
import { PriceChart, Ranges } from './chart';
import { today } from '../../engine/session';
import { usePortfolio, usePortfolioLine } from './portfolio';
import { NewsList } from './news';
import type { Brokerage } from '../../engine/broker';
import type { Quote } from '../../engine/book';
import type { QuoteRange } from '@/contracts/mirror';
import type { Spot } from './chart';

export const SESSION: Record<ReturnType<typeof sessionAt>, string> = {
  pre: 'Pre-market',
  regular: 'Today',
  post: 'After-hours',
  overnight: 'Overnight',
  closed: 'Closed'
};

/** One share in a list: symbol, small line, price in a coloured box. */
export function StockRow({
  symbol,
  sub,
  quote,
  onOpen,
  plain
}: {
  symbol: string;
  sub: string;
  quote?: Quote;
  onOpen: () => void;
  plain?: boolean;
}): React.JSX.Element {
  const look = useContext(LookContext);
  const up = !quote || quote.price >= quote.previousClose;
  const { line } = accentOf(look, up);
  const boxed = look.dark && look.app && !plain;
  return (
    <button
      type='button'
      onClick={onOpen}
      className='flex h-[72px] w-full items-center gap-4 border-b border-(--rh-line) px-6 text-left active:bg-(--rh-soft) @3xl:h-16 @3xl:px-4 @3xl:hover:bg-(--rh-soft)'
    >
      <span className='min-w-0 flex-1'>
        <span className='block truncate text-[14px] leading-5 font-medium'>{symbol}</span>
        <span className='block truncate text-[12px] leading-5 text-(--rh-muted)'>{sub}</span>
      </span>
      <span className='w-[72px] shrink-0 @3xl:w-14'>
        {quote && quote.day.length > 1 && (
          <Sparkline
            values={quote.day.map((p) => p.price)}
            height={28}
            color={line}
            strokeWidth={1.4}
            label={`${symbol} today`}
          />
        )}
      </span>
      <span className='flex w-[88px] shrink-0 justify-end text-right @3xl:w-20'>
        {!quote ? (
          <span className='h-8 w-20 animate-pulse rounded-[6px] bg-(--rh-soft)' />
        ) : plain ? (
          <span className='text-[13px] leading-5 tabular-nums'>
            {price(quote.price)}
            <span className='block' style={{ color: line }}>
              {rate(quote.previousClose ? quote.price / quote.previousClose - 1 : 0)}
            </span>
          </span>
        ) : (
          <span
            className={cn(
              'min-w-20 rounded-[6px] px-2.5 py-[7px] text-center text-[13px] leading-[18px] tabular-nums',
              !boxed && 'border'
            )}
            style={boxed ? { background: line, color: '#000' } : { borderColor: line, color: line }}
          >
            {price(quote.price)}
          </span>
        )}
      </span>
    </button>
  );
}

export function MarketLine(): React.JSX.Element | null {
  const now = useNow(30 * SECOND);
  const session = sessionAt(now);
  if (session === 'regular') return null;
  const open = nextOpen(now);
  return (
    <p className='flex items-center gap-2 px-6 py-3 text-[12px] text-(--rh-muted) @3xl:px-0'>
      <Info size={14} />
      {session === 'closed'
        ? 'Markets are closed.'
        : `${SESSION[session]} trading is open for limit orders.`}{' '}
      Regular trading opens{' '}
      {new Date(open).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' })}.
    </p>
  );
}

export function Home({ own }: { own: Brokerage }): React.JSX.Element {
  const { navigate } = useNav();
  const portfolio = usePortfolio(own);
  const [range, setRange] = useState<QuoteRange>('1D');
  const { points, loading, returnCents, base } = usePortfolioLine(own, portfolio, range);
  const [spot, setSpot] = useState<Spot | null>(null);
  const orders = broker.use((s) => s.orders.filter(isLive));
  const up = returnCents >= 0;
  const now = useNow(60 * SECOND);
  const shown = spot ? Math.round(spot.price * 100) : portfolio.totalCents;
  const gain = spot ? Math.round((spot.price - base) * 100) : returnCents;
  const from = Math.round(base * 100);
  const empty = !portfolio.totalCents && !portfolio.rows.length;
  const words = RANGES.find(({ id }) => id === range)!.words;

  return (
    <Tone up={up} className='@3xl:mx-auto @3xl:flex @3xl:max-w-[1080px] @3xl:gap-6 @3xl:px-6 @3xl:pt-8'>
      <div className='min-w-0 flex-1'>
        <div className='px-6 pt-6 @3xl:px-0 @3xl:pt-0'>
          <h1 className='text-[28px] leading-9 font-normal tracking-[-0.4px] @3xl:text-[32px] @3xl:leading-10 @3xl:font-medium'>
            Investing
          </h1>
          <p className='text-[28px] leading-9 font-normal tracking-[-0.4px] tabular-nums @3xl:text-[32px] @3xl:leading-10 @3xl:font-medium'>
            {usd(shown)}
          </p>
          <p className='mt-1 h-5 text-[13px]'>
            {!empty && (
              <>
                <b className='text-(--rh-accent)'>{`${signedCents(gain)} (${rate(from > 0 ? gain / from : 0)})`}</b>{' '}
                {spot ? '' : words}
              </>
            )}
          </p>
        </div>
        <div className='mt-4'>
          <PriceChart
            label={`Portfolio value, ${words.toLowerCase()}`}
            points={points}
            base={range === '1D' ? base : undefined}
            up={up}
            range={range}
            height={230}
            loading={loading && !points.length}
            until={range === '1D' ? today(now).until : undefined}
            onScrub={setSpot}
          />
        </div>
        <div className='mt-4'>
          <Ranges value={range} onChange={setRange} />
        </div>
        <MarketLine />
        {empty && (
          <div className='mx-6 mt-4 rounded-[8px] border border-(--rh-line) p-5 @3xl:mx-0'>
            <p className='text-[18px] leading-7'>Make your first deposit</p>
            <p className='mt-1 mb-5 text-[13px] leading-5 text-(--rh-muted)'>
              Link your bank and add money. You can invest up to $1,000 of it right away.
            </p>
            <Pill onClick={() => navigate('/transfer/deposit')}>Deposit</Pill>
          </div>
        )}
        <button
          type='button'
          onClick={() => navigate('/account')}
          className='mt-4 flex w-full items-center justify-between border-y border-(--rh-line) px-6 py-4 text-[14px] @3xl:px-0'
        >
          <span>Buying power</span>
          <span className='flex items-center gap-2 tabular-nums'>
            {usd(portfolio.funds.buyingPower)} <ChevronRight size={16} className='text-(--rh-muted)' />
          </span>
        </button>
        {portfolio.rows.length > 0 && (
          <section className='px-6 pt-8 @3xl:hidden'>
            <h2 className='pb-4 text-[22px] leading-8'>Portfolio</h2>
            <div
              className='rounded-[8px] bg-(--rh-card) px-5 text-[14px]'
              style={{ boxShadow: 'inset 0 0 0 1px var(--rh-line)' }}
            >
              <div className='flex justify-between border-b border-(--rh-line) py-4'>
                <span>Stocks & ETFs</span>
                <span className='tabular-nums'>{usd(portfolio.totalCents - portfolio.funds.cash)}</span>
              </div>
              <div className='flex justify-between py-4'>
                <span>Individual cash</span>
                <span className='tabular-nums'>{usd(portfolio.funds.cash)}</span>
              </div>
            </div>
          </section>
        )}
        {orders.length > 0 && (
          <section className='pt-8'>
            <div className='px-6 @3xl:px-0'>
              <Title>Pending orders</Title>
            </div>
            {orders.map((o) => (
              <button
                key={o.id}
                type='button'
                onClick={() => navigate(`/order/${o.id}`)}
                className='flex w-full justify-between gap-4 border-b border-(--rh-line) px-6 py-4 text-left text-[13px] @3xl:px-0'
              >
                <span>
                  <b className='block'>{`${o.side === 'buy' ? 'Buy' : 'Sell'} ${o.symbol}`}</b>
                  <span className='text-(--rh-muted)'>
                    {o.state === 'queued'
                      ? `Queued for ${new Date(nextOpen(now)).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`
                      : o.state === 'partially_filled'
                        ? 'Partially filled'
                        : 'Open'}
                  </span>
                </span>
                <span className='text-right'>
                  {o.cents !== undefined
                    ? usd(o.cents)
                    : `${shares(o.shares!)} ${o.shares === 1 ? 'share' : 'shares'}`}
                  {o.limit && o.type !== 'market' ? (
                    <span className='block text-(--rh-muted)'>Limit {price(o.limit)}</span>
                  ) : null}
                </span>
              </button>
            ))}
          </section>
        )}
        <section className='pt-10 pb-10'>
          <div className='px-6 @3xl:px-0'>
            <Title>News</Title>
          </div>
          <NewsList query='stock market' />
        </section>
      </div>
      <Lists rows={portfolio.rows} />
    </Tone>
  );
}

function Lists({ rows }: { rows: ReturnType<typeof usePortfolio>['rows'] }): React.JSX.Element {
  const { navigate } = useNav();
  const lists = broker.use((s) => s.lists);
  const quotes = useQuotes(lists.flatMap((l) => l.symbols));
  return (
    <aside className='pb-6 @3xl:w-[330px] @3xl:shrink-0'>
      <div className='@3xl:sticky @3xl:top-6 @3xl:max-h-[calc(100cqh-128px)] @3xl:overflow-y-auto @3xl:rounded-[4px] @3xl:border @3xl:border-(--rh-line) @3xl:shadow-[0_4px_18px_rgba(0,0,0,0.06)]'>
        {rows.length > 0 && (
          <section>
            <h2 className='px-6 pt-6 pb-2 text-[22px] leading-8 @3xl:border-b @3xl:border-(--rh-line) @3xl:px-4 @3xl:py-3.5 @3xl:text-[18px]'>
              Stocks & ETFs
            </h2>
            {rows.map((row) => (
              <StockRow
                key={row.symbol}
                symbol={row.symbol}
                sub={`${shares(row.shares)} ${row.shares === 1 ? 'share' : 'shares'}`}
                quote={row.quote}
                onOpen={() => navigate(`/stocks/${row.symbol}`)}
              />
            ))}
          </section>
        )}
        <div className='flex items-center justify-between px-6 pt-8 pb-3 @3xl:border-b @3xl:border-(--rh-line) @3xl:px-4 @3xl:py-3.5'>
          <h2 className='text-[22px] leading-8 @3xl:text-[18px]'>Lists</h2>
          <button
            type='button'
            aria-label='Create list'
            onClick={() => navigate('/lists/new')}
            className='grid size-8 place-items-center rounded-full border border-(--rh-line)'
          >
            <Plus size={17} />
          </button>
        </div>
        {lists.map((list) => (
          <section key={list.id}>
            <div className='flex items-center justify-between px-6 py-2 text-[13px] font-bold @3xl:px-4'>
              {list.name}
              <button
                type='button'
                aria-label={`Edit ${list.name}`}
                onClick={() => navigate(`/lists/${list.id}`)}
                className='grid size-8 place-items-center'
              >
                <Settings2 size={16} />
              </button>
            </div>
            {list.symbols.map((symbol) => (
              <StockRow
                key={symbol}
                symbol={symbol}
                sub={quotes[symbol] ? shortName(quotes[symbol]!.name) : ' '}
                quote={quotes[symbol]}
                plain
                onOpen={() => navigate(`/stocks/${symbol}`)}
              />
            ))}
            {!list.symbols.length && (
              <p className='px-6 py-4 text-[13px] text-(--rh-muted) @3xl:px-4'>
                Nothing here yet. Search for a stock and add it.
              </p>
            )}
          </section>
        ))}
      </div>
    </aside>
  );
}
